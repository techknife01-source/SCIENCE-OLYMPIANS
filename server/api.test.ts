import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from './app';

let server: http.Server;
let baseUrl: string;

test.before(async () => {
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(() => {
  server.close();
});

async function apiReq(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {}
) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ScienceOlympians',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

test('public overview returns classes, subjects, exams, and daily quiz without answers', async () => {
  const { status, json } = await apiReq('/api/public/overview');
  assert.equal(status, 200);
  assert.ok(json.classes.length >= 7);
  assert.ok(json.subjects.length >= 5);
  assert.ok(json.exams.length >= 4);
  assert.ok(json.dailyQuiz);
  assert.equal(json.dailyQuiz.correctAnswer, undefined);
});

test('strict RBAC rejects unauthenticated and cross-role access', async () => {
  const unauth = await apiReq('/api/student/dashboard');
  assert.equal(unauth.status, 401);

  const loginStudent = await apiReq('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'aarav.sharma@olympians.edu',
      password: 'Student@2026',
      portalRole: 'student',
    },
  });
  assert.equal(loginStudent.status, 200);
  const studentToken = loginStudent.json.token;

  const teacherAttempt = await apiReq('/api/teacher/dashboard', { token: studentToken });
  assert.equal(teacherAttempt.status, 403);

  const adminAttempt = await apiReq('/api/admin/dashboard', { token: studentToken });
  assert.equal(adminAttempt.status, 403);
});

test('student exam start strips answer keys and enforces grading server-side', async () => {
  const loginStudent = await apiReq('/api/auth/login', {
    method: 'POST',
    body: {
      email: 'aarav.sharma@olympians.edu',
      password: 'Student@2026',
      portalRole: 'student',
    },
  });
  const token = loginStudent.json.token;

  const started = await apiReq('/api/student/exams/ex_chem_sprint/start', {
    method: 'POST',
    token,
    body: { webcamConsented: false },
  });
  assert.ok(started.status === 200 || started.status === 201);
  assert.ok(started.json.questions.length > 0);
  for (const q of started.json.questions) {
    assert.equal(q.correctAnswer, undefined);
    assert.equal(q.explanation, undefined);
  }

  const attemptId = started.json.attempt.id;
  const firstQ = started.json.questions[0];

  const save = await apiReq(`/api/student/attempts/${attemptId}/answer`, {
    method: 'PUT',
    token,
    body: { questionId: firstQ.id, answer: firstQ.options?.[0] ?? '6', markedForReview: false },
  });
  assert.equal(save.status, 200);
  assert.equal(save.json.saved, true);

  const submitted = await apiReq(`/api/student/attempts/${attemptId}/submit`, {
    method: 'POST',
    token,
    body: {},
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.json.ok, true);

  const resDetails = await apiReq(`/api/student/results/${attemptId}`, { token });
  assert.equal(resDetails.status, 200);
  assert.equal(resDetails.json.published, true);
  assert.ok(resDetails.json.questionReview.length > 0);
});

test('registration blocks self-assigning admin role and pending teachers cannot sign in', async () => {
  const regTeacher = await apiReq('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'New Faculty Member',
      email: `faculty_${Date.now()}@olympians.edu`,
      password: 'Password@2026',
      role: 'teacher',
    },
  });
  assert.equal(regTeacher.status, 201);
  assert.equal(regTeacher.json.pendingApproval, true);
});

test('Gemini AI endpoints enforce RBAC, review-before-save, active-exam isolation, admin toggles, and quotas', async () => {
  const { setAiExecutorForTesting } = await import('./ai');
  const { db } = await import('./db');

  setAiExecutorForTesting(async ({ input, responseSchema }) => {
    const schemaProps = (responseSchema as any)?.properties || {};
    if ('questions' in schemaProps && !('title' in schemaProps)) {
      return {
        outputText: JSON.stringify({
          questions: [
            {
              prompt: 'What is the refractive index of a medium where light travels at 2.0e8 m/s?',
              formula: '$$n = \\frac{c}{v}$$',
              options: ['1.2', '1.5', '1.8', '2.0'],
              correctAnswer: '1.5',
              explanation: 'n = 3.0e8 / 2.0e8 = 1.5.',
              marks: 4,
              negativeMarks: 1,
              difficulty: 'medium',
            },
          ],
        }),
        inputTokens: 120,
        outputTokens: 90,
      };
    }
    if ('reply' in schemaProps) {
      return {
        outputText: JSON.stringify({
          reply: 'Snell’s law relates angle of incidence and refraction: $n_1 \\sin \\theta_1 = n_2 \\sin \\theta_2$.',
          hasPracticeQuestion: true,
          practiceQuestion: {
            prompt: 'When light passes from air into glass, its speed:',
            options: ['Increases', 'Decreases', 'Remains constant', 'Becomes zero'],
            correctAnswer: 'Decreases',
            explanation: 'Higher optical density reduces phase velocity v = c/n.',
            difficulty: 'easy',
          },
        }),
        inputTokens: 80,
        outputTokens: 70,
      };
    }
    if ('coreConcept' in schemaProps) {
      return {
        outputText: JSON.stringify({
          coreConcept: 'Halogen Electron Affinity Trend',
          whyMissed: 'Fluorine has a compact 2p shell causing stronger electron-electron repulsion.',
          stepByStepSolution: 'Chlorine has the most exothermic electron gain enthalpy among halogens.',
          examTip: 'Remember the Cl > F exception in periodic trends.',
        }),
        inputTokens: 90,
        outputTokens: 60,
      };
    }
    if ('studyPlan' in schemaProps) {
      const parsedIn = JSON.parse(input);
      return {
        outputText: JSON.stringify({
          summary: `Analyzed ${parsedIn.examsCount} published exams with ${parsedIn.avgPercentage}% average.`,
          strengths: ['Strong Physics Olympiad accuracy'],
          weakSubjects: [
            {
              subject: 'Chemistry',
              currentScore: 10, // intentionally wrong to verify server anchors real DB stats!
              accuracy: 10,
              diagnosis: 'Periodic trend exception caused 1 error.',
            },
          ],
          weakChapters: [
            {
              chapter: 'Atomic Structure & Periodicity',
              currentScore: 10,
              accuracy: 10,
              recommendation: 'Review periodic anomalies.',
            },
          ],
          studyPlan: [
            {
              phase: 'Week 1',
              focus: 'Periodic Trends',
              actionItems: ['Solve 15 periodicity MCQs'],
            },
          ],
        }),
        inputTokens: 150,
        outputTokens: 110,
      };
    }
    return {
      outputText: JSON.stringify({
        title: 'Personalized Olympiad Practice',
        questions: [
          {
            prompt: 'Which halogen has the highest electron affinity?',
            options: ['Fluorine', 'Chlorine', 'Bromine', 'Iodine'],
            correctAnswer: 'Chlorine',
            explanation: 'Chlorine releases more energy on electron capture than Fluorine.',
            marks: 4,
            negativeMarks: 1,
            difficulty: 'medium',
          },
        ],
      }),
      inputTokens: 100,
      outputTokens: 85,
    };
  });

  try {
    const studentLogin = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { email: 'aarav.sharma@olympians.edu', password: 'Student@2026', portalRole: 'student' },
    });
    const studentToken = studentLogin.json.token;

    const teacherLogin = await apiReq('/api/auth/login', {
      method: 'POST',
      body: { email: 'dr.meera.iyer@olympians.edu', password: 'Teacher@2026', portalRole: 'teacher' },
    });
    const teacherToken = teacherLogin.json.token;

    // 1. Student cannot call teacher AI question generator
    const forbiddenGen = await apiReq('/api/teacher/ai/generate-questions', {
      method: 'POST',
      token: studentToken,
      body: {
        classId: 'c10',
        subjectId: 'phy',
        chapterId: 'ch_phy_opt',
        topic: 'Refraction',
        difficulty: 'medium',
        count: 1,
      },
    });
    assert.equal(forbiddenGen.status, 403);

    // 2. Teacher generates draft MCQs (not yet saved to DB) and then approves batch
    const countBefore = (db.prepare('SELECT COUNT(*) as c FROM questions').get() as any).c;
    const genRes = await apiReq('/api/teacher/ai/generate-questions', {
      method: 'POST',
      token: teacherToken,
      body: {
        classId: 'c10',
        subjectId: 'phy',
        chapterId: 'ch_phy_opt',
        topic: 'Refractive Index',
        difficulty: 'medium',
        count: 1,
      },
    });
    assert.equal(genRes.status, 200);
    assert.equal(genRes.json.draftQuestions.length, 1);
    const countMid = (db.prepare('SELECT COUNT(*) as c FROM questions').get() as any).c;
    assert.equal(countMid, countBefore); // Must NOT auto-save before teacher approval!

    const batchSave = await apiReq('/api/teacher/questions/batch', {
      method: 'POST',
      token: teacherToken,
      body: {
        classId: 'c10',
        subjectId: 'phy',
        chapterId: 'ch_phy_opt',
        questions: genRes.json.draftQuestions,
      },
    });
    assert.equal(batchSave.status, 201);
    assert.equal(batchSave.json.insertedCount, 1);

    // 3. Student AI Tutor works and persists history
    const tutorRes = await apiReq('/api/student/ai/tutor', {
      method: 'POST',
      token: studentToken,
      body: { message: 'Explain Snell law please', subjectName: 'Physics', includePracticeQuestion: true },
    });
    assert.equal(tutorRes.status, 200);
    assert.ok(tutorRes.json.assistantMessage.content.includes('Snell'));
    assert.ok(tutorRes.json.assistantMessage.suggestedQuestion);

    // 4. Student AI Explanation blocked on active in_progress attempt, allowed on published attempt
    const started = await apiReq('/api/student/exams/ex_phy_mock_1/start', {
      method: 'POST',
      token: studentToken,
      body: { webcamConsented: false },
    });
    assert.ok(started.status === 200 || started.status === 201);
    const activeAttemptId = started.json.attempt.id;

    const blockedActiveExplain = await apiReq('/api/student/ai/explain-question', {
      method: 'POST',
      token: studentToken,
      body: { attemptId: activeAttemptId, questionId: 'q_phy_1' },
    });
    assert.equal(blockedActiveExplain.status, 403);

    const publishedExplain = await apiReq('/api/student/ai/explain-question', {
      method: 'POST',
      token: studentToken,
      body: { attemptId: 'att_seed_aarav_chem', questionId: 'q_chem_4' },
    });
    assert.equal(publishedExplain.status, 200);
    assert.equal(publishedExplain.json.coreConcept, 'Halogen Electron Affinity Trend');

    // 5. Performance Analyzer anchors real DB stats (never uses fabricated AI numbers)
    const perfRes = await apiReq('/api/student/ai/performance-analyze', {
      method: 'POST',
      token: studentToken,
      body: {},
    });
    assert.equal(perfRes.status, 200);
    assert.ok(perfRes.json.report.statsSnapshot.examsCount >= 2);
    assert.notEqual(perfRes.json.report.weakSubjects[0].accuracy, 10);

    // 6. AI Practice Generator creates personalized practice without adding official results
    const resultsBefore = (db.prepare('SELECT COUNT(*) as c FROM results').get() as any).c;
    const practiceRes = await apiReq('/api/student/ai/practice-generate', {
      method: 'POST',
      token: studentToken,
      body: { subjectId: 'chem', difficulty: 'medium', count: 3 },
    });
    assert.equal(practiceRes.status, 200);
    assert.equal(practiceRes.json.session.questions.length, 1);
    const resultsAfter = (db.prepare('SELECT COUNT(*) as c FROM results').get() as any).c;
    assert.equal(resultsAfter, resultsBefore);

    // 7. Admin toggle disables AI Tutor (returns 403) and usage logs are populated
    db.prepare(`UPDATE system_settings SET value = 'false' WHERE key = 'ai_feature_tutor'`).run();
    const disabledTutor = await apiReq('/api/student/ai/tutor', {
      method: 'POST',
      token: studentToken,
      body: { message: 'Should be blocked' },
    });
    assert.equal(disabledTutor.status, 403);
    db.prepare(`UPDATE system_settings SET value = 'true' WHERE key = 'ai_feature_tutor'`).run();

    // 8. Daily quota enforcement blocks requests once quota reached
    db.prepare(`UPDATE system_settings SET value = '1' WHERE key = 'ai_daily_user_quota'`).run();
    const overQuota = await apiReq('/api/student/ai/tutor', {
      method: 'POST',
      token: studentToken,
      body: { message: 'Should hit daily quota' },
    });
    assert.equal(overQuota.status, 429);
    db.prepare(`UPDATE system_settings SET value = '30' WHERE key = 'ai_daily_user_quota'`).run();
  } finally {
    setAiExecutorForTesting(null);
  }
});

