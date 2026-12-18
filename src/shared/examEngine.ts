import type {
  BreakdownStat,
  DifficultyLevel,
  Question,
  QuestionType,
  StudentResponseMap,
} from './types';

export function seededRandom(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWithSeed<T>(items: readonly T[], seed: string): T[] {
  const arr = [...items];
  const rand = seededRandom(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function isResponseEmpty(answer: unknown): boolean {
  if (answer === undefined || answer === null) return true;
  if (typeof answer === 'string') return answer.trim() === '';
  if (Array.isArray(answer)) return answer.length === 0;
  if (typeof answer === 'object') {
    const entries = Object.values(answer as Record<string, unknown>);
    return entries.length === 0 || entries.every((v) => String(v ?? '').trim() === '');
  }
  return false;
}

export function gradeQuestionResponse(
  question: Pick<Question, 'type' | 'correctAnswer' | 'marks' | 'negativeMarks'>,
  rawAnswer: unknown,
  negativeMarkingEnabled: boolean
): { status: 'correct' | 'incorrect' | 'unattempted'; awardedMarks: number } {
  if (isResponseEmpty(rawAnswer)) {
    return { status: 'unattempted', awardedMarks: 0 };
  }

  let isCorrect = false;

  switch (question.type) {
    case 'single_mcq':
    case 'image_mcq':
    case 'true_false': {
      isCorrect =
        String(rawAnswer).trim().toLowerCase() ===
        String(question.correctAnswer).trim().toLowerCase();
      break;
    }
    case 'multiple_mcq': {
      const expected = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.map((v) => String(v).trim().toLowerCase()).sort()
        : [];
      const actual = Array.isArray(rawAnswer)
        ? Array.from(new Set(rawAnswer.map((v) => String(v).trim().toLowerCase()))).sort()
        : [];
      isCorrect =
        expected.length > 0 &&
        expected.length === actual.length &&
        expected.every((val, idx) => val === actual[idx]);
      break;
    }
    case 'fill_blank': {
      const accepted = String(question.correctAnswer)
        .split('|')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const actual = String(rawAnswer).trim().toLowerCase();
      isCorrect = accepted.includes(actual);
      break;
    }
    case 'numerical': {
      const expectedObj =
        typeof question.correctAnswer === 'object' && question.correctAnswer !== null
          ? (question.correctAnswer as { value: number; tolerance?: number })
          : { value: Number(question.correctAnswer), tolerance: 0.01 };
      const numericActual = Number(rawAnswer);
      const tolerance = expectedObj.tolerance ?? 0.01;
      isCorrect =
        !Number.isNaN(numericActual) &&
        Number.isFinite(numericActual) &&
        Math.abs(numericActual - Number(expectedObj.value)) <= tolerance;
      break;
    }
    case 'match_following': {
      const expectedMap = (question.correctAnswer ?? {}) as Record<string, string>;
      const actualMap = (typeof rawAnswer === 'object' && rawAnswer !== null
        ? rawAnswer
        : {}) as Record<string, string>;
      const keys = Object.keys(expectedMap);
      isCorrect =
        keys.length > 0 &&
        keys.every(
          (k) =>
            String(actualMap[k] ?? '').trim().toLowerCase() ===
            String(expectedMap[k] ?? '').trim().toLowerCase()
        );
      break;
    }
  }

  if (isCorrect) {
    return { status: 'correct', awardedMarks: question.marks };
  }

  const penalty = negativeMarkingEnabled ? Math.abs(question.negativeMarks) : 0;
  return { status: 'incorrect', awardedMarks: penalty > 0 ? -penalty : 0 };
}

export interface ComputedResult {
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  accuracy: number;
  passed: boolean;
  subjectBreakdown: BreakdownStat[];
  chapterBreakdown: BreakdownStat[];
  perQuestionStatus: Record<string, { status: 'correct' | 'incorrect' | 'unattempted'; awardedMarks: number }>;
}

export function computeExamResult(
  questions: Question[],
  responses: StudentResponseMap,
  config: { negativeMarkingEnabled: boolean; passingPercentage: number }
): ComputedResult {
  let totalMarks = 0;
  let obtainedMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;

  const subjectMap = new Map<string, BreakdownStat>();
  const chapterMap = new Map<string, BreakdownStat>();
  const perQuestionStatus: Record<
    string,
    { status: 'correct' | 'incorrect' | 'unattempted'; awardedMarks: number }
  > = {};

  for (const q of questions) {
    totalMarks += q.marks;
    const resp = responses[q.id]?.answer;
    const graded = gradeQuestionResponse(q, resp, config.negativeMarkingEnabled);
    perQuestionStatus[q.id] = graded;
    obtainedMarks += graded.awardedMarks;

    if (graded.status === 'correct') correctCount += 1;
    else if (graded.status === 'incorrect') incorrectCount += 1;
    else unattemptedCount += 1;

    const sKey = q.subjectId || 'general';
    const sName = q.subjectName || sKey;
    const sEntry = subjectMap.get(sKey) ?? {
      id: sKey,
      name: sName,
      correct: 0,
      incorrect: 0,
      unattempted: 0,
      obtainedMarks: 0,
      totalMarks: 0,
      accuracy: 0,
    };
    sEntry.totalMarks += q.marks;
    sEntry.obtainedMarks += graded.awardedMarks;
    if (graded.status === 'correct') sEntry.correct += 1;
    else if (graded.status === 'incorrect') sEntry.incorrect += 1;
    else sEntry.unattempted += 1;
    subjectMap.set(sKey, sEntry);

    const cKey = q.chapterId || 'general';
    const cName = q.chapterName || cKey;
    const cEntry = chapterMap.get(cKey) ?? {
      id: cKey,
      name: cName,
      correct: 0,
      incorrect: 0,
      unattempted: 0,
      obtainedMarks: 0,
      totalMarks: 0,
      accuracy: 0,
    };
    cEntry.totalMarks += q.marks;
    cEntry.obtainedMarks += graded.awardedMarks;
    if (graded.status === 'correct') cEntry.correct += 1;
    else if (graded.status === 'incorrect') cEntry.incorrect += 1;
    else cEntry.unattempted += 1;
    chapterMap.set(cKey, cEntry);
  }

  const finalizeStats = (map: Map<string, BreakdownStat>): BreakdownStat[] =>
    Array.from(map.values()).map((entry) => {
      const attempted = entry.correct + entry.incorrect;
      return {
        ...entry,
        obtainedMarks: Number(entry.obtainedMarks.toFixed(2)),
        accuracy: attempted > 0 ? Number(((entry.correct / attempted) * 100).toFixed(1)) : 0,
      };
    });

  const attemptedTotal = correctCount + incorrectCount;
  const accuracy = attemptedTotal > 0 ? Number(((correctCount / attemptedTotal) * 100).toFixed(1)) : 0;
  const percentage =
    totalMarks > 0 ? Number((Math.max(0, obtainedMarks / totalMarks) * 100).toFixed(1)) : 0;

  return {
    totalMarks: Number(totalMarks.toFixed(2)),
    obtainedMarks: Number(obtainedMarks.toFixed(2)),
    percentage,
    correctCount,
    incorrectCount,
    unattemptedCount,
    accuracy,
    passed: percentage >= config.passingPercentage,
    subjectBreakdown: finalizeStats(subjectMap),
    chapterBreakdown: finalizeStats(chapterMap),
    perQuestionStatus,
  };
}

export function calculateViolationAction(
  currentViolations: number,
  maxViolations: number,
  autoSubmitOnViolation: boolean
): 'ok' | 'warn' | 'auto_submit' {
  if (currentViolations <= 0) return 'ok';
  if (autoSubmitOnViolation && currentViolations >= maxViolations) {
    return 'auto_submit';
  }
  return 'warn';
}

export interface RawImportRow {
  type?: string;
  difficulty?: string;
  prompt?: string;
  formula?: string;
  options?: string;
  correctAnswer?: string;
  explanation?: string;
  marks?: string | number;
  negativeMarks?: string | number;
  subject?: string;
  class?: string;
  chapter?: string;
}

export interface ValidatedImportQuestion {
  type: QuestionType;
  difficulty: DifficultyLevel;
  prompt: string;
  formula: string | null;
  options: string[];
  correctAnswer: unknown;
  explanation: string;
  marks: number;
  negativeMarks: number;
  subjectHint: string;
  classHint: string;
  chapterHint: string;
}

export function validateBulkQuestionRows(rows: RawImportRow[]): {
  valid: ValidatedImportQuestion[];
  errors: { rowNumber: number; message: string }[];
} {
  const validTypes: QuestionType[] = [
    'single_mcq',
    'multiple_mcq',
    'true_false',
    'fill_blank',
    'match_following',
    'numerical',
    'image_mcq',
  ];
  const validDifficulties: DifficultyLevel[] = ['easy', 'medium', 'hard', 'olympiad'];

  const valid: ValidatedImportQuestion[] = [];
  const errors: { rowNumber: number; message: string }[] = [];

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2; // 1-indexed header + 1-indexed row
    const prompt = String(row.prompt ?? '').trim();
    const type = String(row.type ?? 'single_mcq').trim() as QuestionType;
    const difficulty = String(row.difficulty ?? 'medium').trim().toLowerCase() as DifficultyLevel;
    const rawOptions = String(row.options ?? '').trim();
    const rawCorrect = String(row.correctAnswer ?? '').trim();
    const explanation = String(row.explanation ?? '').trim();
    const marks = Number(row.marks ?? 4);
    const negativeMarks = Number(row.negativeMarks ?? 1);

    if (!prompt) {
      errors.push({ rowNumber, message: 'Question prompt is required.' });
      return;
    }
    if (!validTypes.includes(type)) {
      errors.push({ rowNumber, message: `Unsupported question type "${type}".` });
      return;
    }
    if (!validDifficulties.includes(difficulty)) {
      errors.push({ rowNumber, message: `Invalid difficulty "${difficulty}".` });
      return;
    }
    if (!rawCorrect) {
      errors.push({ rowNumber, message: 'Correct answer is required.' });
      return;
    }
    if (!Number.isFinite(marks) || marks <= 0) {
      errors.push({ rowNumber, message: 'Marks must be a positive number.' });
      return;
    }

    const options =
      type === 'true_false'
        ? ['True', 'False']
        : rawOptions
          ? rawOptions.split('|').map((o) => o.trim()).filter(Boolean)
          : [];

    if ((type === 'single_mcq' || type === 'multiple_mcq' || type === 'image_mcq') && options.length < 2) {
      errors.push({
        rowNumber,
        message: 'MCQ questions require at least 2 pipe-separated (|) options.',
      });
      return;
    }

    let parsedCorrect: unknown = rawCorrect;
    if (type === 'multiple_mcq') {
      parsedCorrect = rawCorrect.split('|').map((s) => s.trim()).filter(Boolean);
    } else if (type === 'numerical') {
      const val = Number(rawCorrect);
      if (Number.isNaN(val)) {
        errors.push({ rowNumber, message: 'Numerical question correct answer must be numeric.' });
        return;
      }
      parsedCorrect = { value: val, tolerance: 0.05 };
    }

    valid.push({
      type,
      difficulty,
      prompt,
      formula: String(row.formula ?? '').trim() || null,
      options,
      correctAnswer: parsedCorrect,
      explanation: explanation || 'Refer to standard Olympiad solution guide.',
      marks,
      negativeMarks: Number.isFinite(negativeMarks) && negativeMarks >= 0 ? negativeMarks : 0,
      subjectHint: String(row.subject ?? 'Physics').trim(),
      classHint: String(row.class ?? 'Class 10').trim(),
      chapterHint: String(row.chapter ?? '').trim(),
    });
  });

  return { valid, errors };
}
