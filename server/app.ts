import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import { db, logAudit, seedDatabaseIfEmpty, UPLOADS_DIR } from './db';
import {
  authRateLimiter,
  clearSessionCookie,
  examRateLimiter,
  extractTokenFromRequest,
  getClientIp,
  hashPassword,
  publicRateLimiter,
  setSessionCookie,
  signSessionToken,
  verifyCsrfForMutations,
  verifyPassword,
  verifySessionToken,
} from './auth';
import {
  calculateViolationAction,
  computeExamResult,
  shuffleWithSeed,
  validateBulkQuestionRows,
} from '../src/shared/examEngine';
import {
  generateCertificatePdfBuffer,
  generateExamClassReportExcelBuffer,
  generateExamClassReportPdfBuffer,
  generateQuestionTemplateExcelBuffer,
  generateStudyMaterialPdfBuffer,
  parseUploadedSpreadsheetRows,
} from './reports';
import {
  AiHttpError,
  aiRateLimiter,
  executeAiFeature,
  getAiFeatureFlags,
  getAiUsageSummary,
  getUserDailyAiUsageCount,
} from './ai';
import { parseJsonLenient, validateGeneratedMcqs } from '../src/shared/aiValidation';
import type {
  AiPerformanceReport,
  GeneratedMcqDraft,
  Question,
  QuestionPublic,
  StudentResponseMap,
  UserAccount,
  UserRole,
} from '../src/shared/types';

seedDatabaseIfEmpty();

declare global {
  namespace Express {
    interface Request {
      authUser?: UserAccount;
    }
  }
}

function mapUserRow(row: any): UserAccount {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    classId: row.class_id ?? null,
    className: row.class_name ?? null,
    schoolName: row.school_name ?? '',
    qualification: row.qualification ?? '',
    createdAt: row.created_at,
  };
}

function mapQuestionRow(row: any): Question {
  return {
    id: row.id,
    classId: row.class_id,
    subjectId: row.subject_id,
    chapterId: row.chapter_id,
    type: row.type,
    difficulty: row.difficulty,
    prompt: row.prompt,
    formula: row.formula ?? null,
    imageUrl: row.image_url ?? null,
    options: JSON.parse(row.options_json || '[]'),
    matchPairs: JSON.parse(row.match_pairs_json || '[]'),
    correctAnswer: JSON.parse(row.correct_answer_json),
    explanation: row.explanation || '',
    marks: Number(row.marks),
    negativeMarks: Number(row.negative_marks),
    createdBy: row.created_by,
    createdAt: row.created_at,
    className: row.class_name,
    subjectName: row.subject_name,
    chapterName: row.chapter_name,
  };
}

function sanitizeQuestionForStudent(q: Question, randomizeOptions: boolean, seed: string): QuestionPublic {
  let options = [...q.options];
  if (randomizeOptions && (q.type === 'single_mcq' || q.type === 'multiple_mcq' || q.type === 'image_mcq')) {
    options = shuffleWithSeed(options, `${seed}_${q.id}`);
  }
  // For match_following, strip right-side mapping order and shuffle right column options
  let matchPairs = q.matchPairs;
  if (q.type === 'match_following' && Array.isArray(q.matchPairs)) {
    const shuffledRights = shuffleWithSeed(
      q.matchPairs.map((p) => p.right),
      `${seed}_${q.id}_match`
    );
    options = shuffledRights;
    matchPairs = q.matchPairs.map((p) => ({ left: p.left, right: '' }));
  }

  const { correctAnswer: _ca, explanation: _exp, ...publicFields } = q;
  return {
    ...publicFields,
    options,
    matchPairs,
  };
}

function mapExamRow(row: any) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    classId: row.class_id,
    subjectId: row.subject_id,
    chapterId: row.chapter_id ?? null,
    className: row.class_name,
    subjectName: row.subject_name,
    chapterName: row.chapter_name ?? null,
    mode: row.mode,
    accessTier: row.access_tier,
    durationMinutes: Number(row.duration_minutes),
    totalMarks: Number(row.total_marks),
    passingPercentage: Number(row.passing_percentage),
    negativeMarkingEnabled: Boolean(row.negative_marking_enabled),
    difficulty: row.difficulty,
    maxAttempts: Number(row.max_attempts),
    randomizeQuestions: Boolean(row.randomize_questions),
    randomizeOptions: Boolean(row.randomize_options),
    requireFullscreen: Boolean(row.require_fullscreen),
    maxViolations: Number(row.max_violations),
    autoSubmitOnViolation: Boolean(row.auto_submit_on_violation),
    allowWebcamProctoring: Boolean(row.allow_webcam_proctoring),
    resultPublishMode: row.result_publish_mode,
    resultsPublished: Boolean(row.results_published),
    startTime: row.start_time ?? null,
    endTime: row.end_time ?? null,
    instructions: row.instructions ?? '',
    questionCount: Number(row.question_count ?? 0),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function getExamQuestions(examId: string): Question[] {
  const rows = db
    .prepare(
      `SELECT q.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name
       FROM exam_questions eq
       JOIN questions q ON q.id = eq.question_id
       LEFT JOIN classes c ON c.id = q.class_id
       LEFT JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN chapters ch ON ch.id = q.chapter_id
       WHERE eq.exam_id = ?
       ORDER BY eq.sort_order ASC`
    )
    .all(examId) as any[];
  return rows.map(mapQuestionRow);
}

function finalizeAttemptSubmission(
  attemptId: string,
  status: 'submitted' | 'auto_submitted'
): { resultId: string; percentage: number; passed: boolean } {
  const attempt = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(attemptId) as any;
  if (!attempt) {
    throw new Error('Attempt not found');
  }
  if (attempt.status !== 'in_progress') {
    const existingRes = db.prepare('SELECT * FROM results WHERE attempt_id = ?').get(attemptId) as any;
    return {
      resultId: existingRes?.id ?? '',
      percentage: Number(existingRes?.percentage ?? 0),
      passed: Boolean(existingRes?.passed),
    };
  }

  const exam = db.prepare('SELECT * FROM examinations WHERE id = ?').get(attempt.exam_id) as any;
  const questions = getExamQuestions(attempt.exam_id);
  const responses: StudentResponseMap = JSON.parse(attempt.responses_json || '{}');

  const computed = computeExamResult(questions, responses, {
    negativeMarkingEnabled: Boolean(exam.negative_marking_enabled),
    passingPercentage: Number(exam.passing_percentage),
  });

  const submittedAt = new Date().toISOString();
  const startedMs = new Date(attempt.started_at).getTime();
  const timeSpentSeconds = Math.max(
    1,
    Math.min(
      Number(exam.duration_minutes) * 60,
      Math.floor((Date.now() - startedMs) / 1000)
    )
  );

  const resultId = `res_${crypto.randomUUID().slice(0, 12)}`;

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE exam_attempts SET status = ?, submitted_at = ? WHERE id = ?`
    ).run(status, submittedAt, attemptId);

    db.prepare(
      `INSERT INTO results (
        id, attempt_id, exam_id, student_id, total_marks, obtained_marks, percentage,
        correct_count, incorrect_count, unattempted_count, accuracy, time_spent_seconds,
        passed, subject_breakdown_json, chapter_breakdown_json, per_question_status_json, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      resultId,
      attemptId,
      attempt.exam_id,
      attempt.student_id,
      computed.totalMarks,
      computed.obtainedMarks,
      computed.percentage,
      computed.correctCount,
      computed.incorrectCount,
      computed.unattemptedCount,
      computed.accuracy,
      timeSpentSeconds,
      computed.passed ? 1 : 0,
      JSON.stringify(computed.subjectBreakdown),
      JSON.stringify(computed.chapterBreakdown),
      JSON.stringify(computed.perQuestionStatus),
      submittedAt
    );

    if (computed.passed && Boolean(exam.results_published)) {
      const rankRow = db
        .prepare(
          `SELECT COUNT(*) + 1 as r FROM results WHERE exam_id = ? AND percentage > ?`
        )
        .get(attempt.exam_id, computed.percentage) as { r: number };

      db.prepare(
        `INSERT OR IGNORE INTO certificates (id, student_id, exam_id, attempt_id, score_percentage, rank, verification_code, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `cert_${crypto.randomUUID().slice(0, 10)}`,
        attempt.student_id,
        attempt.exam_id,
        attemptId,
        computed.percentage,
        rankRow.r,
        `SO-2026-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        submittedAt
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { resultId, percentage: computed.percentage, passed: computed.passed };
}

function attachUserIfPresent(req: express.Request): UserAccount | null {
  const token = extractTokenFromRequest(req);
  if (!token) return null;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const row = db
    .prepare(
      `SELECT u.*, c.name as class_name FROM users u
       LEFT JOIN classes c ON c.id = u.class_id
       WHERE u.id = ?`
    )
    .get(payload.userId) as any;
  if (!row || row.status !== 'active') return null;
  const user = mapUserRow(row);
  req.authUser = user;
  return user;
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const user = attachUserIfPresent(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const user = attachUserIfPresent(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(user.role)) {
      logAudit({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'UNAUTHORIZED_ROLE_ACCESS',
        targetType: 'route',
        targetId: req.originalUrl,
        details: `Attempted access requiring [${roles.join(',')}]`,
        ipAddress: getClientIp(req),
      });
      res.status(403).json({ error: 'Forbidden: insufficient role permissions.' });
      return;
    }
    next();
  };
}

// Strict multer uploaders
const uploadImage = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `qimg_${crypto.randomUUID().slice(0, 12)}${ext}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.png', '.jpg', '.jpeg', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext) && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPG, and WebP images up to 2MB are allowed.'));
    }
  },
});

const uploadSpreadsheet = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.csv', '.xlsx'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only .csv and .xlsx files up to 4MB are accepted.'));
    }
  },
});

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/api', verifyCsrfForMutations);

  // =========================================================================
  // PUBLIC ENDPOINTS
  // =========================================================================
  app.get('/api/public/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/public/overview', publicRateLimiter, (_req, res) => {
    const classes = db.prepare('SELECT id, name, grade_level as gradeLevel FROM classes ORDER BY grade_level').all();
    const subjects = db.prepare('SELECT id, name, code, description FROM subjects ORDER BY name').all();
    const chapters = db
      .prepare(
        `SELECT ch.id, ch.subject_id as subjectId, ch.class_id as classId, ch.name,
                s.name as subjectName, c.name as className
         FROM chapters ch
         JOIN subjects s ON s.id = ch.subject_id
         JOIN classes c ON c.id = ch.class_id`
      )
      .all();

    const exams = db
      .prepare(
        `SELECT e.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name,
                (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) as question_count
         FROM examinations e
         LEFT JOIN classes c ON c.id = e.class_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN chapters ch ON ch.id = e.chapter_id
         ORDER BY e.created_at DESC`
      )
      .all()
      .map(mapExamRow);

    const notices = db
      .prepare(
        `SELECT id, title, category, content, pinned, created_at as createdAt
         FROM notices ORDER BY pinned DESC, created_at DESC LIMIT 8`
      )
      .all();

    const materials = db
      .prepare(
        `SELECT m.id, m.title, m.description, m.class_id as classId, m.subject_id as subjectId,
                c.name as className, s.name as subjectName, m.material_type as materialType,
                m.access_tier as accessTier, m.resource_url as resourceUrl, m.created_at as createdAt
         FROM study_materials m
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN subjects s ON s.id = m.subject_id
         ORDER BY m.created_at DESC`
      )
      .all();

    const leaderboard = db
      .prepare(
        `SELECT u.id as studentId, u.name as studentName, u.school_name as schoolName, c.name as className,
                ROUND(AVG(r.percentage), 1) as avgPercentage,
                COUNT(r.id) as examsCompleted,
                ROUND(AVG(r.accuracy), 1) as avgAccuracy
         FROM results r
         JOIN users u ON u.id = r.student_id
         LEFT JOIN classes c ON c.id = u.class_id
         JOIN examinations e ON e.id = r.exam_id
         WHERE u.status = 'active' AND e.results_published = 1
         GROUP BY u.id
         ORDER BY avgPercentage DESC, avgAccuracy DESC
         LIMIT 10`
      )
      .all();

    const dailyQuizRow = db.prepare('SELECT * FROM daily_quiz ORDER BY active_date DESC LIMIT 1').get() as any;
    const dailyQuiz = dailyQuizRow
      ? {
          id: dailyQuizRow.id,
          subject: dailyQuizRow.subject,
          prompt: dailyQuizRow.prompt,
          formula: dailyQuizRow.formula,
          options: JSON.parse(dailyQuizRow.options_json),
        }
      : null;

    const stats = {
      studentsCount: (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'student'`).get() as any).c,
      questionsCount: (db.prepare('SELECT COUNT(*) as c FROM questions').get() as any).c,
      examsCount: (db.prepare('SELECT COUNT(*) as c FROM examinations').get() as any).c,
      attemptsCount: (db.prepare('SELECT COUNT(*) as c FROM exam_attempts').get() as any).c,
    };

    const bannerRow = db.prepare(`SELECT value FROM system_settings WHERE key = 'announcement_banner'`).get() as any;

    res.json({
      classes,
      subjects,
      chapters,
      exams,
      notices,
      materials,
      leaderboard,
      dailyQuiz,
      stats,
      announcementBanner: bannerRow?.value ?? '',
    });
  });

  app.post('/api/public/daily-quiz/check', publicRateLimiter, (req, res) => {
    const schema = z.object({
      quizId: z.string().min(1),
      selectedOption: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select an answer option.' });
      return;
    }
    const quiz = db.prepare('SELECT * FROM daily_quiz WHERE id = ?').get(parsed.data.quizId) as any;
    if (!quiz) {
      res.status(404).json({ error: 'Daily quiz not found.' });
      return;
    }
    const isCorrect =
      parsed.data.selectedOption.trim().toLowerCase() === quiz.correct_answer.trim().toLowerCase();
    res.json({
      isCorrect,
      correctAnswer: quiz.correct_answer,
      explanation: quiz.explanation,
    });
  });

  app.get('/api/public/materials/:id/download', publicRateLimiter, async (req, res) => {
    const mat = db
      .prepare(
        `SELECT m.*, c.name as class_name, s.name as subject_name
         FROM study_materials m
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN subjects s ON s.id = m.subject_id
         WHERE m.id = ?`
      )
      .get(req.params.id) as any;
    if (!mat) {
      res.status(404).json({ error: 'Study material not found.' });
      return;
    }
    if (mat.access_tier === 'premium') {
      const user = attachUserIfPresent(req);
      if (!user) {
        res.status(403).json({ error: 'Premium material requires signing in to a student or faculty account.' });
        return;
      }
    }
    const pdfBuffer = await generateStudyMaterialPdfBuffer({
      title: mat.title,
      subjectName: mat.subject_name || 'Science',
      className: mat.class_name || 'All Classes',
      description: mat.description,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${mat.id}_study_notes.pdf"`);
    res.send(pdfBuffer);
  });

  app.post('/api/public/contact', publicRateLimiter, (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(160),
      subject: z.string().trim().min(3).max(160),
      message: z.string().trim().min(10).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contact details.' });
      return;
    }
    const id = `msg_${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      `INSERT INTO support_messages (id, name, email, subject, message, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`
    ).run(id, parsed.data.name, parsed.data.email, parsed.data.subject, parsed.data.message, new Date().toISOString());

    res.status(201).json({ id, message: 'Thank you. Your inquiry has been received by the Science Olympians support desk.' });
  });

  // =========================================================================
  // AUTHENTICATION ENDPOINTS
  // =========================================================================
  app.get('/api/auth/status', (req, res) => {
    const user = attachUserIfPresent(req);
    const adminCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`).get() as any).c;
    const isDevMode = process.env.NODE_ENV !== 'production';
    res.json({
      user,
      adminClaimRequired: adminCount === 0,
      requireBootstrapPasscode: Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim()),
      isDevMode,
    });
  });

  app.post('/api/auth/register', authRateLimiter, (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(160),
      password: z.string().min(8).max(128),
      role: z.enum(['student', 'teacher']).default('student'),
      classId: z.string().optional(),
      schoolName: z.string().trim().max(160).optional(),
      qualification: z.string().trim().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Never allow client-supplied admin role via registration
    const role: UserRole = parsed.data.role === 'teacher' ? 'teacher' : 'student';
    const allowSettingKey = role === 'teacher' ? 'allow_teacher_registration' : 'allow_student_registration';
    const regSetting = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(allowSettingKey) as any;
    if (regSetting && regSetting.value === 'false') {
      res.status(403).json({ error: `${role} registration is currently disabled by the administrator.` });
      return;
    }

    const status = role === 'teacher' ? 'pending' : 'active';
    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const classId = role === 'student' ? parsed.data.classId || 'c10' : null;

    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, status, class_id, school_name, qualification, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      parsed.data.name,
      email,
      hashPassword(parsed.data.password),
      role,
      status,
      classId,
      parsed.data.schoolName || '',
      parsed.data.qualification || '',
      now
    );

    logAudit({
      actorId: id,
      actorEmail: email,
      actorRole: role,
      action: 'USER_REGISTERED',
      targetType: 'user',
      targetId: id,
      details: `Registered with status=${status}`,
      ipAddress: getClientIp(req),
    });

    if (status === 'pending') {
      res.status(201).json({
        pendingApproval: true,
        message: 'Faculty account submitted. An administrator must approve your account before sign-in.',
      });
      return;
    }

    const token = signSessionToken({ userId: id, email, role });
    setSessionCookie(res, req, token);
    const createdRow = db
      .prepare(`SELECT u.*, c.name as class_name FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`)
      .get(id);
    res.status(201).json({ token, user: mapUserRow(createdRow) });
  });

  app.post('/api/auth/login', authRateLimiter, (req, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1),
      portalRole: z.enum(['student', 'teacher', 'admin']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const row = db
      .prepare(
        `SELECT u.*, c.name as class_name FROM users u
         LEFT JOIN classes c ON c.id = u.class_id
         WHERE u.email = ?`
      )
      .get(email) as any;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      logAudit({
        actorEmail: email,
        action: 'LOGIN_FAILED',
        targetType: 'auth',
        details: 'Invalid email or password',
        ipAddress: getClientIp(req),
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (parsed.data.portalRole && row.role !== parsed.data.portalRole) {
      res.status(403).json({
        error: `This account is registered as "${row.role}". Please use the ${row.role} login portal.`,
      });
      return;
    }

    if (row.status === 'pending') {
      res.status(403).json({ error: 'Your faculty account is awaiting administrator approval.' });
      return;
    }
    if (row.status === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended. Contact the administrator.' });
      return;
    }

    const token = signSessionToken({ userId: row.id, email: row.email, role: row.role });
    setSessionCookie(res, req, token);

    logAudit({
      actorId: row.id,
      actorEmail: row.email,
      actorRole: row.role,
      action: 'LOGIN_SUCCESS',
      targetType: 'auth',
      ipAddress: getClientIp(req),
    });

    res.json({ token, user: mapUserRow(row) });
  });

  // One-time atomic first-run Admin setup (no hardcoded default admin password!)
  app.post('/api/auth/admin-setup', authRateLimiter, (req, res) => {
    const adminCount = (db.prepare(`SELECT COUNT(*) as c FROM users WHERE role = 'admin'`).get() as any).c;
    if (adminCount > 0) {
      res.status(403).json({ error: 'Administrator account has already been claimed. Please sign in.' });
      return;
    }

    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(160),
      password: z.string().min(10).max(128),
      bootstrapPasscode: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin setup input (password min 10 chars).' });
      return;
    }

    const expectedPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    if (expectedPasscode) {
      const supplied = parsed.data.bootstrapPasscode ?? '';
      const a = Buffer.from(supplied);
      const b = Buffer.from(expectedPasscode);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({ error: 'Invalid bootstrap passcode.' });
        return;
      }
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'Email already in use by another account.' });
      return;
    }

    const id = `usr_admin_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, status, class_id, school_name, qualification, created_at)
       VALUES (?, ?, ?, ?, 'admin', 'active', NULL, 'Science Olympians HQ', 'Platform Administrator', ?)`
    ).run(id, parsed.data.name, email, hashPassword(parsed.data.password), now);

    const token = signSessionToken({ userId: id, email, role: 'admin' });
    setSessionCookie(res, req, token);

    logAudit({
      actorId: id,
      actorEmail: email,
      actorRole: 'admin',
      action: 'ADMIN_CLAIMED',
      targetType: 'user',
      targetId: id,
      details: 'Initial administrator account claimed via setup gate',
      ipAddress: getClientIp(req),
    });

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.status(201).json({ token, user: mapUserRow(userRow) });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // =========================================================================
  // STUDENT ENDPOINTS
  // =========================================================================
  app.get('/api/student/dashboard', requireRole('student'), (req, res) => {
    const student = req.authUser!;
    const resultsRows = db
      .prepare(
        `SELECT r.*, e.title as exam_title, e.results_published, a.violation_count, a.review_status
         FROM results r
         JOIN examinations e ON e.id = r.exam_id
         JOIN exam_attempts a ON a.id = r.attempt_id
         WHERE r.student_id = ?
         ORDER BY r.submitted_at DESC`
      )
      .all(student.id) as any[];

    const publishedResults = resultsRows.filter((r) => Boolean(r.results_published));
    const totalAttempts = resultsRows.length;
    const avgScore =
      publishedResults.length > 0
        ? Number(
            (
              publishedResults.reduce((acc, r) => acc + Number(r.percentage), 0) /
              publishedResults.length
            ).toFixed(1)
          )
        : 0;
    const highestScore =
      publishedResults.length > 0
        ? Math.max(...publishedResults.map((r) => Number(r.percentage)))
        : 0;
    const avgAccuracy =
      publishedResults.length > 0
        ? Number(
            (
              publishedResults.reduce((acc, r) => acc + Number(r.accuracy), 0) /
              publishedResults.length
            ).toFixed(1)
          )
        : 0;

    // Compute rank among students
    const rankRows = db
      .prepare(
        `SELECT r.student_id, AVG(r.percentage) as avg_pct
         FROM results r
         JOIN examinations e ON e.id = r.exam_id
         WHERE e.results_published = 1
         GROUP BY r.student_id
         ORDER BY avg_pct DESC`
      )
      .all() as Array<{ student_id: string; avg_pct: number }>;
    const rankIndex = rankRows.findIndex((r) => r.student_id === student.id);
    const currentRank = rankIndex >= 0 ? rankIndex + 1 : null;

    // Aggregate subject-wise & chapter-wise performance
    const subjectAgg = new Map<string, { name: string; obtained: number; total: number; correct: number; attempted: number }>();
    const chapterAgg = new Map<string, { name: string; obtained: number; total: number; correct: number; attempted: number }>();

    for (const r of publishedResults) {
      const sList = JSON.parse(r.subject_breakdown_json || '[]') as any[];
      for (const s of sList) {
        const cur = subjectAgg.get(s.name) ?? { name: s.name, obtained: 0, total: 0, correct: 0, attempted: 0 };
        cur.obtained += Number(s.obtainedMarks);
        cur.total += Number(s.totalMarks);
        cur.correct += Number(s.correct);
        cur.attempted += Number(s.correct) + Number(s.incorrect);
        subjectAgg.set(s.name, cur);
      }
      const cList = JSON.parse(r.chapter_breakdown_json || '[]') as any[];
      for (const ch of cList) {
        const cur = chapterAgg.get(ch.name) ?? { name: ch.name, obtained: 0, total: 0, correct: 0, attempted: 0 };
        cur.obtained += Number(ch.obtainedMarks);
        cur.total += Number(ch.totalMarks);
        cur.correct += Number(ch.correct);
        cur.attempted += Number(ch.correct) + Number(ch.incorrect);
        chapterAgg.set(ch.name, cur);
      }
    }

    const subjectPerformance = Array.from(subjectAgg.values()).map((s) => ({
      name: s.name,
      scorePercentage: s.total > 0 ? Number(((Math.max(0, s.obtained) / s.total) * 100).toFixed(1)) : 0,
      accuracy: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0,
    }));

    const chapterPerformance = Array.from(chapterAgg.values()).map((c) => ({
      name: c.name,
      scorePercentage: c.total > 0 ? Number(((Math.max(0, c.obtained) / c.total) * 100).toFixed(1)) : 0,
      accuracy: c.attempted > 0 ? Number(((c.correct / c.attempted) * 100).toFixed(1)) : 0,
    }));

    const allExams = db
      .prepare(
        `SELECT e.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name,
                (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) as question_count,
                (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = ?) as my_attempts,
                (SELECT id FROM exam_attempts a WHERE a.exam_id = e.id AND a.student_id = ? AND a.status = 'in_progress' LIMIT 1) as active_attempt_id
         FROM examinations e
         LEFT JOIN classes c ON c.id = e.class_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN chapters ch ON ch.id = e.chapter_id
         ORDER BY e.created_at DESC`
      )
      .all(student.id, student.id)
      .map((row: any) => ({
        ...mapExamRow(row),
        myAttempts: Number(row.my_attempts ?? 0),
        activeAttemptId: row.active_attempt_id ?? null,
      }));

    const certificates = db
      .prepare(
        `SELECT cert.id, cert.student_id as studentId, u.name as studentName, cert.exam_id as examId,
                e.title as examTitle, cert.score_percentage as scorePercentage, cert.rank,
                cert.issued_at as issuedAt, cert.verification_code as verificationCode
         FROM certificates cert
         JOIN users u ON u.id = cert.student_id
         JOIN examinations e ON e.id = cert.exam_id
         WHERE cert.student_id = ?
         ORDER BY cert.issued_at DESC`
      )
      .all(student.id);

    const notices = db
      .prepare('SELECT id, title, category, content, pinned, created_at as createdAt FROM notices ORDER BY pinned DESC, created_at DESC LIMIT 6')
      .all();

    const materials = db
      .prepare(
        `SELECT m.id, m.title, m.description, m.class_id as classId, m.subject_id as subjectId,
                c.name as className, s.name as subjectName, m.material_type as materialType,
                m.access_tier as accessTier, m.resource_url as resourceUrl, m.created_at as createdAt
         FROM study_materials m
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN subjects s ON s.id = m.subject_id
         ORDER BY m.created_at DESC`
      )
      .all();

    const subjects = db.prepare('SELECT id, name, code, description FROM subjects ORDER BY name').all();

    res.json({
      profile: student,
      kpis: {
        totalAttempts,
        avgScore,
        highestScore,
        currentRank,
        avgAccuracy,
      },
      history: resultsRows.map((r) => ({
        attemptId: r.attempt_id,
        examId: r.exam_id,
        examTitle: r.exam_title,
        totalMarks: Number(r.total_marks),
        obtainedMarks: Boolean(r.results_published) ? Number(r.obtained_marks) : null,
        percentage: Boolean(r.results_published) ? Number(r.percentage) : null,
        accuracy: Boolean(r.results_published) ? Number(r.accuracy) : null,
        passed: Boolean(r.results_published) ? Boolean(r.passed) : null,
        resultsPublished: Boolean(r.results_published),
        violationCount: Number(r.violation_count),
        reviewStatus: r.review_status,
        submittedAt: r.submitted_at,
      })),
      subjectPerformance,
      chapterPerformance,
      exams: allExams,
      certificates,
      notices,
      materials,
      subjects,
      aiFeatures: getAiFeatureFlags(),
      aiQuotaUsedToday: getUserDailyAiUsageCount(student.id),
    });
  });

  app.post('/api/student/exams/:examId/start', requireRole('student'), examRateLimiter, (req, res) => {
    const student = req.authUser!;
    const examRow = db
      .prepare(
        `SELECT e.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name,
                (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) as question_count
         FROM examinations e
         LEFT JOIN classes c ON c.id = e.class_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN chapters ch ON ch.id = e.chapter_id
         WHERE e.id = ?`
      )
      .get(req.params.examId) as any;

    if (!examRow) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }

    const nowMs = Date.now();
    if (examRow.mode === 'scheduled') {
      if (examRow.start_time && nowMs < new Date(examRow.start_time).getTime()) {
        res.status(403).json({ error: 'This scheduled examination has not opened yet.' });
        return;
      }
      if (examRow.end_time && nowMs > new Date(examRow.end_time).getTime()) {
        res.status(403).json({ error: 'This scheduled examination window has closed.' });
        return;
      }
    }

    const questions = getExamQuestions(examRow.id);
    if (questions.length === 0) {
      res.status(400).json({ error: 'This examination currently has no questions.' });
      return;
    }

    // Resume existing active session to prevent duplicate active sessions!
    const activeAttempt = db
      .prepare(
        `SELECT * FROM exam_attempts WHERE exam_id = ? AND student_id = ? AND status = 'in_progress' LIMIT 1`
      )
      .get(examRow.id, student.id) as any;

    if (activeAttempt) {
      if (nowMs >= new Date(activeAttempt.expires_at).getTime()) {
        finalizeAttemptSubmission(activeAttempt.id, 'auto_submitted');
        res.status(409).json({ error: 'Previous active session expired and was automatically submitted.' });
        return;
      }

      const orderedIds: string[] = JSON.parse(activeAttempt.question_order_json);
      const qMap = new Map(questions.map((q) => [q.id, q]));
      const orderedQuestions = orderedIds
        .map((id) => qMap.get(id))
        .filter((q): q is Question => Boolean(q))
        .map((q) => sanitizeQuestionForStudent(q, Boolean(examRow.randomize_options), activeAttempt.seed));

      res.json({
        attempt: {
          id: activeAttempt.id,
          examId: activeAttempt.exam_id,
          startedAt: activeAttempt.started_at,
          expiresAt: activeAttempt.expires_at,
          remainingSeconds: Math.max(1, Math.floor((new Date(activeAttempt.expires_at).getTime() - nowMs) / 1000)),
          responses: JSON.parse(activeAttempt.responses_json || '{}'),
          violationCount: Number(activeAttempt.violation_count),
          webcamConsented: Boolean(activeAttempt.webcam_consented),
        },
        exam: mapExamRow(examRow),
        questions: orderedQuestions,
      });
      return;
    }

    // Enforce max attempts
    const completedCountRow = db
      .prepare(
        `SELECT COUNT(*) as c FROM exam_attempts WHERE exam_id = ? AND student_id = ? AND status != 'in_progress'`
      )
      .get(examRow.id, student.id) as { c: number };
    if (completedCountRow.c >= Number(examRow.max_attempts)) {
      res.status(403).json({ error: `Maximum allowed attempts (${examRow.max_attempts}) reached for this examination.` });
      return;
    }

    const attemptId = `att_${crypto.randomUUID().slice(0, 12)}`;
    const seed = crypto.randomBytes(8).toString('hex');
    const orderedQuestionsRaw = Boolean(examRow.randomize_questions)
      ? shuffleWithSeed(questions, seed)
      : questions;
    const questionOrderIds = orderedQuestionsRaw.map((q) => q.id);

    const startedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + Number(examRow.duration_minutes) * 60 * 1000).toISOString();
    const webcamConsented = req.body?.webcamConsented ? 1 : 0;

    db.prepare(
      `INSERT INTO exam_attempts (
        id, exam_id, student_id, status, started_at, expires_at, responses_json,
        question_order_json, violation_count, webcam_consented, review_status, seed
      ) VALUES (?, ?, ?, 'in_progress', ?, ?, '{}', ?, 0, ?, 'pending', ?)`
    ).run(attemptId, examRow.id, student.id, startedAt, expiresAt, JSON.stringify(questionOrderIds), webcamConsented, seed);

    if (webcamConsented) {
      db.prepare(
        `INSERT INTO security_events (id, attempt_id, exam_id, student_id, event_type, details, created_at)
         VALUES (?, ?, ?, ?, 'webcam_consent', 'Student consented to optional webcam proctoring check.', ?)`
      ).run(`sec_${crypto.randomUUID().slice(0, 10)}`, attemptId, examRow.id, student.id, startedAt);
    }

    // NEVER return correctAnswer or explanation in student exam start payload!
    const sanitizedQuestions = orderedQuestionsRaw.map((q) =>
      sanitizeQuestionForStudent(q, Boolean(examRow.randomize_options), seed)
    );

    res.status(201).json({
      attempt: {
        id: attemptId,
        examId: examRow.id,
        startedAt,
        expiresAt,
        remainingSeconds: Number(examRow.duration_minutes) * 60,
        responses: {},
        violationCount: 0,
        webcamConsented: Boolean(webcamConsented),
      },
      exam: mapExamRow(examRow),
      questions: sanitizedQuestions,
    });
  });

  app.put('/api/student/attempts/:attemptId/answer', requireRole('student'), examRateLimiter, (req, res) => {
    const student = req.authUser!;
    const attempt = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(req.params.attemptId) as any;
    if (!attempt || attempt.student_id !== student.id) {
      res.status(404).json({ error: 'Active attempt not found.' });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.status(409).json({ error: 'Examination attempt is already finalized.', status: attempt.status });
      return;
    }

    // Enforce server-side deadline with 10-second grace for network latency
    if (Date.now() > new Date(attempt.expires_at).getTime() + 10_000) {
      const finalized = finalizeAttemptSubmission(attempt.id, 'auto_submitted');
      res.status(409).json({ error: 'Time expired. Examination was automatically submitted.', autoSubmitted: true, finalized });
      return;
    }

    const schema = z.object({
      questionId: z.string().min(1),
      answer: z.unknown(),
      markedForReview: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid answer payload.' });
      return;
    }

    const responses: StudentResponseMap = JSON.parse(attempt.responses_json || '{}');
    responses[parsed.data.questionId] = {
      answer: parsed.data.answer,
      markedForReview: Boolean(parsed.data.markedForReview),
    };

    db.prepare('UPDATE exam_attempts SET responses_json = ? WHERE id = ?').run(
      JSON.stringify(responses),
      attempt.id
    );

    res.json({
      saved: true,
      remainingSeconds: Math.max(0, Math.floor((new Date(attempt.expires_at).getTime() - Date.now()) / 1000)),
    });
  });

  app.post('/api/student/attempts/:attemptId/security-event', requireRole('student'), examRateLimiter, (req, res) => {
    const student = req.authUser!;
    const attempt = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(req.params.attemptId) as any;
    if (!attempt || attempt.student_id !== student.id) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }
    if (attempt.status !== 'in_progress') {
      res.json({ action: 'already_submitted', violationCount: Number(attempt.violation_count) });
      return;
    }

    const schema = z.object({
      eventType: z.enum([
        'tab_switch',
        'window_blur',
        'fullscreen_exit',
        'copy_attempt',
        'paste_attempt',
        'context_menu',
        'face_missing',
      ]),
      details: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid security event.' });
      return;
    }

    const exam = db.prepare('SELECT * FROM examinations WHERE id = ?').get(attempt.exam_id) as any;
    const now = new Date().toISOString();

    // Immutable security event log
    db.prepare(
      `INSERT INTO security_events (id, attempt_id, exam_id, student_id, event_type, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `sec_${crypto.randomUUID().slice(0, 12)}`,
      attempt.id,
      attempt.exam_id,
      student.id,
      parsed.data.eventType,
      parsed.data.details || '',
      now
    );

    const newViolationCount = Number(attempt.violation_count) + 1;
    db.prepare('UPDATE exam_attempts SET violation_count = ? WHERE id = ?').run(newViolationCount, attempt.id);

    const action = calculateViolationAction(
      newViolationCount,
      Number(exam.max_violations),
      Boolean(exam.auto_submit_on_violation)
    );

    if (action === 'auto_submit') {
      db.prepare(
        `INSERT INTO security_events (id, attempt_id, exam_id, student_id, event_type, details, created_at)
         VALUES (?, ?, ?, ?, 'auto_submit_triggered', ?, ?)`
      ).run(
        `sec_${crypto.randomUUID().slice(0, 12)}`,
        attempt.id,
        attempt.exam_id,
        student.id,
        `Exceeded max violation limit (${exam.max_violations})`,
        now
      );
      const finalized = finalizeAttemptSubmission(attempt.id, 'auto_submitted');
      res.json({ action: 'auto_submit', violationCount: newViolationCount, maxViolations: Number(exam.max_violations), finalized });
      return;
    }

    res.json({ action, violationCount: newViolationCount, maxViolations: Number(exam.max_violations) });
  });

  app.post('/api/student/attempts/:attemptId/submit', requireRole('student'), examRateLimiter, (req, res) => {
    const student = req.authUser!;
    const attempt = db.prepare('SELECT * FROM exam_attempts WHERE id = ?').get(req.params.attemptId) as any;
    if (!attempt || attempt.student_id !== student.id) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }

    // Optionally accept final responses snapshot on submit if attempt is still open
    if (attempt.status === 'in_progress' && req.body?.responses && typeof req.body.responses === 'object') {
      db.prepare('UPDATE exam_attempts SET responses_json = ? WHERE id = ?').run(
        JSON.stringify(req.body.responses),
        attempt.id
      );
    }

    const status = req.body?.timedOut ? 'auto_submitted' : 'submitted';
    const finalized = finalizeAttemptSubmission(attempt.id, status);
    res.json({ ok: true, attemptId: attempt.id, ...finalized });
  });

  app.get('/api/student/results/:attemptId', requireRole('student'), (req, res) => {
    const student = req.authUser!;
    const row = db
      .prepare(
        `SELECT r.*, e.title as exam_title, e.results_published, e.result_publish_mode,
                a.responses_json, a.question_order_json, a.violation_count, a.review_status
         FROM results r
         JOIN examinations e ON e.id = r.exam_id
         JOIN exam_attempts a ON a.id = r.attempt_id
         WHERE r.attempt_id = ? AND r.student_id = ?`
      )
      .get(req.params.attemptId, student.id) as any;

    if (!row) {
      res.status(404).json({ error: 'Result record not found.' });
      return;
    }

    if (!row.results_published) {
      res.json({
        published: false,
        examTitle: row.exam_title,
        submittedAt: row.submitted_at,
        message: 'Results for this examination are pending faculty review and publication.',
      });
      return;
    }

    const allExamResults = db
      .prepare('SELECT student_id, percentage FROM results WHERE exam_id = ? ORDER BY percentage DESC')
      .all(row.exam_id) as Array<{ student_id: string; percentage: number }>;

    const avgRow = db
      .prepare('SELECT AVG(percentage) as avg_pct FROM results WHERE exam_id = ?')
      .get(row.exam_id) as { avg_pct: number };

    const rank = allExamResults.findIndex((x) => x.percentage <= Number(row.percentage)) + 1 || 1;
    const belowCount = allExamResults.filter((x) => x.percentage < Number(row.percentage)).length;
    const percentile =
      allExamResults.length > 1
        ? Number(((belowCount / (allExamResults.length - 1)) * 100).toFixed(1))
        : 100;

    const questions = getExamQuestions(row.exam_id);
    const responses = JSON.parse(row.responses_json || '{}');
    const perQuestionStatus = JSON.parse(row.per_question_status_json || '{}');

    const questionReview = questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      formula: q.formula,
      type: q.type,
      subjectName: q.subjectName,
      chapterName: q.chapterName,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      studentAnswer: responses[q.id]?.answer ?? null,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      status: perQuestionStatus[q.id]?.status ?? 'unattempted',
      awardedMarks: perQuestionStatus[q.id]?.awardedMarks ?? 0,
    }));

    const cert = db
      .prepare('SELECT id, verification_code as verificationCode FROM certificates WHERE attempt_id = ?')
      .get(row.attempt_id) as any;

    res.json({
      published: true,
      attemptId: row.attempt_id,
      examId: row.exam_id,
      examTitle: row.exam_title,
      totalMarks: Number(row.total_marks),
      obtainedMarks: Number(row.obtained_marks),
      percentage: Number(row.percentage),
      correctCount: Number(row.correct_count),
      incorrectCount: Number(row.incorrect_count),
      unattemptedCount: Number(row.unattempted_count),
      accuracy: Number(row.accuracy),
      timeSpentSeconds: Number(row.time_spent_seconds),
      passed: Boolean(row.passed),
      rank,
      percentile,
      classAveragePercentage: Number((avgRow?.avg_pct ?? row.percentage).toFixed(1)),
      violationCount: Number(row.violation_count),
      reviewStatus: row.review_status,
      subjectBreakdown: JSON.parse(row.subject_breakdown_json || '[]'),
      chapterBreakdown: JSON.parse(row.chapter_breakdown_json || '[]'),
      questionReview,
      certificateId: cert?.id ?? null,
      submittedAt: row.submitted_at,
    });
  });

  // =========================================================================
  // STUDENT GEMINI AI ENDPOINTS
  // =========================================================================
  app.get('/api/student/ai/tutor/history', requireRole('student'), (req, res) => {
    const student = req.authUser!;
    const rows = db
      .prepare(
        `SELECT id, role, content, subject_name as subjectName, suggested_question_json, created_at as createdAt
         FROM ai_tutor_messages
         WHERE student_id = ?
         ORDER BY created_at ASC
         LIMIT 50`
      )
      .all(student.id) as any[];

    const messages = rows.map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      subjectName: r.subjectName ?? null,
      suggestedQuestion: r.suggested_question_json ? JSON.parse(r.suggested_question_json) : null,
      createdAt: r.createdAt,
    }));

    res.json({
      messages,
      aiFeatures: getAiFeatureFlags(),
      quotaUsedToday: getUserDailyAiUsageCount(student.id),
    });
  });

  app.delete('/api/student/ai/tutor/history', requireRole('student'), (req, res) => {
    db.prepare('DELETE FROM ai_tutor_messages WHERE student_id = ?').run(req.authUser!.id);
    res.json({ ok: true });
  });

  app.post('/api/student/ai/tutor', requireRole('student'), aiRateLimiter, async (req, res) => {
    const student = req.authUser!;
    const schema = z.object({
      message: z.string().trim().min(2).max(1500),
      subjectName: z.string().trim().max(80).optional(),
      includePracticeQuestion: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter a valid science question.' });
      return;
    }

    const recentRows = db
      .prepare(
        `SELECT role, content FROM ai_tutor_messages
         WHERE student_id = ?
         ORDER BY created_at DESC
         LIMIT 8`
      )
      .all(student.id) as Array<{ role: string; content: string }>;

    const historyTranscript = recentRows
      .reverse()
      .map((m) => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.content.slice(0, 500)}`)
      .join('\n');

    const gradeLabel = student.className || 'Class 10';
    const subjectContext = parsed.data.subjectName ? `Subject Focus: ${parsed.data.subjectName}` : 'General Science Olympiad';
    const wantPractice = Boolean(parsed.data.includePracticeQuestion);

    const systemInstruction = [
      `You are an encouraging, scientifically rigorous Science Olympiad Tutor helping a ${gradeLabel} student.`,
      `Explain science concepts in clear, age-appropriate language suitable for ${gradeLabel}, give concrete scientific examples, and use KaTeX LaTeX ($...$ or $$...$$) for mathematical or chemical formulas when helpful.`,
      `Never fabricate exam answers for any active live exam. Keep explanations accurate and educational.`,
      `Respond ONLY with valid JSON matching the provided schema.`,
    ].join(' ');

    const promptInput = [
      `Student Grade: ${gradeLabel}`,
      subjectContext,
      historyTranscript ? `Recent conversation:\n${historyTranscript}` : '',
      `Student's new message: ${parsed.data.message}`,
      wantPractice
        ? `Also include 1 short multiple-choice practice question (4 distinct options, exact correctAnswer matching one option, and clear explanation) by setting hasPracticeQuestion=true and populating practiceQuestion.`
        : `Include a practiceQuestion ONLY if the student explicitly asked for a practice question or quiz; otherwise set hasPracticeQuestion=false and leave practiceQuestion fields empty.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const responseSchema = {
      type: 'object',
      properties: {
        reply: { type: 'string', description: 'Helpful, clear tutoring explanation with examples.' },
        hasPracticeQuestion: { type: 'boolean' },
        practiceQuestion: {
          type: 'object',
          properties: {
            prompt: { type: 'string' },
            formula: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            correctAnswer: { type: 'string' },
            explanation: { type: 'string' },
            difficulty: { type: 'string' },
          },
          required: ['prompt', 'options', 'correctAnswer', 'explanation', 'difficulty'],
        },
      },
      required: ['reply', 'hasPracticeQuestion', 'practiceQuestion'],
    };

    try {
      const aiResult = await executeAiFeature({
        user: student,
        feature: 'tutor',
        systemInstruction,
        input: promptInput,
        responseSchema,
      });

      const jsonBody = parseJsonLenient<{
        reply?: string;
        hasPracticeQuestion?: boolean;
        practiceQuestion?: unknown;
      }>(aiResult.outputText);

      const replyText = String(jsonBody?.reply ?? '').trim();
      if (!replyText) {
        res.status(502).json({ error: 'AI Tutor returned an empty explanation. Please try again.' });
        return;
      }

      let suggestedQuestion: GeneratedMcqDraft | null = null;
      if (jsonBody?.hasPracticeQuestion && jsonBody.practiceQuestion) {
        const validated = validateGeneratedMcqs([jsonBody.practiceQuestion], { expectedCount: 1 });
        if (validated.valid.length > 0) {
          suggestedQuestion = validated.valid[0];
        }
      }

      const nowUser = new Date().toISOString();
      const nowAssistant = new Date(Date.now() + 1).toISOString();
      const userMsgId = `tm_${crypto.randomUUID().slice(0, 12)}`;
      const astMsgId = `tm_${crypto.randomUUID().slice(0, 12)}`;

      db.prepare(
        `INSERT INTO ai_tutor_messages (id, student_id, subject_name, role, content, suggested_question_json, created_at)
         VALUES (?, ?, ?, 'user', ?, NULL, ?)`
      ).run(userMsgId, student.id, parsed.data.subjectName || null, parsed.data.message, nowUser);

      db.prepare(
        `INSERT INTO ai_tutor_messages (id, student_id, subject_name, role, content, suggested_question_json, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?)`
      ).run(
        astMsgId,
        student.id,
        parsed.data.subjectName || null,
        replyText,
        suggestedQuestion ? JSON.stringify(suggestedQuestion) : null,
        nowAssistant
      );

      res.json({
        userMessage: {
          id: userMsgId,
          role: 'user',
          content: parsed.data.message,
          subjectName: parsed.data.subjectName || null,
          suggestedQuestion: null,
          createdAt: nowUser,
        },
        assistantMessage: {
          id: astMsgId,
          role: 'assistant',
          content: replyText,
          subjectName: parsed.data.subjectName || null,
          suggestedQuestion,
          createdAt: nowAssistant,
        },
        quotaUsedToday: getUserDailyAiUsageCount(student.id),
      });
    } catch (err: any) {
      if (err instanceof AiHttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: err?.message || 'AI Tutor failed to generate a response.' });
    }
  });

  app.post('/api/student/ai/explain-question', requireRole('student'), aiRateLimiter, async (req, res) => {
    const student = req.authUser!;
    const schema = z.object({
      attemptId: z.string().min(1),
      questionId: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'attemptId and questionId are required.' });
      return;
    }

    const attemptRow = db
      .prepare(
        `SELECT a.*, e.title as exam_title, e.results_published
         FROM exam_attempts a
         JOIN examinations e ON e.id = a.exam_id
         WHERE a.id = ? AND a.student_id = ?`
      )
      .get(parsed.data.attemptId, student.id) as any;

    if (!attemptRow) {
      res.status(404).json({ error: 'Examination attempt not found.' });
      return;
    }

    // Strict exam integrity guard: never reveal answers or explanations during active exams or before publication!
    if (attemptRow.status === 'in_progress') {
      res.status(403).json({
        error: 'AI explanations are strictly disabled while an examination attempt is in progress.',
      });
      return;
    }
    if (!Boolean(attemptRow.results_published)) {
      res.status(403).json({
        error: 'AI explanations become available only after official results are published by faculty.',
      });
      return;
    }

    const qRow = db
      .prepare(
        `SELECT q.*, s.name as subject_name, ch.name as chapter_name, c.name as class_name
         FROM exam_questions eq
         JOIN questions q ON q.id = eq.question_id
         LEFT JOIN subjects s ON s.id = q.subject_id
         LEFT JOIN chapters ch ON ch.id = q.chapter_id
         LEFT JOIN classes c ON c.id = q.class_id
         WHERE eq.exam_id = ? AND q.id = ?`
      )
      .get(attemptRow.exam_id, parsed.data.questionId) as any;

    if (!qRow) {
      res.status(404).json({ error: 'Question not found in this examination.' });
      return;
    }

    const responses: StudentResponseMap = JSON.parse(attemptRow.responses_json || '{}');
    const studentAnswer = responses[qRow.id]?.answer ?? null;
    const correctAnswer = JSON.parse(qRow.correct_answer_json);
    const options = JSON.parse(qRow.options_json || '[]');

    const systemInstruction = [
      `You are a Science Olympiad coach explaining a published post-exam question to a ${qRow.class_name || student.className || 'Class 10'} student.`,
      `Provide clear, accurate, step-by-step reasoning explaining why the verified correct answer is right and where the student's chosen answer (if incorrect or unattempted) went wrong.`,
      `Never alter official scores. Use LaTeX ($...$) for equations where helpful. Output valid JSON matching the schema.`,
    ].join(' ');

    const promptInput = JSON.stringify({
      examTitle: attemptRow.exam_title,
      subject: qRow.subject_name,
      chapter: qRow.chapter_name,
      questionPrompt: qRow.prompt,
      formula: qRow.formula || '',
      options,
      verifiedCorrectAnswer: correctAnswer,
      studentAnswer: studentAnswer ?? 'Unattempted',
      officialSolutionHint: qRow.explanation || '',
    });

    const responseSchema = {
      type: 'object',
      properties: {
        coreConcept: { type: 'string' },
        whyMissed: { type: 'string' },
        stepByStepSolution: { type: 'string' },
        examTip: { type: 'string' },
      },
      required: ['coreConcept', 'whyMissed', 'stepByStepSolution', 'examTip'],
    };

    try {
      const aiResult = await executeAiFeature({
        user: student,
        feature: 'explanation',
        systemInstruction,
        input: promptInput,
        responseSchema,
      });

      const body = parseJsonLenient<{
        coreConcept?: string;
        whyMissed?: string;
        stepByStepSolution?: string;
        examTip?: string;
      }>(aiResult.outputText);

      res.json({
        questionId: qRow.id,
        coreConcept: String(body?.coreConcept || 'Concept Breakdown'),
        whyMissed: String(body?.whyMissed || ''),
        stepByStepSolution: String(body?.stepByStepSolution || qRow.explanation || ''),
        examTip: String(body?.examTip || ''),
        quotaUsedToday: getUserDailyAiUsageCount(student.id),
      });
    } catch (err: any) {
      if (err instanceof AiHttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: err?.message || 'Failed to generate AI explanation.' });
    }
  });

  app.post('/api/student/ai/performance-analyze', requireRole('student'), aiRateLimiter, async (req, res) => {
    const student = req.authUser!;
    const rows = db
      .prepare(
        `SELECT r.*, e.title as exam_title, s.name as subject_name
         FROM results r
         JOIN examinations e ON e.id = r.exam_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE r.student_id = ? AND e.results_published = 1
         ORDER BY r.submitted_at DESC`
      )
      .all(student.id) as any[];

    if (rows.length === 0) {
      res.status(400).json({
        error: 'Complete at least one examination with published results before running AI Performance Analysis.',
      });
      return;
    }

    const avgPercentage = Number(
      (rows.reduce((sum, r) => sum + Number(r.percentage), 0) / rows.length).toFixed(1)
    );
    const highestPercentage = Math.max(...rows.map((r) => Number(r.percentage)));
    const avgAccuracy = Number(
      (rows.reduce((sum, r) => sum + Number(r.accuracy), 0) / rows.length).toFixed(1)
    );

    const subjectAgg = new Map<string, { name: string; obtained: number; total: number; correct: number; attempted: number }>();
    const chapterAgg = new Map<string, { name: string; obtained: number; total: number; correct: number; attempted: number }>();

    for (const r of rows) {
      for (const s of JSON.parse(r.subject_breakdown_json || '[]') as any[]) {
        const cur = subjectAgg.get(s.name) ?? { name: s.name, obtained: 0, total: 0, correct: 0, attempted: 0 };
        cur.obtained += Number(s.obtainedMarks);
        cur.total += Number(s.totalMarks);
        cur.correct += Number(s.correct);
        cur.attempted += Number(s.correct) + Number(s.incorrect);
        subjectAgg.set(s.name, cur);
      }
      for (const ch of JSON.parse(r.chapter_breakdown_json || '[]') as any[]) {
        const cur = chapterAgg.get(ch.name) ?? { name: ch.name, obtained: 0, total: 0, correct: 0, attempted: 0 };
        cur.obtained += Number(ch.obtainedMarks);
        cur.total += Number(ch.totalMarks);
        cur.correct += Number(ch.correct);
        cur.attempted += Number(ch.correct) + Number(ch.incorrect);
        chapterAgg.set(ch.name, cur);
      }
    }

    const subjectPerformance = Array.from(subjectAgg.values()).map((s) => ({
      name: s.name,
      scorePercentage: s.total > 0 ? Number(((Math.max(0, s.obtained) / s.total) * 100).toFixed(1)) : 0,
      accuracy: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0,
    }));

    const chapterPerformance = Array.from(chapterAgg.values()).map((c) => ({
      name: c.name,
      scorePercentage: c.total > 0 ? Number(((Math.max(0, c.obtained) / c.total) * 100).toFixed(1)) : 0,
      accuracy: c.attempted > 0 ? Number(((c.correct / c.attempted) * 100).toFixed(1)) : 0,
    }));

    const verifiedSnapshot = {
      studentName: student.name,
      grade: student.className || 'Class 10',
      examsCount: rows.length,
      avgPercentage,
      highestPercentage,
      avgAccuracy,
      recentExams: rows.slice(0, 6).map((r) => ({
        examTitle: r.exam_title,
        percentage: Number(r.percentage),
        accuracy: Number(r.accuracy),
        correctCount: Number(r.correct_count),
        incorrectCount: Number(r.incorrect_count),
        unattemptedCount: Number(r.unattempted_count),
      })),
      subjectPerformance,
      chapterPerformance,
    };

    const systemInstruction = [
      `You are an academic performance analyst for Science Olympians.`,
      `Analyze ONLY the real verified database metrics provided in the input JSON. Never invent, round arbitrarily, or fabricate exam scores.`,
      `Identify genuine strengths, weak subjects, weak chapters (prioritizing lowest accuracy/scorePercentage), and produce a practical 3-phase study plan.`,
      `Respond strictly with valid JSON matching the schema.`,
    ].join(' ');

    const responseSchema = {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        strengths: { type: 'array', items: { type: 'string' } },
        weakSubjects: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              subject: { type: 'string' },
              currentScore: { type: 'number' },
              accuracy: { type: 'number' },
              diagnosis: { type: 'string' },
            },
            required: ['subject', 'currentScore', 'accuracy', 'diagnosis'],
          },
        },
        weakChapters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              chapter: { type: 'string' },
              currentScore: { type: 'number' },
              accuracy: { type: 'number' },
              recommendation: { type: 'string' },
            },
            required: ['chapter', 'currentScore', 'accuracy', 'recommendation'],
          },
        },
        studyPlan: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              phase: { type: 'string' },
              focus: { type: 'string' },
              actionItems: { type: 'array', items: { type: 'string' } },
            },
            required: ['phase', 'focus', 'actionItems'],
          },
        },
      },
      required: ['summary', 'strengths', 'weakSubjects', 'weakChapters', 'studyPlan'],
    };

    try {
      const aiResult = await executeAiFeature({
        user: student,
        feature: 'analyzer',
        systemInstruction,
        input: JSON.stringify(verifiedSnapshot),
        responseSchema,
      });

      const parsedBody = parseJsonLenient<Partial<AiPerformanceReport>>(aiResult.outputText);

      // Anchor numeric fields strictly to verified DB numbers if a subject/chapter matches
      const subjLookup = new Map(subjectPerformance.map((s) => [s.name.toLowerCase(), s]));
      const chapLookup = new Map(chapterPerformance.map((c) => [c.name.toLowerCase(), c]));

      const weakSubjects = (Array.isArray(parsedBody?.weakSubjects) ? parsedBody.weakSubjects : []).map((ws) => {
        const real = subjLookup.get(String(ws.subject || '').toLowerCase());
        return {
          subject: real?.name ?? String(ws.subject || 'Science'),
          currentScore: real ? real.scorePercentage : Number(ws.currentScore || 0),
          accuracy: real ? real.accuracy : Number(ws.accuracy || 0),
          diagnosis: String(ws.diagnosis || ''),
        };
      });

      const weakChapters = (Array.isArray(parsedBody?.weakChapters) ? parsedBody.weakChapters : []).map((wc) => {
        const real = chapLookup.get(String(wc.chapter || '').toLowerCase());
        return {
          chapter: real?.name ?? String(wc.chapter || 'General'),
          currentScore: real ? real.scorePercentage : Number(wc.currentScore || 0),
          accuracy: real ? real.accuracy : Number(wc.accuracy || 0),
          recommendation: String(wc.recommendation || ''),
        };
      });

      const report: AiPerformanceReport = {
        generatedAt: new Date().toISOString(),
        statsSnapshot: {
          examsCount: rows.length,
          avgPercentage,
          highestPercentage,
          avgAccuracy,
          subjectPerformance,
          chapterPerformance,
        },
        summary: String(parsedBody?.summary || ''),
        strengths: Array.isArray(parsedBody?.strengths) ? parsedBody.strengths.map(String) : [],
        weakSubjects,
        weakChapters,
        studyPlan: Array.isArray(parsedBody?.studyPlan)
          ? parsedBody.studyPlan.map((p) => ({
              phase: String(p.phase || 'Study Block'),
              focus: String(p.focus || ''),
              actionItems: Array.isArray(p.actionItems) ? p.actionItems.map(String) : [],
            }))
          : [],
      };

      res.json({
        report,
        quotaUsedToday: getUserDailyAiUsageCount(student.id),
      });
    } catch (err: any) {
      if (err instanceof AiHttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: err?.message || 'Failed to analyze performance.' });
    }
  });

  app.post('/api/student/ai/practice-generate', requireRole('student'), aiRateLimiter, async (req, res) => {
    const student = req.authUser!;
    const schema = z.object({
      subjectId: z.string().optional(),
      topic: z.string().trim().max(160).optional(),
      difficulty: z.enum(['easy', 'medium', 'hard', 'olympiad']).optional(),
      count: z.number().int().min(3).max(8).default(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid practice configuration.' });
      return;
    }

    const gradeLabel = student.className || 'Class 10';
    let subjectName = 'General Science';
    if (parsed.data.subjectId) {
      const sRow = db.prepare('SELECT name FROM subjects WHERE id = ?').get(parsed.data.subjectId) as any;
      if (sRow?.name) subjectName = sRow.name;
    }

    // Derive real weak chapters from published results
    const publishedRows = db
      .prepare(
        `SELECT r.chapter_breakdown_json
         FROM results r
         JOIN examinations e ON e.id = r.exam_id
         WHERE r.student_id = ? AND e.results_published = 1`
      )
      .all(student.id) as Array<{ chapter_breakdown_json: string }>;

    const chStats = new Map<string, { name: string; correct: number; attempted: number }>();
    for (const r of publishedRows) {
      for (const ch of JSON.parse(r.chapter_breakdown_json || '[]') as any[]) {
        const cur = chStats.get(ch.name) ?? { name: ch.name, correct: 0, attempted: 0 };
        cur.correct += Number(ch.correct);
        cur.attempted += Number(ch.correct) + Number(ch.incorrect);
        chStats.set(ch.name, cur);
      }
    }

    const weakFocus = Array.from(chStats.values())
      .map((c) => ({
        name: c.name,
        acc: c.attempted > 0 ? (c.correct / c.attempted) * 100 : 100,
      }))
      .sort((a, b) => a.acc - b.acc)
      .slice(0, 3)
      .map((c) => `${c.name} (${Math.round(c.acc)}% accuracy)`);

    const targetDiff = parsed.data.difficulty || 'medium';
    const focusAreas = [
      ...(parsed.data.topic ? [parsed.data.topic] : []),
      ...(weakFocus.length > 0 ? weakFocus : [`${gradeLabel} ${subjectName} Olympiad Core`]),
    ];

    const systemInstruction = [
      `You are creating a personalized Science Olympiad practice quiz for a ${gradeLabel} student.`,
      `Generate exactly ${parsed.data.count} high-quality single-correct MCQs with 4 distinct options, exact correctAnswer matching one of the 4 options, and a concise explanation.`,
      `Leave "formula" as an empty string "" unless a neutral mathematical/scientific formula equation is genuinely part of the prompt—NEVER put the answer or any hint/spoiler in "formula".`,
      `Do NOT duplicate trivial trivia; calibrate to ${targetDiff} difficulty for ${gradeLabel}.`,
      `Respond strictly with JSON matching the schema.`,
    ].join(' ');

    const inputPrompt = JSON.stringify({
      classLevel: gradeLabel,
      subject: subjectName,
      customTopic: parsed.data.topic || null,
      studentWeakAreasFromResults: weakFocus,
      difficulty: targetDiff,
      questionCount: parsed.data.count,
    });

    const responseSchema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              prompt: { type: 'string' },
              formula: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              correctAnswer: { type: 'string' },
              explanation: { type: 'string' },
              marks: { type: 'number' },
              negativeMarks: { type: 'number' },
              difficulty: { type: 'string' },
            },
            required: ['prompt', 'options', 'correctAnswer', 'explanation', 'marks', 'difficulty'],
          },
        },
      },
      required: ['title', 'questions'],
    };

    try {
      const aiResult = await executeAiFeature({
        user: student,
        feature: 'practice',
        systemInstruction,
        input: inputPrompt,
        responseSchema,
      });

      const rawJson = parseJsonLenient<{ title?: string; questions?: unknown }>(aiResult.outputText);
      const { valid, reasons } = validateGeneratedMcqs(rawJson?.questions, {
        fallbackDifficulty: targetDiff,
        expectedCount: parsed.data.count,
      });

      if (valid.length === 0) {
        res.status(502).json({
          error: `AI practice generator produced invalid questions: ${reasons[0] || 'Please retry.'}`,
        });
        return;
      }

      res.json({
        session: {
          sessionId: `aip_${crypto.randomUUID().slice(0, 10)}`,
          title: String(rawJson?.title || `${gradeLabel} ${subjectName} Personalized Practice`),
          className: gradeLabel,
          focusAreas,
          questions: valid,
          createdAt: new Date().toISOString(),
        },
        quotaUsedToday: getUserDailyAiUsageCount(student.id),
      });
    } catch (err: any) {
      if (err instanceof AiHttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: err?.message || 'Failed to generate AI practice set.' });
    }
  });

  app.get('/api/student/certificates/:certId/pdf', requireRole('student'), async (req, res) => {
    const student = req.authUser!;
    const cert = db
      .prepare(
        `SELECT cert.*, u.name as student_name, e.title as exam_title
         FROM certificates cert
         JOIN users u ON u.id = cert.student_id
         JOIN examinations e ON e.id = cert.exam_id
         WHERE cert.id = ? AND cert.student_id = ?`
      )
      .get(req.params.certId, student.id) as any;
    if (!cert) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    const buf = await generateCertificatePdfBuffer({
      studentName: cert.student_name,
      examTitle: cert.exam_title,
      scorePercentage: Number(cert.score_percentage),
      rank: Number(cert.rank),
      verificationCode: cert.verification_code,
      issuedAt: cert.issued_at,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Certificate_${cert.verification_code}.pdf"`);
    res.send(buf);
  });

  app.get('/api/student/materials/:id/download', requireRole('student'), async (req, res) => {
    const mat = db
      .prepare(
        `SELECT m.*, c.name as class_name, s.name as subject_name
         FROM study_materials m
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN subjects s ON s.id = m.subject_id
         WHERE m.id = ?`
      )
      .get(req.params.id) as any;
    if (!mat) {
      res.status(404).json({ error: 'Study material not found.' });
      return;
    }
    const pdfBuffer = await generateStudyMaterialPdfBuffer({
      title: mat.title,
      subjectName: mat.subject_name || 'Science',
      className: mat.class_name || 'All Classes',
      description: mat.description,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${mat.id}_study_notes.pdf"`);
    res.send(pdfBuffer);
  });

  // =========================================================================
  // TEACHER ENDPOINTS
  // =========================================================================
  app.get('/api/teacher/dashboard', requireRole('teacher', 'admin'), (req, res) => {
    const classes = db.prepare('SELECT id, name, grade_level as gradeLevel FROM classes ORDER BY grade_level').all();
    const subjects = db.prepare('SELECT id, name, code, description FROM subjects ORDER BY name').all();
    const chapters = db
      .prepare(
        `SELECT ch.id, ch.subject_id as subjectId, ch.class_id as classId, ch.name,
                s.name as subjectName, c.name as className
         FROM chapters ch
         JOIN subjects s ON s.id = ch.subject_id
         JOIN classes c ON c.id = ch.class_id`
      )
      .all();

    const questions = db
      .prepare(
        `SELECT q.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name
         FROM questions q
         LEFT JOIN classes c ON c.id = q.class_id
         LEFT JOIN subjects s ON s.id = q.subject_id
         LEFT JOIN chapters ch ON ch.id = q.chapter_id
         ORDER BY q.created_at DESC`
      )
      .all()
      .map(mapQuestionRow);

    const exams = db
      .prepare(
        `SELECT e.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name,
                (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) as question_count,
                (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id) as attempt_count,
                (SELECT COUNT(*) FROM exam_attempts a WHERE a.exam_id = e.id AND a.violation_count > 0) as flagged_count
         FROM examinations e
         LEFT JOIN classes c ON c.id = e.class_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         LEFT JOIN chapters ch ON ch.id = e.chapter_id
         ORDER BY e.created_at DESC`
      )
      .all()
      .map((row: any) => ({
        ...mapExamRow(row),
        attemptCount: Number(row.attempt_count ?? 0),
        flaggedCount: Number(row.flagged_count ?? 0),
      }));

    const flaggedAttempts = db
      .prepare(
        `SELECT a.id as attemptId, a.exam_id as examId, e.title as examTitle, a.student_id as studentId,
                u.name as studentName, u.email as studentEmail, a.violation_count as violationCount,
                a.review_status as reviewStatus, a.status, a.submitted_at as submittedAt
         FROM exam_attempts a
         JOIN examinations e ON e.id = a.exam_id
         JOIN users u ON u.id = a.student_id
         WHERE a.violation_count > 0
         ORDER BY a.violation_count DESC, a.started_at DESC
         LIMIT 30`
      )
      .all();

    res.json({
      profile: req.authUser,
      classes,
      subjects,
      chapters,
      questions,
      exams,
      flaggedAttempts,
      aiFeatures: getAiFeatureFlags(),
      aiQuotaUsedToday: getUserDailyAiUsageCount(req.authUser!.id),
    });
  });

  app.post('/api/teacher/upload-image', requireRole('teacher', 'admin'), uploadImage.single('image'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No image file provided.' });
      return;
    }
    res.status(201).json({ imageUrl: `/uploads/${req.file.filename}` });
  });

  app.post('/api/teacher/questions', requireRole('teacher', 'admin'), (req, res) => {
    const schema = z.object({
      classId: z.string().min(1),
      subjectId: z.string().min(1),
      chapterId: z.string().min(1),
      type: z.enum([
        'single_mcq',
        'multiple_mcq',
        'true_false',
        'fill_blank',
        'match_following',
        'numerical',
        'image_mcq',
      ]),
      difficulty: z.enum(['easy', 'medium', 'hard', 'olympiad']),
      prompt: z.string().trim().min(5).max(2000),
      formula: z.string().max(1000).nullable().optional(),
      imageUrl: z.string().max(500).nullable().optional(),
      options: z.array(z.string()).default([]),
      matchPairs: z.array(z.object({ left: z.string(), right: z.string() })).default([]),
      correctAnswer: z.unknown(),
      explanation: z.string().trim().max(2000).default(''),
      marks: z.number().positive().max(100).default(4),
      negativeMarks: z.number().min(0).max(50).default(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question fields.' });
      return;
    }

    const d = parsed.data;
    const id = `q_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO questions (
        id, class_id, subject_id, chapter_id, type, difficulty, prompt, formula, image_url,
        options_json, match_pairs_json, correct_answer_json, explanation, marks, negative_marks, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      d.classId,
      d.subjectId,
      d.chapterId,
      d.type,
      d.difficulty,
      d.prompt,
      d.formula || null,
      d.imageUrl || null,
      JSON.stringify(d.options),
      JSON.stringify(d.matchPairs),
      JSON.stringify(d.correctAnswer),
      d.explanation,
      d.marks,
      d.negativeMarks,
      req.authUser!.id,
      now
    );

    const created = db
      .prepare(
        `SELECT q.*, c.name as class_name, s.name as subject_name, ch.name as chapter_name
         FROM questions q
         LEFT JOIN classes c ON c.id = q.class_id
         LEFT JOIN subjects s ON s.id = q.subject_id
         LEFT JOIN chapters ch ON ch.id = q.chapter_id
         WHERE q.id = ?`
      )
      .get(id);

    res.status(201).json({ question: mapQuestionRow(created) });
  });

  app.delete('/api/teacher/questions/:id', requireRole('teacher', 'admin'), (req, res) => {
    db.prepare('DELETE FROM questions WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // =========================================================================
  // TEACHER / ADMIN GEMINI AI QUESTION GENERATOR & APPROVAL BATCH SAVE
  // =========================================================================
  app.post(
    '/api/teacher/ai/generate-questions',
    requireRole('teacher', 'admin'),
    aiRateLimiter,
    async (req, res) => {
      const schema = z.object({
        classId: z.string().min(1),
        subjectId: z.string().min(1),
        chapterId: z.string().min(1),
        topic: z.string().trim().min(2).max(200),
        difficulty: z.enum(['easy', 'medium', 'hard', 'olympiad']),
        count: z.number().int().min(1).max(10).default(5),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid generator parameters.' });
        return;
      }

      const d = parsed.data;
      const cls = db.prepare('SELECT id, name FROM classes WHERE id = ?').get(d.classId) as any;
      const subj = db.prepare('SELECT id, name FROM subjects WHERE id = ?').get(d.subjectId) as any;
      const chap = db.prepare('SELECT id, name FROM chapters WHERE id = ?').get(d.chapterId) as any;

      if (!cls || !subj || !chap) {
        res.status(400).json({ error: 'Selected class, subject, or chapter does not exist.' });
        return;
      }

      const systemInstruction = [
        `You are a senior Science Olympiad question-paper author.`,
        `Generate exactly ${d.count} original, scientifically accurate single-correct MCQs tailored to ${cls.name}, Subject: ${subj.name}, Chapter: ${chap.name}, Topic: ${d.topic}, Difficulty: ${d.difficulty}.`,
        `Every question MUST have: prompt, optional neutral LaTeX formula (empty string "" unless a reference equation is needed—never include answer spoilers in formula), exactly 4 distinct options, correctAnswer matching one of those 4 options verbatim, clear step-by-step explanation, marks (e.g. 4), negativeMarks (e.g. 1), and difficulty ("${d.difficulty}").`,
        `Output strictly valid JSON matching the schema.`,
      ].join(' ');

      const responseSchema = {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                prompt: { type: 'string' },
                formula: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                correctAnswer: { type: 'string' },
                explanation: { type: 'string' },
                marks: { type: 'number' },
                negativeMarks: { type: 'number' },
                difficulty: { type: 'string' },
              },
              required: [
                'prompt',
                'options',
                'correctAnswer',
                'explanation',
                'marks',
                'negativeMarks',
                'difficulty',
              ],
            },
          },
        },
        required: ['questions'],
      };

      try {
        const aiResult = await executeAiFeature({
          user: req.authUser!,
          feature: 'question_gen',
          systemInstruction,
          input: JSON.stringify({
            className: cls.name,
            subjectName: subj.name,
            chapterName: chap.name,
            topic: d.topic,
            difficulty: d.difficulty,
            count: d.count,
          }),
          responseSchema,
        });

        const parsedBody = parseJsonLenient<{ questions?: unknown }>(aiResult.outputText);
        const { valid, rejectedCount, reasons } = validateGeneratedMcqs(parsedBody?.questions, {
          fallbackDifficulty: d.difficulty,
          expectedCount: d.count,
        });

        if (valid.length === 0) {
          res.status(502).json({
            error: `Generated questions failed validation: ${reasons[0] || 'Please retry.'}`,
          });
          return;
        }

        // Note: Drafts are NOT persisted yet — teacher must review and approve via /api/teacher/questions/batch
        res.json({
          draftQuestions: valid,
          rejectedCount,
          metadata: {
            classId: cls.id,
            className: cls.name,
            subjectId: subj.id,
            subjectName: subj.name,
            chapterId: chap.id,
            chapterName: chap.name,
            topic: d.topic,
            difficulty: d.difficulty,
          },
          quotaUsedToday: getUserDailyAiUsageCount(req.authUser!.id),
        });
      } catch (err: any) {
        if (err instanceof AiHttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        res.status(502).json({ error: err?.message || 'Failed to generate AI questions.' });
      }
    }
  );

  app.post('/api/teacher/questions/batch', requireRole('teacher', 'admin'), (req, res) => {
    const itemSchema = z
      .object({
        prompt: z.string().trim().min(10).max(2000),
        formula: z.string().max(1000).nullable().optional(),
        options: z.array(z.string().trim().min(1)).length(4),
        correctAnswer: z.string().trim().min(1),
        explanation: z.string().trim().min(5).max(2000),
        marks: z.number().positive().max(100).default(4),
        negativeMarks: z.number().min(0).max(50).default(1),
        difficulty: z.enum(['easy', 'medium', 'hard', 'olympiad']),
      })
      .refine((q) => new Set(q.options.map((o) => o.toLowerCase())).size === 4, {
        message: 'Each question must have 4 distinct options.',
      })
      .refine((q) => q.options.includes(q.correctAnswer), {
        message: 'Correct answer must match one of the 4 options.',
      });

    const batchSchema = z.object({
      classId: z.string().min(1),
      subjectId: z.string().min(1),
      chapterId: z.string().min(1),
      questions: z.array(itemSchema).min(1).max(20),
    });

    const parsed = batchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid approved questions payload.' });
      return;
    }

    const d = parsed.data;
    const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(d.classId);
    const subj = db.prepare('SELECT id FROM subjects WHERE id = ?').get(d.subjectId);
    const chap = db.prepare('SELECT id FROM chapters WHERE id = ?').get(d.chapterId);
    if (!cls || !subj || !chap) {
      res.status(400).json({ error: 'Invalid class, subject, or chapter reference.' });
      return;
    }

    const now = new Date().toISOString();
    const insertStmt = db.prepare(
      `INSERT INTO questions (
        id, class_id, subject_id, chapter_id, type, difficulty, prompt, formula, image_url,
        options_json, match_pairs_json, correct_answer_json, explanation, marks, negative_marks, created_by, created_at
      ) VALUES (?, ?, ?, ?, 'single_mcq', ?, ?, ?, NULL, ?, '[]', ?, ?, ?, ?, ?, ?)`
    );

    const insertedIds: string[] = [];
    db.exec('BEGIN');
    try {
      for (const q of d.questions) {
        const qId = `q_${crypto.randomUUID().slice(0, 10)}`;
        insertStmt.run(
          qId,
          d.classId,
          d.subjectId,
          d.chapterId,
          q.difficulty,
          q.prompt,
          q.formula || null,
          JSON.stringify(q.options),
          JSON.stringify(q.correctAnswer),
          q.explanation,
          q.marks,
          q.negativeMarks,
          req.authUser!.id,
          now
        );
        insertedIds.push(qId);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: 'AI_QUESTIONS_APPROVED_BATCH',
      targetType: 'question',
      targetId: insertedIds.join(','),
      details: `Approved and saved ${insertedIds.length} AI-generated MCQs`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ insertedCount: insertedIds.length, insertedIds });
  });

  app.get('/api/teacher/questions/template', requireRole('teacher', 'admin'), async (_req, res) => {
    const buf = await generateQuestionTemplateExcelBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="science_olympians_question_template.xlsx"');
    res.send(buf);
  });

  app.post(
    '/api/teacher/questions/import',
    requireRole('teacher', 'admin'),
    uploadSpreadsheet.single('file'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a .csv or .xlsx file.' });
        return;
      }

      try {
        const rawRows = await parseUploadedSpreadsheetRows(req.file.buffer, req.file.originalname);
        const { valid, errors } = validateBulkQuestionRows(rawRows);

        const subjects = db.prepare('SELECT id, name FROM subjects').all() as Array<{ id: string; name: string }>;
        const classes = db.prepare('SELECT id, name FROM classes').all() as Array<{ id: string; name: string }>;
        const chapters = db.prepare('SELECT id, name, subject_id, class_id FROM chapters').all() as Array<{
          id: string;
          name: string;
          subject_id: string;
          class_id: string;
        }>;

        const now = new Date().toISOString();
        const insertStmt = db.prepare(
          `INSERT INTO questions (
            id, class_id, subject_id, chapter_id, type, difficulty, prompt, formula, image_url,
            options_json, match_pairs_json, correct_answer_json, explanation, marks, negative_marks, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, '[]', ?, ?, ?, ?, ?, ?)`
        );

        let insertedCount = 0;
        for (const item of valid) {
          const matchedClass =
            classes.find((c) => c.name.toLowerCase() === item.classHint.toLowerCase()) ||
            classes.find((c) => c.id === 'c10') ||
            classes[0];
          const matchedSubject =
            subjects.find((s) => s.name.toLowerCase() === item.subjectHint.toLowerCase()) || subjects[0];
          const matchedChapter =
            chapters.find(
              (ch) =>
                ch.name.toLowerCase().includes(item.chapterHint.toLowerCase()) &&
                ch.subject_id === matchedSubject.id
            ) ||
            chapters.find((ch) => ch.subject_id === matchedSubject.id) ||
            chapters[0];

          insertStmt.run(
            `q_${crypto.randomUUID().slice(0, 10)}`,
            matchedClass.id,
            matchedSubject.id,
            matchedChapter.id,
            item.type,
            item.difficulty,
            item.prompt,
            item.formula,
            JSON.stringify(item.options),
            JSON.stringify(item.correctAnswer),
            item.explanation,
            item.marks,
            item.negativeMarks,
            req.authUser!.id,
            now
          );
          insertedCount++;
        }

        res.json({
          totalRows: rawRows.length,
          insertedCount,
          errorCount: errors.length,
          errors,
        });
      } catch (err: any) {
        res.status(400).json({ error: err?.message || 'Failed to parse spreadsheet.' });
      }
    }
  );

  app.post('/api/teacher/exams', requireRole('teacher', 'admin'), (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(4).max(160),
      description: z.string().trim().max(1000).default(''),
      classId: z.string().min(1),
      subjectId: z.string().min(1),
      chapterId: z.string().nullable().optional(),
      mode: z.enum(['practice', 'scheduled']),
      accessTier: z.enum(['free', 'premium']).default('free'),
      durationMinutes: z.number().int().min(1).max(360),
      passingPercentage: z.number().min(1).max(100).default(40),
      negativeMarkingEnabled: z.boolean().default(true),
      difficulty: z.enum(['easy', 'medium', 'hard', 'olympiad']).default('medium'),
      maxAttempts: z.number().int().min(1).max(50).default(2),
      randomizeQuestions: z.boolean().default(true),
      randomizeOptions: z.boolean().default(true),
      requireFullscreen: z.boolean().default(true),
      maxViolations: z.number().int().min(1).max(20).default(3),
      autoSubmitOnViolation: z.boolean().default(true),
      allowWebcamProctoring: z.boolean().default(false),
      resultPublishMode: z.enum(['immediate', 'manual']).default('immediate'),
      startTime: z.string().nullable().optional(),
      endTime: z.string().nullable().optional(),
      instructions: z.string().max(3000).default(''),
      questionIds: z.array(z.string()).min(1),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid examination payload.' });
      return;
    }

    const d = parsed.data;
    const placeholders = d.questionIds.map(() => '?').join(',');
    const qRows = db
      .prepare(`SELECT id, marks FROM questions WHERE id IN (${placeholders})`)
      .all(...d.questionIds) as Array<{ id: string; marks: number }>;

    if (qRows.length === 0) {
      res.status(400).json({ error: 'Selected questions were not found.' });
      return;
    }

    const totalMarks = qRows.reduce((sum, q) => sum + Number(q.marks), 0);
    const examId = `ex_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const resultsPublished = d.resultPublishMode === 'immediate' ? 1 : 0;

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO examinations (
          id, title, description, class_id, subject_id, chapter_id, mode, access_tier,
          duration_minutes, total_marks, passing_percentage, negative_marking_enabled, difficulty,
          max_attempts, randomize_questions, randomize_options, require_fullscreen, max_violations,
          auto_submit_on_violation, allow_webcam_proctoring, result_publish_mode, results_published,
          start_time, end_time, instructions, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        examId,
        d.title,
        d.description,
        d.classId,
        d.subjectId,
        d.chapterId || null,
        d.mode,
        d.accessTier,
        d.durationMinutes,
        totalMarks,
        d.passingPercentage,
        d.negativeMarkingEnabled ? 1 : 0,
        d.difficulty,
        d.maxAttempts,
        d.randomizeQuestions ? 1 : 0,
        d.randomizeOptions ? 1 : 0,
        d.requireFullscreen ? 1 : 0,
        d.maxViolations,
        d.autoSubmitOnViolation ? 1 : 0,
        d.allowWebcamProctoring ? 1 : 0,
        d.resultPublishMode,
        resultsPublished,
        d.startTime || null,
        d.endTime || null,
        d.instructions,
        req.authUser!.id,
        now
      );

      const insEq = db.prepare('INSERT INTO exam_questions (exam_id, question_id, sort_order) VALUES (?, ?, ?)');
      qRows.forEach((q, idx) => insEq.run(examId, q.id, idx));

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: 'EXAM_CREATED',
      targetType: 'examination',
      targetId: examId,
      details: `${d.title} (${qRows.length} questions)`,
      ipAddress: getClientIp(req),
    });

    res.status(201).json({ examId, totalMarks });
  });

  app.post('/api/teacher/exams/:id/publish', requireRole('teacher', 'admin'), (req, res) => {
    db.prepare('UPDATE examinations SET results_published = 1 WHERE id = ?').run(req.params.id);
    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: 'RESULTS_PUBLISHED',
      targetType: 'examination',
      targetId: req.params.id,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.delete('/api/teacher/exams/:id', requireRole('teacher', 'admin'), (req, res) => {
    db.prepare('DELETE FROM examinations WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/teacher/exams/:id/analytics', requireRole('teacher', 'admin'), (req, res) => {
    const exam = db
      .prepare(
        `SELECT e.*, c.name as class_name, s.name as subject_name
         FROM examinations e
         LEFT JOIN classes c ON c.id = e.class_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
      .get(req.params.id) as any;
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }

    const attempts = db
      .prepare(
        `SELECT a.id as attemptId, a.student_id as studentId, u.name as studentName, u.email as studentEmail,
                a.status, a.violation_count as violationCount, a.review_status as reviewStatus,
                a.started_at as startedAt, a.submitted_at as submittedAt,
                r.obtained_marks as obtainedMarks, r.total_marks as totalMarks, r.percentage,
                r.correct_count as correctCount, r.incorrect_count as incorrectCount,
                r.unattempted_count as unattemptedCount, r.accuracy, r.passed, r.per_question_status_json
         FROM exam_attempts a
         JOIN users u ON u.id = a.student_id
         LEFT JOIN results r ON r.attempt_id = a.id
         WHERE a.exam_id = ?
         ORDER BY r.percentage DESC, a.started_at DESC`
      )
      .all(exam.id) as any[];

    const completed = attempts.filter((a) => a.percentage !== null);
    const avgPct =
      completed.length > 0
        ? Number((completed.reduce((s, a) => s + Number(a.percentage), 0) / completed.length).toFixed(1))
        : 0;
    const highestPct = completed.length > 0 ? Math.max(...completed.map((a) => Number(a.percentage))) : 0;
    const lowestPct = completed.length > 0 ? Math.min(...completed.map((a) => Number(a.percentage))) : 0;

    // Question-wise difficulty & accuracy analysis
    const questions = getExamQuestions(exam.id);
    const questionStats = questions.map((q) => {
      let correct = 0;
      let attempted = 0;
      for (const a of completed) {
        const pq = JSON.parse(a.per_question_status_json || '{}');
        const st = pq[q.id]?.status;
        if (st === 'correct') {
          correct++;
          attempted++;
        } else if (st === 'incorrect') {
          attempted++;
        }
      }
      return {
        questionId: q.id,
        prompt: q.prompt.slice(0, 70),
        chapterName: q.chapterName || 'General',
        difficulty: q.difficulty,
        accuracy: attempted > 0 ? Number(((correct / attempted) * 100).toFixed(1)) : 0,
        attemptedCount: attempted,
      };
    });

    const securityEvents = db
      .prepare(
        `SELECT se.id, se.attempt_id as attemptId, se.student_id as studentId, u.name as studentName,
                se.event_type as eventType, se.details, se.created_at as createdAt
         FROM security_events se
         JOIN users u ON u.id = se.student_id
         WHERE se.exam_id = ?
         ORDER BY se.created_at DESC`
      )
      .all(exam.id);

    res.json({
      exam: mapExamRow(exam),
      summary: {
        totalAttempts: attempts.length,
        completedAttempts: completed.length,
        avgPercentage: avgPct,
        highestPercentage: highestPct,
        lowestPercentage: lowestPct,
        flaggedCount: attempts.filter((a) => Number(a.violationCount) > 0).length,
      },
      attempts: attempts.map(({ per_question_status_json: _pq, ...rest }) => rest),
      questionStats,
      securityEvents,
    });
  });

  app.post('/api/teacher/attempts/:attemptId/review', requireRole('teacher', 'admin'), (req, res) => {
    const schema = z.object({
      reviewStatus: z.enum(['cleared', 'invalidated']),
      reviewNotes: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid review status.' });
      return;
    }
    const newAttemptStatus = parsed.data.reviewStatus === 'invalidated' ? 'invalidated' : undefined;
    if (newAttemptStatus) {
      db.prepare('UPDATE exam_attempts SET review_status = ?, review_notes = ?, status = ? WHERE id = ?').run(
        parsed.data.reviewStatus,
        parsed.data.reviewNotes || '',
        newAttemptStatus,
        req.params.attemptId
      );
    } else {
      db.prepare('UPDATE exam_attempts SET review_status = ?, review_notes = ? WHERE id = ?').run(
        parsed.data.reviewStatus,
        parsed.data.reviewNotes || '',
        req.params.attemptId
      );
    }
    res.json({ ok: true });
  });

  app.get('/api/teacher/exams/:id/report/pdf', requireRole('teacher', 'admin'), async (req, res) => {
    const exam = db
      .prepare(
        `SELECT e.*, c.name as class_name, s.name as subject_name
         FROM examinations e
         LEFT JOIN classes c ON c.id = e.class_id
         LEFT JOIN subjects s ON s.id = e.subject_id
         WHERE e.id = ?`
      )
      .get(req.params.id) as any;
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    const rows = db
      .prepare(
        `SELECT u.name as studentName, u.email, r.obtained_marks as obtainedMarks, r.percentage,
                r.accuracy, a.violation_count as violationCount, a.review_status as reviewStatus, r.passed
         FROM results r
         JOIN users u ON u.id = r.student_id
         JOIN exam_attempts a ON a.id = r.attempt_id
         WHERE r.exam_id = ?
         ORDER BY r.percentage DESC`
      )
      .all(exam.id) as any[];

    const buf = await generateExamClassReportPdfBuffer({
      examTitle: exam.title,
      subjectName: exam.subject_name || 'Science',
      className: exam.class_name || 'All Classes',
      totalMarks: Number(exam.total_marks),
      rows,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Exam_Report_${exam.id}.pdf"`);
    res.send(buf);
  });

  app.get('/api/teacher/exams/:id/report/excel', requireRole('teacher', 'admin'), async (req, res) => {
    const exam = db.prepare('SELECT * FROM examinations WHERE id = ?').get(req.params.id) as any;
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }
    const rows = db
      .prepare(
        `SELECT u.name as studentName, u.email, r.obtained_marks as obtainedMarks, r.percentage,
                r.correct_count as correctCount, r.incorrect_count as incorrectCount,
                r.unattempted_count as unattemptedCount, r.accuracy,
                a.violation_count as violationCount, a.review_status as reviewStatus, r.submitted_at as submittedAt
         FROM results r
         JOIN users u ON u.id = r.student_id
         JOIN exam_attempts a ON a.id = r.attempt_id
         WHERE r.exam_id = ?
         ORDER BY r.percentage DESC`
      )
      .all(exam.id) as any[];

    const buf = await generateExamClassReportExcelBuffer({
      examTitle: exam.title,
      totalMarks: Number(exam.total_marks),
      rows,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="Exam_Report_${exam.id}.xlsx"`);
    res.send(buf);
  });

  // =========================================================================
  // ADMIN ENDPOINTS
  // =========================================================================
  app.get('/api/admin/dashboard', requireRole('admin'), (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.*, c.name as class_name FROM users u
         LEFT JOIN classes c ON c.id = u.class_id
         ORDER BY u.created_at DESC`
      )
      .all()
      .map(mapUserRow);

    const classes = db.prepare('SELECT id, name, grade_level as gradeLevel FROM classes ORDER BY grade_level').all();
    const subjects = db.prepare('SELECT id, name, code, description FROM subjects ORDER BY name').all();
    const chapters = db
      .prepare(
        `SELECT ch.id, ch.subject_id as subjectId, ch.class_id as classId, ch.name,
                s.name as subjectName, c.name as className
         FROM chapters ch
         JOIN subjects s ON s.id = ch.subject_id
         JOIN classes c ON c.id = ch.class_id`
      )
      .all();

    const notices = db
      .prepare('SELECT id, title, category, content, pinned, created_at as createdAt FROM notices ORDER BY pinned DESC, created_at DESC')
      .all();

    const materials = db
      .prepare(
        `SELECT m.id, m.title, m.description, m.class_id as classId, m.subject_id as subjectId,
                c.name as className, s.name as subjectName, m.material_type as materialType,
                m.access_tier as accessTier, m.resource_url as resourceUrl, m.created_at as createdAt
         FROM study_materials m
         LEFT JOIN classes c ON c.id = m.class_id
         LEFT JOIN subjects s ON s.id = m.subject_id
         ORDER BY m.created_at DESC`
      )
      .all();

    const auditLogs = db
      .prepare(
        `SELECT id, actor_id as actorId, actor_email as actorEmail, actor_role as actorRole,
                action, target_type as targetType, target_id as targetId, details,
                ip_address as ipAddress, created_at as createdAt
         FROM audit_logs ORDER BY created_at DESC LIMIT 80`
      )
      .all();

    const securityEvents = db
      .prepare(
        `SELECT se.id, se.attempt_id as attemptId, se.exam_id as examId, e.title as examTitle,
                u.name as studentName, se.event_type as eventType, se.details, se.created_at as createdAt
         FROM security_events se
         JOIN users u ON u.id = se.student_id
         JOIN examinations e ON e.id = se.exam_id
         ORDER BY se.created_at DESC LIMIT 60`
      )
      .all();

    const settingsRows = db.prepare('SELECT key, value FROM system_settings').all() as Array<{ key: string; value: string }>;
    const settings: Record<string, string> = {};
    for (const r of settingsRows) settings[r.key] = r.value;

    const supportMessages = db
      .prepare('SELECT id, name, email, subject, message, status, created_at as createdAt FROM support_messages ORDER BY created_at DESC LIMIT 30')
      .all();

    const subjectActivity = db
      .prepare(
        `SELECT s.name as subject, COUNT(a.id) as attempts, COUNT(DISTINCT q.id) as questions
         FROM subjects s
         LEFT JOIN examinations e ON e.subject_id = s.id
         LEFT JOIN exam_attempts a ON a.exam_id = e.id
         LEFT JOIN questions q ON q.subject_id = s.id
         GROUP BY s.id`
      )
      .all();

    res.json({
      kpis: {
        totalStudents: users.filter((u) => u.role === 'student').length,
        totalTeachers: users.filter((u) => u.role === 'teacher').length,
        pendingTeachers: users.filter((u) => u.role === 'teacher' && u.status === 'pending').length,
        totalQuestions: (db.prepare('SELECT COUNT(*) as c FROM questions').get() as any).c,
        totalExams: (db.prepare('SELECT COUNT(*) as c FROM examinations').get() as any).c,
        totalAttempts: (db.prepare('SELECT COUNT(*) as c FROM exam_attempts').get() as any).c,
        securityAlerts: securityEvents.length,
      },
      users,
      classes,
      subjects,
      chapters,
      notices,
      materials,
      auditLogs,
      securityEvents,
      settings,
      supportMessages,
      subjectActivity,
      aiFeatures: getAiFeatureFlags(),
      aiUsage: getAiUsageSummary(),
    });
  });

  app.post('/api/admin/users', requireRole('admin'), (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email(),
      password: z.string().min(8).max(128),
      role: z.enum(['student', 'teacher']),
      status: z.enum(['active', 'pending', 'suspended']).default('active'),
      classId: z.string().nullable().optional(),
      schoolName: z.string().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      res.status(409).json({ error: 'Email already exists.' });
      return;
    }
    const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role, status, class_id, school_name, qualification, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?)`
    ).run(
      id,
      parsed.data.name,
      email,
      hashPassword(parsed.data.password),
      parsed.data.role,
      parsed.data.status,
      parsed.data.role === 'student' ? parsed.data.classId || 'c10' : null,
      parsed.data.schoolName || '',
      new Date().toISOString()
    );
    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: 'admin',
      action: 'ADMIN_USER_CREATED',
      targetType: 'user',
      targetId: id,
      details: `${parsed.data.role} (${email})`,
      ipAddress: getClientIp(req),
    });
    res.status(201).json({ id });
  });

  app.patch('/api/admin/users/:id', requireRole('admin'), (req, res) => {
    const schema = z.object({
      status: z.enum(['active', 'pending', 'suspended']).optional(),
      name: z.string().trim().min(2).max(100).optional(),
      classId: z.string().nullable().optional(),
      schoolName: z.string().max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update fields.' });
      return;
    }
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id) as any;
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.id === req.authUser!.id && parsed.data.status === 'suspended') {
      res.status(400).json({ error: 'You cannot suspend your own active admin account.' });
      return;
    }

    db.prepare(
      `UPDATE users SET
        status = COALESCE(?, status),
        name = COALESCE(?, name),
        class_id = COALESCE(?, class_id),
        school_name = COALESCE(?, school_name)
       WHERE id = ?`
    ).run(
      parsed.data.status ?? null,
      parsed.data.name ?? null,
      parsed.data.classId ?? null,
      parsed.data.schoolName ?? null,
      target.id
    );

    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: 'admin',
      action: 'ADMIN_USER_UPDATED',
      targetType: 'user',
      targetId: target.id,
      details: JSON.stringify(parsed.data),
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.delete('/api/admin/users/:id', requireRole('admin'), (req, res) => {
    if (req.params.id === req.authUser!.id) {
      res.status(400).json({ error: 'Cannot delete the currently active admin account.' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: 'admin',
      action: 'ADMIN_USER_DELETED',
      targetType: 'user',
      targetId: req.params.id,
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.post('/api/admin/subjects', requireRole('admin'), (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      code: z.string().trim().min(2).max(12).toUpperCase(),
      description: z.string().trim().max(300).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid subject.' });
      return;
    }
    const id = `sub_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare('INSERT INTO subjects (id, name, code, description) VALUES (?, ?, ?, ?)').run(
      id,
      parsed.data.name,
      parsed.data.code,
      parsed.data.description
    );
    res.status(201).json({ id });
  });

  app.post('/api/admin/chapters', requireRole('admin'), (req, res) => {
    const schema = z.object({
      subjectId: z.string().min(1),
      classId: z.string().min(1),
      name: z.string().trim().min(2).max(120),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chapter payload.' });
      return;
    }
    const id = `ch_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare('INSERT INTO chapters (id, subject_id, class_id, name) VALUES (?, ?, ?, ?)').run(
      id,
      parsed.data.subjectId,
      parsed.data.classId,
      parsed.data.name
    );
    res.status(201).json({ id });
  });

  app.post('/api/admin/notices', requireRole('admin'), (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(4).max(160),
      category: z.enum(['exam', 'result', 'scholarship', 'general']),
      content: z.string().trim().min(5).max(1500),
      pinned: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid notice.' });
      return;
    }
    const id = `not_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      'INSERT INTO notices (id, title, category, content, pinned, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      parsed.data.title,
      parsed.data.category,
      parsed.data.content,
      parsed.data.pinned ? 1 : 0,
      req.authUser!.id,
      new Date().toISOString()
    );
    res.status(201).json({ id });
  });

  app.delete('/api/admin/notices/:id', requireRole('admin'), (req, res) => {
    db.prepare('DELETE FROM notices WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/admin/materials', requireRole('admin'), (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(4).max(160),
      description: z.string().trim().min(5).max(800),
      classId: z.string().min(1),
      subjectId: z.string().min(1),
      materialType: z.enum(['pdf', 'video', 'notes']),
      accessTier: z.enum(['free', 'premium']).default('free'),
      resourceUrl: z.string().trim().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid study material.' });
      return;
    }
    const id = `mat_${crypto.randomUUID().slice(0, 10)}`;
    const url =
      parsed.data.resourceUrl && /^https?:\/\//i.test(parsed.data.resourceUrl)
        ? parsed.data.resourceUrl
        : parsed.data.accessTier === 'premium'
          ? `/api/student/materials/${id}/download`
          : `/api/public/materials/${id}/download`;

    db.prepare(
      `INSERT INTO study_materials (id, title, description, class_id, subject_id, material_type, access_tier, resource_url, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      parsed.data.title,
      parsed.data.description,
      parsed.data.classId,
      parsed.data.subjectId,
      parsed.data.materialType,
      parsed.data.accessTier,
      url,
      req.authUser!.id,
      new Date().toISOString()
    );
    res.status(201).json({ id });
  });

  app.delete('/api/admin/materials/:id', requireRole('admin'), (req, res) => {
    db.prepare('DELETE FROM study_materials WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  app.put('/api/admin/settings', requireRole('admin'), (req, res) => {
    const schema = z.record(z.string(), z.string().max(500));
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings object.' });
      return;
    }
    if ('ai_daily_user_quota' in parsed.data) {
      const qVal = Number(parsed.data.ai_daily_user_quota);
      if (!Number.isInteger(qVal) || qVal < 1 || qVal > 500) {
        res.status(400).json({ error: 'Daily AI user quota must be an integer between 1 and 500.' });
        return;
      }
    }
    const now = new Date().toISOString();
    const stmt = db.prepare(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    );
    for (const [k, v] of Object.entries(parsed.data)) {
      stmt.run(k, v, now);
    }
    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: 'admin',
      action: 'SETTINGS_UPDATED',
      targetType: 'system_settings',
      details: Object.keys(parsed.data).join(','),
      ipAddress: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/backup', requireRole('admin'), (req, res) => {
    const backup = {
      exportedAt: new Date().toISOString(),
      classes: db.prepare('SELECT * FROM classes').all(),
      subjects: db.prepare('SELECT * FROM subjects').all(),
      chapters: db.prepare('SELECT * FROM chapters').all(),
      questions: db.prepare('SELECT * FROM questions').all(),
      examinations: db.prepare('SELECT * FROM examinations').all(),
      notices: db.prepare('SELECT * FROM notices').all(),
      studyMaterials: db.prepare('SELECT * FROM study_materials').all(),
      systemSettings: db.prepare('SELECT * FROM system_settings').all(),
    };
    logAudit({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: 'admin',
      action: 'BACKUP_EXPORTED',
      targetType: 'database',
      ipAddress: getClientIp(req),
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="science_olympians_backup.json"');
    res.send(JSON.stringify(backup, null, 2));
  });

  // Error handler for multer / JSON parse errors
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: err?.message || 'Request failed.' });
  });

  return app;
}
