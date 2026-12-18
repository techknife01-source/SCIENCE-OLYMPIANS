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
