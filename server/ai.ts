import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { rateLimit } from 'express-rate-limit';
import { db } from './db';
import { estimateGeminiCostUsd, estimateTokensFromText } from '../src/shared/aiValidation';
import type {
  AiFeatureFlags,
  AiFeatureKey,
  AiUsageLogItem,
  AiUsageSummary,
  UserAccount,
} from '../src/shared/types';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const AI_FEATURE_SETTING_KEYS: Record<AiFeatureKey, string> = {
  question_gen: 'ai_feature_question_gen',
  tutor: 'ai_feature_tutor',
  explanation: 'ai_feature_explanation',
  analyzer: 'ai_feature_analyzer',
  practice: 'ai_feature_practice',
};

export class AiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many AI requests. Please wait a minute before trying again.' },
});

export function getAiFeatureFlags(): AiFeatureFlags {
  const rows = db
    .prepare(`SELECT key, value FROM system_settings WHERE key LIKE 'ai_%'`)
    .all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const quotaRaw = Number(map.get('ai_daily_user_quota') ?? 30);
  const dailyUserQuota = Number.isFinite(quotaRaw) && quotaRaw >= 1 ? Math.floor(quotaRaw) : 30;

  return {
    question_gen: map.get('ai_feature_question_gen') !== 'false',
    tutor: map.get('ai_feature_tutor') !== 'false',
    explanation: map.get('ai_feature_explanation') !== 'false',
    analyzer: map.get('ai_feature_analyzer') !== 'false',
    practice: map.get('ai_feature_practice') !== 'false',
    dailyUserQuota,
  };
}

export function getUserDailyAiUsageCount(userId: string): number {
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM ai_usage_logs
       WHERE user_id = ? AND status = 'success' AND created_at >= ?`
    )
    .get(userId, sinceIso) as { c: number };
  return Number(row?.c ?? 0);
}

export function logAiUsage(params: {
  user: UserAccount;
  feature: AiFeatureKey;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: 'success' | 'error' | 'blocked';
  errorMessage?: string;
}): void {
  const estimatedCostUsd =
    params.status === 'success'
      ? estimateGeminiCostUsd(params.inputTokens, params.outputTokens)
      : 0;
  db.prepare(
    `INSERT INTO ai_usage_logs (
      id, user_id, user_email, user_role, feature, model,
      input_tokens, output_tokens, estimated_cost_usd, latency_ms,
      status, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aiu_${crypto.randomUUID().slice(0, 12)}`,
    params.user.id,
    params.user.email,
    params.user.role,
    params.feature,
    params.model,
    Math.max(0, Math.round(params.inputTokens)),
    Math.max(0, Math.round(params.outputTokens)),
    estimatedCostUsd,
    Math.max(0, Math.round(params.latencyMs)),
    params.status,
    (params.errorMessage ?? '').slice(0, 500),
    new Date().toISOString()
  );
}

export function getAiUsageSummary(): AiUsageSummary {
  const totals = db
    .prepare(
      `SELECT
         COUNT(*) as totalCalls,
         SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as successfulCalls,
         SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) as failedCalls,
         COALESCE(SUM(input_tokens), 0) as totalInputTokens,
         COALESCE(SUM(output_tokens), 0) as totalOutputTokens,
         COALESCE(SUM(estimated_cost_usd), 0) as totalEstimatedCostUsd
       FROM ai_usage_logs`
    )
    .get() as any;

  const byFeature = db
    .prepare(
      `SELECT
         feature,
         COUNT(*) as calls,
         COALESCE(SUM(input_tokens + output_tokens), 0) as tokens,
         COALESCE(SUM(estimated_cost_usd), 0) as estimatedCostUsd
       FROM ai_usage_logs
       GROUP BY feature
       ORDER BY calls DESC`
    )
    .all() as Array<{ feature: string; calls: number; tokens: number; estimatedCostUsd: number }>;

  const recentLogs = db
    .prepare(
      `SELECT
         id, user_id as userId, user_email as userEmail, user_role as userRole,
         feature, model, input_tokens as inputTokens, output_tokens as outputTokens,
         estimated_cost_usd as estimatedCostUsd, latency_ms as latencyMs,
         status, error_message as errorMessage, created_at as createdAt
       FROM ai_usage_logs
       ORDER BY created_at DESC
       LIMIT 50`
    )
    .all() as unknown as AiUsageLogItem[];

  return {
    totalCalls: Number(totals?.totalCalls ?? 0),
    successfulCalls: Number(totals?.successfulCalls ?? 0),
    failedCalls: Number(totals?.failedCalls ?? 0),
    totalInputTokens: Number(totals?.totalInputTokens ?? 0),
    totalOutputTokens: Number(totals?.totalOutputTokens ?? 0),
    totalEstimatedCostUsd: Number(Number(totals?.totalEstimatedCostUsd ?? 0).toFixed(6)),
    byFeature: byFeature.map((f) => ({
      feature: f.feature,
      calls: Number(f.calls),
      tokens: Number(f.tokens),
      estimatedCostUsd: Number(Number(f.estimatedCostUsd).toFixed(6)),
    })),
    recentLogs,
  };
}

export interface AiExecutionInput {
  systemInstruction: string;
  input: string;
  responseSchema?: Record<string, unknown>;
}

export interface AiExecutionOutput {
  outputText: string;
  inputTokens?: number;
  outputTokens?: number;
}

export type AiExecutor = (req: AiExecutionInput) => Promise<AiExecutionOutput>;

let testExecutorOverride: AiExecutor | null = null;

/**
 * Strictly for deterministic automated tests (never used at runtime).
 */
export function setAiExecutorForTesting(executor: AiExecutor | null): void {
  testExecutorOverride = executor;
}

function getApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function classifyGeminiError(err: unknown): { status: number; message: string; retryable: boolean } {
  if (err instanceof AiHttpError) {
    return { status: err.status, message: err.message, retryable: false };
  }
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown AI service error');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('timed out')) {
    return {
      status: 504,
      message: 'The AI service took too long to respond. Please retry with a narrower request.',
      retryable: false,
    };
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Gemini API rate limit reached. Please wait a moment and try again.',
      retryable: false,
    };
  }
  if (lower.includes('api key') || lower.includes('401') || lower.includes('403') || lower.includes('permission_denied') || lower.includes('unauthenticated')) {
    return {
      status: 502,
      message: 'Gemini API authentication failed. Please verify GEMINI_API_KEY in server secrets.',
      retryable: false,
    };
  }
  if (lower.includes('500') || lower.includes('502') || lower.includes('503') || lower.includes('unavailable') || lower.includes('fetch failed') || lower.includes('network')) {
    return {
      status: 502,
      message: 'Temporary error communicating with Gemini API. Please retry shortly.',
      retryable: true,
    };
  }
  return {
    status: 502,
    message: `Gemini AI request failed: ${rawMsg.slice(0, 180)}`,
    retryable: false,
  };
}

async function runSingleGeminiCall(req: AiExecutionInput, timeoutMs: number): Promise<AiExecutionOutput> {
  if (testExecutorOverride) {
    return testExecutorOverride(req);
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    throw new AiHttpError(
      'Gemini AI is not configured on this server. Add GEMINI_API_KEY in the Secrets panel.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const responsePromise = ai.interactions.create(
      {
        model: GEMINI_MODEL,
        system_instruction: req.systemInstruction,
        input: req.input,
        store: false,
        ...(req.responseSchema
          ? {
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: req.responseSchema,
              },
            }
          : {}),
      },
      { signal: controller.signal }
    );

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => reject(new Error('Gemini request timeout exceeded')),
        { once: true }
      );
    });

    const interaction = await Promise.race([responsePromise, timeoutPromise]);

    let outputText = (interaction.output_text || '').trim();
    if (!outputText && Array.isArray(interaction.steps)) {
      for (let i = interaction.steps.length - 1; i >= 0; i--) {
        const step = interaction.steps[i] as any;
        if (step?.type === 'model_output' && Array.isArray(step.content)) {
          const textParts = step.content
            .filter((c: any) => c?.type === 'text' && typeof c.text === 'string')
            .map((c: any) => c.text);
          if (textParts.length > 0) {
            outputText = textParts.join('').trim();
            break;
          }
        }
      }
    }

    if (!outputText) {
      throw new Error('Gemini returned an empty response.');
    }

    const inputTokens =
      Number(interaction.usage?.total_input_tokens) ||
      estimateTokensFromText(`${req.systemInstruction}\n${req.input}`);
    const outputTokens =
      Number(interaction.usage?.total_output_tokens) || estimateTokensFromText(outputText);

    return { outputText, inputTokens, outputTokens };
  } finally {
    clearTimeout(timer);
  }
}

export async function executeAiFeature(params: {
  user: UserAccount;
  feature: AiFeatureKey;
  systemInstruction: string;
  input: string;
  responseSchema?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ outputText: string; inputTokens: number; outputTokens: number; latencyMs: number }> {
  const startedAt = Date.now();
  const flags = getAiFeatureFlags();

  if (!flags[params.feature]) {
    logAiUsage({
      user: params.user,
      feature: params.feature,
      model: GEMINI_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: Date.now() - startedAt,
      status: 'blocked',
      errorMessage: 'Feature disabled by administrator',
    });
    throw new AiHttpError('This AI feature has been disabled by the platform administrator.', 403);
  }

  // Enforce daily quota per user (admins exempt from personal study quota? No, keep consistent or allow admin higher; enforce for student/teacher, exempt admin if needed, or enforce for all)
  const usedToday = getUserDailyAiUsageCount(params.user.id);
  if (params.user.role !== 'admin' && usedToday >= flags.dailyUserQuota) {
    logAiUsage({
      user: params.user,
      feature: params.feature,
      model: GEMINI_MODEL,
      inputTokens: 0,
      outputTokens: 0,
      latencyMs: Date.now() - startedAt,
      status: 'blocked',
      errorMessage: `Daily quota (${flags.dailyUserQuota}) reached`,
    });
    throw new AiHttpError(
      `Daily AI quota (${flags.dailyUserQuota} requests/24h) reached. Try again tomorrow.`,
      429
    );
  }

  const timeoutMs = params.timeoutMs ?? 35_000;
  let lastClassified: { status: number; message: string; retryable: boolean } | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await runSingleGeminiCall(
        {
          systemInstruction: params.systemInstruction,
          input: params.input,
          responseSchema: params.responseSchema,
        },
        timeoutMs
      );
      const latencyMs = Date.now() - startedAt;
      const inTok = res.inputTokens ?? estimateTokensFromText(`${params.systemInstruction}\n${params.input}`);
      const outTok = res.outputTokens ?? estimateTokensFromText(res.outputText);

      logAiUsage({
        user: params.user,
        feature: params.feature,
        model: GEMINI_MODEL,
        inputTokens: inTok,
        outputTokens: outTok,
        latencyMs,
        status: 'success',
      });

      return { outputText: res.outputText, inputTokens: inTok, outputTokens: outTok, latencyMs };
    } catch (err) {
      lastClassified = classifyGeminiError(err);
      if (!lastClassified.retryable || attempt === 1) {
        logAiUsage({
          user: params.user,
          feature: params.feature,
          model: GEMINI_MODEL,
          inputTokens: estimateTokensFromText(`${params.systemInstruction}\n${params.input}`),
          outputTokens: 0,
          latencyMs: Date.now() - startedAt,
          status: 'error',
          errorMessage: lastClassified.message,
        });
        throw new AiHttpError(lastClassified.message, lastClassified.status);
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  throw new AiHttpError(lastClassified?.message || 'AI execution failed.', lastClassified?.status || 502);
}
