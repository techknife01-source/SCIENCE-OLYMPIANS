import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateViolationAction,
  computeExamResult,
  gradeQuestionResponse,
  shuffleWithSeed,
  validateBulkQuestionRows,
} from './examEngine';
import type { Question } from './types';

const baseQuestion = (overrides: Partial<Question>): Question => ({
  id: 'q1',
  classId: 'c10',
  subjectId: 'phy',
  chapterId: 'ch1',
  type: 'single_mcq',
  difficulty: 'medium',
  prompt: 'Sample prompt',
  options: ['A', 'B', 'C', 'D'],
  correctAnswer: 'A',
  explanation: 'Because A',
  marks: 4,
  negativeMarks: 1,
  createdBy: 't1',
  createdAt: '2026-01-01T00:00:00Z',
  subjectName: 'Physics',
  chapterName: 'Mechanics',
  ...overrides,
});

test('grades all 7 question types accurately with negative marking', () => {
  assert.deepEqual(
    gradeQuestionResponse(baseQuestion({ type: 'single_mcq', correctAnswer: 'B' }), 'B', true),
    { status: 'correct', awardedMarks: 4 }
  );
  assert.deepEqual(
    gradeQuestionResponse(baseQuestion({ type: 'single_mcq', correctAnswer: 'B' }), 'A', true),
    { status: 'incorrect', awardedMarks: -1 }
  );
  assert.deepEqual(
    gradeQuestionResponse(baseQuestion({ type: 'single_mcq', correctAnswer: 'B' }), '', true),
    { status: 'unattempted', awardedMarks: 0 }
  );

  // Multiple-correct MCQ
  assert.deepEqual(
    gradeQuestionResponse(
      baseQuestion({ type: 'multiple_mcq', correctAnswer: ['A', 'C'] }),
      ['C', 'A'],
      true
    ),
    { status: 'correct', awardedMarks: 4 }
  );
  assert.deepEqual(
    gradeQuestionResponse(
      baseQuestion({ type: 'multiple_mcq', correctAnswer: ['A', 'C'] }),
      ['A'],
      true
    ),
    { status: 'incorrect', awardedMarks: -1 }
  );

  // True/False
  assert.deepEqual(
    gradeQuestionResponse(baseQuestion({ type: 'true_false', correctAnswer: 'True' }), 'true', true),
    { status: 'correct', awardedMarks: 4 }
  );

  // Fill in the blank (supports pipe-separated synonyms)
  assert.deepEqual(
    gradeQuestionResponse(
      baseQuestion({ type: 'fill_blank', correctAnswer: 'Newton|N' }),
      'newton',
      true
    ),
    { status: 'correct', awardedMarks: 4 }
  );

  // Numerical with tolerance
  assert.deepEqual(
    gradeQuestionResponse(
      baseQuestion({ type: 'numerical', correctAnswer: { value: 9.81, tolerance: 0.05 } }),
      '9.83',
      true
    ),
    { status: 'correct', awardedMarks: 4 }
  );
  assert.deepEqual(
    gradeQuestionResponse(
      baseQuestion({ type: 'numerical', correctAnswer: { value: 9.81, tolerance: 0.05 } }),
      '10.2',
      false
    ),
    { status: 'incorrect', awardedMarks: 0 }
  );

  // Match the following
  assert.deepEqual(
    gradeQuestionResponse(
      baseQuestion({
        type: 'match_following',
        correctAnswer: { Force: 'Newton', Energy: 'Joule' },
      }),
      { Force: 'Newton', Energy: 'Joule' },
      true
    ),
    { status: 'correct', awardedMarks: 4 }
  );

  // Image MCQ
  assert.deepEqual(
    gradeQuestionResponse(baseQuestion({ type: 'image_mcq', correctAnswer: 'Prism' }), 'Prism', true),
    { status: 'correct', awardedMarks: 4 }
  );
});

test('computes complete exam result with subject and chapter breakdowns', () => {
  const questions: Question[] = [
    baseQuestion({ id: 'q1', subjectId: 'phy', subjectName: 'Physics', chapterId: 'ch1', chapterName: 'Optics', marks: 4, negativeMarks: 1, correctAnswer: 'A' }),
    baseQuestion({ id: 'q2', subjectId: 'phy', subjectName: 'Physics', chapterId: 'ch1', chapterName: 'Optics', marks: 4, negativeMarks: 1, correctAnswer: 'B' }),
    baseQuestion({ id: 'q3', subjectId: 'chem', subjectName: 'Chemistry', chapterId: 'ch2', chapterName: 'Bonding', marks: 4, negativeMarks: 1, correctAnswer: 'C' }),
  ];

  const result = computeExamResult(
    questions,
    {
      q1: { answer: 'A' },
      q2: { answer: 'D' },
    },
    { negativeMarkingEnabled: true, passingPercentage: 20 }
  );

  assert.equal(result.totalMarks, 12);
  assert.equal(result.obtainedMarks, 3);
  assert.equal(result.correctCount, 1);
  assert.equal(result.incorrectCount, 1);
  assert.equal(result.unattemptedCount, 1);
  assert.equal(result.accuracy, 50);
  assert.equal(result.percentage, 25);
  assert.equal(result.passed, true);
  assert.equal(result.subjectBreakdown.length, 2);
});

test('seeded shuffle is deterministic for a given attempt seed', () => {
  const items = [1, 2, 3, 4, 5, 6];
  const s1 = shuffleWithSeed(items, 'attempt-42');
  const s2 = shuffleWithSeed(items, 'attempt-42');
  const s3 = shuffleWithSeed(items, 'attempt-99');
  assert.deepEqual(s1, s2);
  assert.notDeepEqual(s1, s3);
});

test('anti-cheat violation escalation triggers auto_submit at threshold', () => {
  assert.equal(calculateViolationAction(0, 3, true), 'ok');
  assert.equal(calculateViolationAction(2, 3, true), 'warn');
  assert.equal(calculateViolationAction(3, 3, true), 'auto_submit');
  assert.equal(calculateViolationAction(5, 3, false), 'warn');
});

test('bulk CSV/Excel row validator separates valid rows from malformed rows', () => {
  const { valid, errors } = validateBulkQuestionRows([
    {
      type: 'single_mcq',
      difficulty: 'olympiad',
      prompt: 'What is the SI unit of magnetic flux?',
      options: 'Tesla|Weber|Henry|Gauss',
      correctAnswer: 'Weber',
      marks: 4,
      negativeMarks: 1,
      subject: 'Physics',
      class: 'Class 12',
    },
    {
      type: 'single_mcq',
      difficulty: 'medium',
      prompt: 'Missing options test',
      options: 'OnlyOne',
      correctAnswer: 'OnlyOne',
    },
    {
      type: 'numerical',
      difficulty: 'hard',
      prompt: 'Find acceleration due to gravity on Earth (m/s^2)',
      correctAnswer: 'not-a-number',
    },
  ]);

  assert.equal(valid.length, 1);
  assert.equal(errors.length, 2);
  assert.equal(errors[0].rowNumber, 3);
  assert.equal(errors[1].rowNumber, 4);
});
