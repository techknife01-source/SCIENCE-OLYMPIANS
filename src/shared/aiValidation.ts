import crypto from 'crypto';
import type { DifficultyLevel, GeneratedMcqDraft } from './types';

const VALID_DIFFICULTIES: DifficultyLevel[] = ['easy', 'medium', 'hard', 'olympiad'];

export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

export function parseJsonLenient<T = unknown>(raw: string): T {
  const cleaned = stripMarkdownCodeFences(raw);
  return JSON.parse(cleaned) as T;
}

export interface ValidateMcqOptions {
  fallbackDifficulty?: DifficultyLevel;
  expectedCount?: number;
}

/**
 * Validates and normalizes AI-generated MCQs:
 * - Requires non-empty prompt and explanation
 * - Requires exactly 4 distinct non-empty options
 * - Normalizes correctAnswer against the 4 options (supports exact or case/whitespace-insensitive match or A/B/C/D index)
 * - Ensures valid difficulty and positive marks
 */
export function validateGeneratedMcqs(
  rawItems: unknown,
  opts: ValidateMcqOptions = {}
): { valid: GeneratedMcqDraft[]; rejectedCount: number; reasons: string[] } {
  if (!Array.isArray(rawItems)) {
    return { valid: [], rejectedCount: 1, reasons: ['AI response did not return a questions array.'] };
  }

  const valid: GeneratedMcqDraft[] = [];
  const reasons: string[] = [];
  let rejectedCount = 0;

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') {
      rejectedCount++;
      reasons.push(`Item ${i + 1}: not an object.`);
      continue;
    }

    const prompt = String(item.prompt ?? '').trim();
    if (prompt.length < 10) {
      rejectedCount++;
      reasons.push(`Item ${i + 1}: prompt too short.`);
      continue;
    }

    const rawOptions = Array.isArray(item.options)
      ? item.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [];

    // Deduplicate options while preserving order
    const uniqueOptions: string[] = [];
    const seenLower = new Set<string>();
    for (const opt of rawOptions) {
      const key = opt.toLowerCase();
      if (!seenLower.has(key)) {
        seenLower.add(key);
        uniqueOptions.push(opt);
      }
    }

    if (uniqueOptions.length !== 4) {
      rejectedCount++;
      reasons.push(`Item ${i + 1}: expected 4 distinct options, got ${uniqueOptions.length}.`);
      continue;
    }

    const rawCorrect = String(item.correctAnswer ?? '').trim();
    let matchedOption = uniqueOptions.find((o) => o === rawCorrect);
    if (!matchedOption && rawCorrect) {
      matchedOption = uniqueOptions.find((o) => o.toLowerCase() === rawCorrect.toLowerCase());
    }
    if (!matchedOption) {
      // Handle letter answers like "A", "B", "C", "D" or "Option A"
      const letterMatch = rawCorrect.match(/^(?:option\s*)?([A-D])$/i);
      if (letterMatch) {
        const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
        if (idx >= 0 && idx < 4) {
          matchedOption = uniqueOptions[idx];
        }
      }
    }

    if (!matchedOption) {
      rejectedCount++;
      reasons.push(`Item ${i + 1}: correctAnswer "${rawCorrect}" does not match any of the 4 options.`);
      continue;
    }

    const explanation = String(item.explanation ?? '').trim();
    if (explanation.length < 8) {
      rejectedCount++;
      reasons.push(`Item ${i + 1}: missing explanation.`);
      continue;
    }

    const rawDiff = String(item.difficulty ?? opts.fallbackDifficulty ?? 'medium')
      .trim()
      .toLowerCase() as DifficultyLevel;
    const difficulty: DifficultyLevel = VALID_DIFFICULTIES.includes(rawDiff)
      ? rawDiff
      : opts.fallbackDifficulty ?? 'medium';

    const marksNum = Number(item.marks);
    const marks = Number.isFinite(marksNum) && marksNum >= 1 && marksNum <= 20 ? Math.round(marksNum) : 4;
    const negNum = Number(item.negativeMarks);
    const negativeMarks =
      Number.isFinite(negNum) && negNum >= 0 && negNum <= 10 ? Number(negNum.toFixed(1)) : 1;

    const formulaRaw = item.formula === null || item.formula === undefined ? '' : String(item.formula).trim();

    valid.push({
      tempId: `ai_q_${crypto.randomUUID().slice(0, 8)}`,
      prompt,
      formula: formulaRaw.length > 0 ? formulaRaw : null,
      options: [uniqueOptions[0], uniqueOptions[1], uniqueOptions[2], uniqueOptions[3]],
      correctAnswer: matchedOption,
      explanation,
      marks,
      negativeMarks,
      difficulty,
    });
  }

  return {
    valid: opts.expectedCount ? valid.slice(0, opts.expectedCount) : valid,
    rejectedCount,
    reasons,
  };
}

/**
 * Estimates Gemini API call cost in USD based on input and output tokens.
 * Uses conservative Flash-tier reference pricing ($0.15 / 1M input, $0.60 / 1M output)
 * strictly for internal administrator monitoring.
 */
export function estimateGeminiCostUsd(inputTokens: number, outputTokens: number): number {
  const safeIn = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0);
  const safeOut = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0);
  const cost = (safeIn / 1_000_000) * 0.15 + (safeOut / 1_000_000) * 0.6;
  return Number(cost.toFixed(6));
}

export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}
