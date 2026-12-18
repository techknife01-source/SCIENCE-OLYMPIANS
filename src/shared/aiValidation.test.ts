import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateGeminiCostUsd,
  estimateTokensFromText,
  parseJsonLenient,
  validateGeneratedMcqs,
} from './aiValidation';

test('validateGeneratedMcqs accepts valid 4-option MCQs and normalizes letter/case answers', () => {
  const input = [
    {
      prompt: 'What is the SI unit of magnetic flux density?',
      formula: '$$B = \\frac{\\Phi}{A}$$',
      options: ['Weber', 'Tesla', 'Henry', 'Gauss'],
      correctAnswer: 'tesla',
      explanation: 'Magnetic flux density B is measured in Tesla (Wb/m^2).',
      marks: 4,
      negativeMarks: 1,
      difficulty: 'medium',
    },
    {
      prompt: 'Which lens always forms a virtual, erect, and diminished image?',
      options: ['Convex lens', 'Concave lens', 'Biconvex lens', 'Cylindrical lens'],
      correctAnswer: 'B',
      explanation: 'A diverging concave lens forms a diminished virtual image for real objects.',
      marks: 4,
      difficulty: 'easy',
    },
  ];

  const { valid, rejectedCount } = validateGeneratedMcqs(input);
  assert.equal(rejectedCount, 0);
  assert.equal(valid.length, 2);
  assert.equal(valid[0].correctAnswer, 'Tesla');
  assert.equal(valid[1].correctAnswer, 'Concave lens');
  assert.ok(valid[0].tempId.startsWith('ai_q_'));
});

test('validateGeneratedMcqs rejects malformed MCQs (duplicate options, missing answer match, short explanation)', () => {
  const input = [
    {
      prompt: 'Short?',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 'A',
      explanation: 'Valid explanation text here.',
    },
    {
      prompt: 'Duplicate option check for sound waves in vacuum:',
      options: ['Zero', 'Zero', '340 m/s', '3e8 m/s'],
      correctAnswer: 'Zero',
      explanation: 'Sound cannot travel in vacuum.',
    },
    {
      prompt: 'Mismatched answer key question for projectile motion:',
      options: ['10 m', '20 m', '30 m', '40 m'],
      correctAnswer: '50 m',
      explanation: 'Computed from kinematic equations.',
    },
    {
      prompt: 'Missing explanation question on Newton second law:',
      options: ['1 N', '2 N', '5 N', '10 N'],
      correctAnswer: '10 N',
      explanation: 'Short',
    },
  ];

  const { valid, rejectedCount, reasons } = validateGeneratedMcqs(input);
  assert.equal(valid.length, 0);
  assert.equal(rejectedCount, 4);
  assert.equal(reasons.length, 4);
});

test('parseJsonLenient strips markdown JSON code fences cleanly', () => {
  const fenced = '```json\n{"questions": [{"prompt": "Hello world"}]}\n```';
  const parsed = parseJsonLenient<{ questions: Array<{ prompt: string }> }>(fenced);
  assert.equal(parsed.questions[0].prompt, 'Hello world');
});

test('estimateGeminiCostUsd and estimateTokensFromText compute deterministic positive estimates', () => {
  assert.equal(estimateGeminiCostUsd(0, 0), 0);
  const cost = estimateGeminiCostUsd(1000, 2000);
  assert.equal(cost, 0.00135);
  assert.equal(estimateTokensFromText('12345678'), 2);
});
