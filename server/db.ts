import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth';
import { computeExamResult } from '../src/shared/examEngine';
import type { Question } from '../src/shared/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'science_olympians.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initializeSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      grade_level INTEGER NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS chapters (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      name TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_chapters_subject_class ON chapters(subject_id, class_id);

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
      class_id TEXT REFERENCES classes(id) ON DELETE SET NULL,
      school_name TEXT DEFAULT '',
      qualification TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);

    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      prompt TEXT NOT NULL,
      formula TEXT,
      image_url TEXT,
      options_json TEXT NOT NULL DEFAULT '[]',
      match_pairs_json TEXT NOT NULL DEFAULT '[]',
      correct_answer_json TEXT NOT NULL,
      explanation TEXT NOT NULL DEFAULT '',
      marks REAL NOT NULL DEFAULT 4,
      negative_marks REAL NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_questions_taxonomy ON questions(class_id, subject_id, chapter_id);

    CREATE TABLE IF NOT EXISTS examinations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
      mode TEXT NOT NULL CHECK (mode IN ('practice', 'scheduled')),
      access_tier TEXT NOT NULL DEFAULT 'free' CHECK (access_tier IN ('free', 'premium')),
      duration_minutes INTEGER NOT NULL,
      total_marks REAL NOT NULL DEFAULT 0,
      passing_percentage REAL NOT NULL DEFAULT 40,
      negative_marking_enabled INTEGER NOT NULL DEFAULT 1,
      difficulty TEXT NOT NULL DEFAULT 'medium',
      max_attempts INTEGER NOT NULL DEFAULT 1,
      randomize_questions INTEGER NOT NULL DEFAULT 1,
      randomize_options INTEGER NOT NULL DEFAULT 1,
      require_fullscreen INTEGER NOT NULL DEFAULT 1,
      max_violations INTEGER NOT NULL DEFAULT 3,
      auto_submit_on_violation INTEGER NOT NULL DEFAULT 1,
      allow_webcam_proctoring INTEGER NOT NULL DEFAULT 1,
      result_publish_mode TEXT NOT NULL DEFAULT 'immediate' CHECK (result_publish_mode IN ('immediate', 'manual')),
      results_published INTEGER NOT NULL DEFAULT 1,
      start_time TEXT,
      end_time TEXT,
      instructions TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_exams_class_mode ON examinations(class_id, mode);

    CREATE TABLE IF NOT EXISTS exam_questions (
      exam_id TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (exam_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS exam_assignments (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
      class_id TEXT REFERENCES classes(id) ON DELETE CASCADE,
      student_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_attempts (
      id TEXT PRIMARY KEY,
      exam_id TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'invalidated')),
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      submitted_at TEXT,
      responses_json TEXT NOT NULL DEFAULT '{}',
      question_order_json TEXT NOT NULL DEFAULT '[]',
      violation_count INTEGER NOT NULL DEFAULT 0,
      webcam_consented INTEGER NOT NULL DEFAULT 0,
      review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'cleared', 'invalidated')),
      review_notes TEXT DEFAULT '',
      seed TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_attempts_exam_student ON exam_attempts(exam_id, student_id, status);

    CREATE TABLE IF NOT EXISTS results (
      id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
      exam_id TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      total_marks REAL NOT NULL,
      obtained_marks REAL NOT NULL,
      percentage REAL NOT NULL,
      correct_count INTEGER NOT NULL,
      incorrect_count INTEGER NOT NULL,
      unattempted_count INTEGER NOT NULL,
      accuracy REAL NOT NULL,
      time_spent_seconds INTEGER NOT NULL,
      passed INTEGER NOT NULL,
      subject_breakdown_json TEXT NOT NULL DEFAULT '[]',
      chapter_breakdown_json TEXT NOT NULL DEFAULT '[]',
      per_question_status_json TEXT NOT NULL DEFAULT '{}',
      submitted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_results_exam_pct ON results(exam_id, percentage DESC);
    CREATE INDEX IF NOT EXISTS idx_results_student ON results(student_id, submitted_at DESC);

    CREATE TABLE IF NOT EXISTS security_events (
      id TEXT PRIMARY KEY,
      attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
      exam_id TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_security_events_attempt ON security_events(attempt_id, created_at);

    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('exam', 'result', 'scholarship', 'general')),
      content TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS study_materials (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      material_type TEXT NOT NULL CHECK (material_type IN ('pdf', 'video', 'notes')),
      access_tier TEXT NOT NULL DEFAULT 'free' CHECK (access_tier IN ('free', 'premium')),
      resource_url TEXT NOT NULL,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      exam_id TEXT NOT NULL REFERENCES examinations(id) ON DELETE CASCADE,
      attempt_id TEXT NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
      score_percentage REAL NOT NULL,
      rank INTEGER NOT NULL DEFAULT 1,
      verification_code TEXT NOT NULL UNIQUE,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_email TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS daily_quiz (
      id TEXT PRIMARY KEY,
      subject TEXT NOT NULL,
      prompt TEXT NOT NULL,
      formula TEXT,
      options_json TEXT NOT NULL,
      correct_answer TEXT NOT NULL,
      explanation TEXT NOT NULL,
      active_date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_email TEXT NOT NULL,
      user_role TEXT NOT NULL,
      feature TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('success', 'error', 'blocked')),
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created ON ai_usage_logs(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_tutor_messages (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_name TEXT,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      suggested_question_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_tutor_student_created ON ai_tutor_messages(student_id, created_at ASC);
  `);

  const now = new Date().toISOString();
  const insertDefaultSetting = db.prepare(
    `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)`
  );
  insertDefaultSetting.run('ai_feature_question_gen', 'true', now);
  insertDefaultSetting.run('ai_feature_tutor', 'true', now);
  insertDefaultSetting.run('ai_feature_explanation', 'true', now);
  insertDefaultSetting.run('ai_feature_analyzer', 'true', now);
  insertDefaultSetting.run('ai_feature_practice', 'true', now);
  insertDefaultSetting.run('ai_daily_user_quota', '30', now);
}

export function logAudit(params: {
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: string;
  ipAddress?: string;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (id, actor_id, actor_email, actor_role, action, target_type, target_id, details, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud_${crypto.randomUUID().slice(0, 12)}`,
    params.actorId ?? null,
    params.actorEmail ?? null,
    params.actorRole ?? null,
    params.action,
    params.targetType,
    params.targetId ?? null,
    params.details ?? '',
    params.ipAddress ?? 'server',
    new Date().toISOString()
  );
}

export function seedDatabaseIfEmpty(): void {
  initializeSchema();

  const existingClasses = db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number };
  if (existingClasses.c > 0) {
    return;
  }

  const now = new Date().toISOString();
  const inTwoDays = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
  const inTenDays = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // 1. Classes 6 to 12
  const classList = [
    { id: 'c6', name: 'Class 6', grade: 6 },
    { id: 'c7', name: 'Class 7', grade: 7 },
    { id: 'c8', name: 'Class 8', grade: 8 },
    { id: 'c9', name: 'Class 9', grade: 9 },
    { id: 'c10', name: 'Class 10', grade: 10 },
    { id: 'c11', name: 'Class 11', grade: 11 },
    { id: 'c12', name: 'Class 12', grade: 12 },
  ];
  const insertClass = db.prepare('INSERT INTO classes (id, name, grade_level) VALUES (?, ?, ?)');
  for (const c of classList) insertClass.run(c.id, c.name, c.grade);

  // 2. Subjects
  const subjectList = [
    { id: 'phy', name: 'Physics', code: 'PHY', description: 'Classical mechanics, ray optics, electromagnetism, and thermodynamics.' },
    { id: 'chem', name: 'Chemistry', code: 'CHM', description: 'Atomic structure, chemical bonding, stoichiometry, and equilibrium.' },
    { id: 'bio', name: 'Biology', code: 'BIO', description: 'Cell ultrastructure, molecular genetics, and human & plant physiology.' },
    { id: 'math', name: 'Mathematics', code: 'MTH', description: 'Number theory, combinatorics, Euclidean geometry, and algebra.' },
    { id: 'astro', name: 'Astronomy & Space', code: 'AST', description: 'Orbital mechanics, stellar spectroscopy, and astrophysics.' },
  ];
  const insertSubject = db.prepare('INSERT INTO subjects (id, name, code, description) VALUES (?, ?, ?, ?)');
  for (const s of subjectList) insertSubject.run(s.id, s.name, s.code, s.description);

  // 3. Chapters
  const chapterList = [
    { id: 'ch_phy_kin', subjectId: 'phy', classId: 'c10', name: 'Kinematics & Laws of Motion' },
    { id: 'ch_phy_opt', subjectId: 'phy', classId: 'c10', name: 'Ray Optics & Prisms' },
    { id: 'ch_phy_elec', subjectId: 'phy', classId: 'c10', name: 'Current Electricity & Circuits' },
    { id: 'ch_chem_atom', subjectId: 'chem', classId: 'c10', name: 'Atomic Structure & Periodicity' },
    { id: 'ch_chem_bond', subjectId: 'chem', classId: 'c10', name: 'Chemical Bonding & Stoichiometry' },
    { id: 'ch_chem_thermo', subjectId: 'chem', classId: 'c11', name: 'Chemical Thermodynamics' },
    { id: 'ch_bio_cell', subjectId: 'bio', classId: 'c10', name: 'Cell Biology & Microscopy' },
    { id: 'ch_bio_gen', subjectId: 'bio', classId: 'c10', name: 'Heredity & Molecular Genetics' },
    { id: 'ch_math_num', subjectId: 'math', classId: 'c10', name: 'Number Theory & Polynomials' },
    { id: 'ch_astro_orb', subjectId: 'astro', classId: 'c10', name: 'Keplerian Orbits & Gravitation' },
    { id: 'ch_phy_8', subjectId: 'phy', classId: 'c8', name: 'Force, Pressure & Light' },
    { id: 'ch_bio_8', subjectId: 'bio', classId: 'c8', name: 'Microorganisms & Cell Structure' },
  ];
  const insertChapter = db.prepare('INSERT INTO chapters (id, subject_id, class_id, name) VALUES (?, ?, ?, ?)');
  for (const ch of chapterList) insertChapter.run(ch.id, ch.subjectId, ch.classId, ch.name);

  // 4. Default system settings
  const insertSetting = db.prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)');
  insertSetting.run('platform_name', 'Science Olympians', now);
  insertSetting.run('allow_student_registration', 'true', now);
  insertSetting.run('allow_teacher_registration', 'true', now);
  insertSetting.run('default_max_violations', '3', now);
  insertSetting.run('announcement_banner', 'National Science Olympiad Mock Series 2026 registrations are now open for Classes 6–12.', now);

  // 5. Non-admin sample accounts (only seeded in dev mode or as initial faculty/student dataset)
  // NOTE: No default administrator account is ever seeded! Admin must be claimed via first-run setup or env secret.
  const isDev = process.env.NODE_ENV !== 'production';
  const teacherId = 'usr_teacher_meera';
  const studentAaravId = 'usr_student_aarav';
  const studentDiyaId = 'usr_student_diya';
  const studentRohanId = 'usr_student_rohan';

  const insertUser = db.prepare(
    `INSERT INTO users (id, name, email, password_hash, role, status, class_id, school_name, qualification, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Teacher account (dev demo credential in dev mode; unreachable random hash in prod)
  const teacherPass = isDev ? 'Teacher@2026' : crypto.randomBytes(24).toString('hex');
  insertUser.run(
    teacherId,
    'Dr. Meera Iyer',
    'dr.meera.iyer@olympians.edu',
    hashPassword(teacherPass),
    'teacher',
    'active',
    null,
    'National Olympiad Academic Council',
    'Ph.D. Physics (IISc Bengaluru)',
    now
  );

  // Pending teacher application for Admin approval workflow
  insertUser.run(
    'usr_teacher_pending',
    'Prof. Vikramaditya Rao',
    'vikram.rao@olympians.edu',
    hashPassword(isDev ? 'Faculty@2026' : crypto.randomBytes(24).toString('hex')),
    'teacher',
    'pending',
    null,
    'Delhi Public Science Academy',
    'M.Sc. Organic Chemistry',
    now
  );

  // Demo student & peer leaderboard students
  const studentPass = isDev ? 'Student@2026' : crypto.randomBytes(24).toString('hex');
  insertUser.run(
    studentAaravId,
    'Aarav Sharma',
    'aarav.sharma@olympians.edu',
    hashPassword(studentPass),
    'student',
    'active',
    'c10',
    'St. Xavier Collegiate School',
    '',
    now
  );
  insertUser.run(
    studentDiyaId,
    'Diya Nair',
    'diya.nair@olympians.edu',
    hashPassword(crypto.randomBytes(24).toString('hex')),
    'student',
    'active',
    'c10',
    'Kendriya Vidyalaya Science Wing',
    '',
    now
  );
  insertUser.run(
    studentRohanId,
    'Rohan Kulkarni',
    'rohan.kulkarni@olympians.edu',
    hashPassword(crypto.randomBytes(24).toString('hex')),
    'student',
    'active',
    'c10',
    'Fergusson Junior Science College',
    '',
    now
  );

  // 6. Comprehensive Question Bank spanning all 7 question types
  const seedQuestions: Array<Omit<Question, 'createdAt' | 'className' | 'subjectName' | 'chapterName'>> = [
    {
      id: 'q_phy_1',
      classId: 'c10',
      subjectId: 'phy',
      chapterId: 'ch_phy_opt',
      type: 'image_mcq',
      difficulty: 'medium',
      prompt: 'A monochromatic light beam enters an equilateral glass prism (n = 1.5) at minimum deviation. Which color bends most strongly toward the base of the prism?',
      formula: '$$n(\\lambda) = A + \\frac{B}{\\lambda^2}$$',
      imageUrl: '/src/assets/images/course_physics_optics_1797582296283.jpg',
      options: ['Violet light (shortest wavelength)', 'Red light (longest wavelength)', 'Yellow sodium D-line', 'Green mercury line'],
      correctAnswer: 'Violet light (shortest wavelength)',
      explanation: 'By Cauchy dispersion relation, refractive index n increases as wavelength decreases. Violet has the shortest visible wavelength and experiences maximum deviation.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_phy_2',
      classId: 'c10',
      subjectId: 'phy',
      chapterId: 'ch_phy_kin',
      type: 'numerical',
      difficulty: 'hard',
      prompt: 'A projectile is launched from ground level with speed 20 m/s at an angle of 30 degrees above horizontal. Taking g = 10 m/s^2, calculate its maximum height in meters.',
      formula: '$$H_{\\max} = \\frac{u^2 \\sin^2 \\theta}{2g}$$',
      imageUrl: null,
      options: [],
      correctAnswer: { value: 5, tolerance: 0.05 },
      explanation: 'H = (20^2 * sin^2(30)) / (2 * 10) = (400 * 0.25) / 20 = 5 m.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_phy_3',
      classId: 'c10',
      subjectId: 'phy',
      chapterId: 'ch_phy_elec',
      type: 'multiple_mcq',
      difficulty: 'olympiad',
      prompt: 'Two resistors of 6 ohm and 12 ohm are connected in parallel across a 12 V ideal battery. Select ALL true statements:',
      formula: '$$\\frac{1}{R_{\\text{eq}}} = \\frac{1}{R_1} + \\frac{1}{R_2}$$',
      imageUrl: null,
      options: [
        'Equivalent resistance is 4 ohm',
        'Total current drawn from the battery is 3 A',
        'Current through the 6 ohm resistor is 1 A',
        'Power dissipated in the 12 ohm resistor is 12 W',
      ],
      correctAnswer: [
        'Equivalent resistance is 4 ohm',
        'Total current drawn from the battery is 3 A',
        'Power dissipated in the 12 ohm resistor is 12 W',
      ],
      explanation: 'R_eq = (6*12)/(6+12) = 4 ohm; I_total = 12/4 = 3 A; I_6 = 12/6 = 2 A (so option 3 is false); P_12 = 12^2/12 = 12 W.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_phy_4',
      classId: 'c10',
      subjectId: 'phy',
      chapterId: 'ch_phy_kin',
      type: 'true_false',
      difficulty: 'easy',
      prompt: 'In uniform circular motion, the net acceleration vector always points radially inward toward the center of curvature.',
      formula: '$$a_c = \\frac{v^2}{r}$$',
      imageUrl: null,
      options: ['True', 'False'],
      correctAnswer: 'True',
      explanation: 'Since speed is constant in uniform circular motion, tangential acceleration is zero and only centripetal acceleration remains.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_phy_5',
      classId: 'c10',
      subjectId: 'phy',
      chapterId: 'ch_phy_opt',
      type: 'fill_blank',
      difficulty: 'medium',
      prompt: 'The SI unit of optical power of a lens with focal length 1 meter is the ________.',
      formula: '$$P = \\frac{1}{f\\text{ (m)}}$$',
      imageUrl: null,
      options: [],
      correctAnswer: 'dioptre|diopter|D',
      explanation: 'Optical power P = 1/f(m) is measured in dioptres (D).',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_phy_6',
      classId: 'c10',
      subjectId: 'phy',
      chapterId: 'ch_phy_elec',
      type: 'match_following',
      difficulty: 'medium',
      prompt: 'Match each physical quantity in Column A with its correct SI unit in Column B.',
      formula: null,
      imageUrl: null,
      options: ['Coulomb', 'Volt', 'Tesla', 'Weber'],
      matchPairs: [
        { left: 'Electric Charge', right: 'Coulomb' },
        { left: 'Electric Potential', right: 'Volt' },
        { left: 'Magnetic Flux Density', right: 'Tesla' },
        { left: 'Magnetic Flux', right: 'Weber' },
      ],
      correctAnswer: {
        'Electric Charge': 'Coulomb',
        'Electric Potential': 'Volt',
        'Magnetic Flux Density': 'Tesla',
        'Magnetic Flux': 'Weber',
      },
      explanation: 'Charge is measured in Coulombs (C), potential in Volts (V), B-field in Tesla (T), and magnetic flux in Weber (Wb).',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_chem_1',
      classId: 'c10',
      subjectId: 'chem',
      chapterId: 'ch_chem_bond',
      type: 'image_mcq',
      difficulty: 'medium',
      prompt: 'In an ionic crystal lattice (such as NaCl shown in the cubic model), what is the coordination number of each Na+ ion?',
      formula: '$$\\text{Radius Ratio } \\frac{r_+}{r_-} \\approx 0.52$$',
      imageUrl: '/src/assets/images/course_chemistry_molecular_1797582297080.jpg',
      options: ['4', '6', '8', '12'],
      correctAnswer: '6',
      explanation: 'In the rock-salt (NaCl) FCC lattice, each Na+ ion occupies an octahedral void surrounded by 6 Cl- ions.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_chem_2',
      classId: 'c10',
      subjectId: 'chem',
      chapterId: 'ch_chem_atom',
      type: 'single_mcq',
      difficulty: 'hard',
      prompt: 'Which set of quantum numbers (n, l, m_l, m_s) is physically impossible for an electron in a ground-state atom?',
      formula: '$$0 \\le l \\le n - 1, \\quad -l \\le m_l \\le +l$$',
      imageUrl: null,
      options: [
        '(3, 2, -2, +1/2)',
        '(2, 1, 0, -1/2)',
        '(3, 3, -1, +1/2)',
        '(4, 0, 0, -1/2)',
      ],
      correctAnswer: '(3, 3, -1, +1/2)',
      explanation: 'For n = 3, the azimuthal quantum number l can only take values 0, 1, or 2. Thus l = 3 is invalid.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_chem_3',
      classId: 'c10',
      subjectId: 'chem',
      chapterId: 'ch_chem_bond',
      type: 'numerical',
      difficulty: 'medium',
      prompt: 'Calculate the molarity (in mol/L) of a solution prepared by dissolving 11.7 g of NaCl (molar mass = 58.5 g/mol) in 500 mL of aqueous solution.',
      formula: '$$M = \\frac{n_{\\text{solute}}}{V_{\\text{solution (L)}}}$$',
      imageUrl: null,
      options: [],
      correctAnswer: { value: 0.4, tolerance: 0.02 },
      explanation: 'Moles of NaCl = 11.7 / 58.5 = 0.2 mol. Volume = 0.5 L. Molarity = 0.2 / 0.5 = 0.4 M.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_chem_4',
      classId: 'c10',
      subjectId: 'chem',
      chapterId: 'ch_chem_atom',
      type: 'single_mcq',
      difficulty: 'easy',
      prompt: 'Which halogen exhibits the highest electron affinity in the modern periodic table?',
      formula: null,
      imageUrl: null,
      options: ['Fluorine (F)', 'Chlorine (Cl)', 'Bromine (Br)', 'Iodine (I)'],
      correctAnswer: 'Chlorine (Cl)',
      explanation: 'Due to compact 2p electron-electron repulsion in Fluorine, Chlorine has the highest exothermic electron gain enthalpy.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_bio_1',
      classId: 'c10',
      subjectId: 'bio',
      chapterId: 'ch_bio_cell',
      type: 'image_mcq',
      difficulty: 'medium',
      prompt: 'Under a compound light microscope with 10x ocular and 40x objective lenses, what is the total linear magnification of the botanical specimen slide?',
      formula: '$$M_{\\text{total}} = M_{\\text{ocular}} \\times M_{\\text{objective}}$$',
      imageUrl: '/src/assets/images/course_biology_microscopy_1797582296299.jpg',
      options: ['50x', '400x', '100x', '4000x'],
      correctAnswer: '400x',
      explanation: 'Total magnification equals eyepiece magnification multiplied by objective magnification: 10 x 40 = 400x.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_bio_2',
      classId: 'c10',
      subjectId: 'bio',
      chapterId: 'ch_bio_gen',
      type: 'single_mcq',
      difficulty: 'hard',
      prompt: 'In a classic Mendelian dihybrid cross (RrYy x RrYy), what fraction of offspring are expected to be homozygous dominant for both traits?',
      formula: '$$P(\\text{RRYY}) = P(\\text{RR}) \\times P(\\text{YY})$$',
      imageUrl: null,
      options: ['1/16', '3/16', '9/16', '1/4'],
      correctAnswer: '1/16',
      explanation: 'P(RR) = 1/4 and P(YY) = 1/4; assuming independent assortment, P(RRYY) = (1/4)(1/4) = 1/16.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_bio_3',
      classId: 'c10',
      subjectId: 'bio',
      chapterId: 'ch_bio_cell',
      type: 'multiple_mcq',
      difficulty: 'olympiad',
      prompt: 'Which of the following organelles contain their own circular DNA and 70S ribosomes (endosymbiotic origin)? Select ALL that apply:',
      formula: null,
      imageUrl: null,
      options: ['Mitochondria', 'Chloroplasts', 'Golgi Apparatus', 'Lysosomes'],
      correctAnswer: ['Mitochondria', 'Chloroplasts'],
      explanation: 'Both mitochondria and plastids (chloroplasts) are semi-autonomous organelles with circular DNA and 70S ribosomes.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_astro_1',
      classId: 'c10',
      subjectId: 'astro',
      chapterId: 'ch_astro_orb',
      type: 'single_mcq',
      difficulty: 'olympiad',
      prompt: 'According to Kepler’s Third Law, if a planet orbits a star at 4 astronomical units (AU), what is its orbital period in Earth years?',
      formula: '$$T^2 = a^3$$',
      imageUrl: null,
      options: ['4 years', '8 years', '16 years', '64 years'],
      correctAnswer: '8 years',
      explanation: 'T^2 = a^3 = 4^3 = 64, so T = sqrt(64) = 8 Earth years.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_math_1',
      classId: 'c10',
      subjectId: 'math',
      chapterId: 'ch_math_num',
      type: 'numerical',
      difficulty: 'olympiad',
      prompt: 'Find the remainder when 2^100 is divided by 7.',
      formula: '$$2^3 \\equiv 1 \\pmod{7}$$',
      imageUrl: null,
      options: [],
      correctAnswer: { value: 2, tolerance: 0 },
      explanation: 'Since 2^3 = 8 ≡ 1 (mod 7), 2^100 = (2^3)^33 * 2 ≡ 1^33 * 2 = 2 (mod 7).',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
    {
      id: 'q_phy_8_1',
      classId: 'c8',
      subjectId: 'phy',
      chapterId: 'ch_phy_8',
      type: 'single_mcq',
      difficulty: 'easy',
      prompt: 'If a force of 50 N acts uniformly over an area of 0.5 m^2, what is the resulting pressure in Pascals?',
      formula: '$$P = \\frac{F}{A}$$',
      imageUrl: null,
      options: ['25 Pa', '50 Pa', '100 Pa', '250 Pa'],
      correctAnswer: '100 Pa',
      explanation: 'P = 50 / 0.5 = 100 N/m^2 = 100 Pa.',
      marks: 4,
      negativeMarks: 1,
      createdBy: teacherId,
    },
  ];

  const insertQ = db.prepare(
    `INSERT INTO questions (
      id, class_id, subject_id, chapter_id, type, difficulty, prompt, formula, image_url,
      options_json, match_pairs_json, correct_answer_json, explanation, marks, negative_marks, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const q of seedQuestions) {
    insertQ.run(
      q.id,
      q.classId,
      q.subjectId,
      q.chapterId,
      q.type,
      q.difficulty,
      q.prompt,
      q.formula ?? null,
      q.imageUrl ?? null,
      JSON.stringify(q.options),
      JSON.stringify(q.matchPairs ?? []),
      JSON.stringify(q.correctAnswer),
      q.explanation,
      q.marks,
      q.negativeMarks,
      q.createdBy,
      now
    );
  }

  // 7. Seed Examinations
  const insertExam = db.prepare(
    `INSERT INTO examinations (
      id, title, description, class_id, subject_id, chapter_id, mode, access_tier,
      duration_minutes, total_marks, passing_percentage, negative_marking_enabled, difficulty,
      max_attempts, randomize_questions, randomize_options, require_fullscreen, max_violations,
      auto_submit_on_violation, allow_webcam_proctoring, result_publish_mode, results_published,
      start_time, end_time, instructions, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const insertExamQ = db.prepare(
    'INSERT INTO exam_questions (exam_id, question_id, sort_order) VALUES (?, ?, ?)'
  );

  // Exam 1: Free Physics & Astronomy Mock Test (Practice, Immediate Results)
  insertExam.run(
    'ex_phy_mock_1',
    'National Physics Olympiad Mock Test I',
    'Comprehensive Olympiad-level mock covering Ray Optics, Kinematics, Circuits, and Keplerian Orbits with instant analytics.',
    'c10',
    'phy',
    null,
    'practice',
    'free',
    30,
    24,
    40,
    1,
    'hard',
    5,
    1,
    1,
    0,
    5,
    0,
    0,
    'immediate',
    1,
    yesterday,
    inTenDays,
    '1. All 6 questions carry 4 marks each.\n2. Incorrect responses deduct 1 mark.\n3. Calculators are not permitted; use g = 10 m/s^2 where specified.',
    teacherId,
    now
  );
  ['q_phy_1', 'q_phy_2', 'q_phy_3', 'q_phy_4', 'q_phy_5', 'q_phy_6'].forEach((qid, idx) =>
    insertExamQ.run('ex_phy_mock_1', qid, idx)
  );

  // Exam 2: All-India Junior Science Olympiad Qualifier (Proctored Scheduled Exam)
  insertExam.run(
    'ex_ijso_qual',
    'All-India Junior Science Olympiad Qualifier',
    'Flagship proctored interdisciplinary assessment across Physics, Chemistry, Biology, Mathematics, and Astronomy.',
    'c10',
    'phy',
    null,
    'scheduled',
    'free',
    45,
    32,
    50,
    1,
    'olympiad',
    2,
    1,
    1,
    1,
    3,
    1,
    1,
    'immediate',
    1,
    yesterday,
    inTenDays,
    '1. Fullscreen mode is mandatory for this proctored qualifier.\n2. Switching tabs, exiting fullscreen, or copying text will log a security violation.\n3. Exceeding 3 violations automatically submits your active attempt.',
    teacherId,
    now
  );
  ['q_phy_1', 'q_phy_2', 'q_chem_1', 'q_chem_2', 'q_bio_1', 'q_bio_2', 'q_astro_1', 'q_math_1'].forEach(
    (qid, idx) => insertExamQ.run('ex_ijso_qual', qid, idx)
  );

  // Exam 3: Chemistry Bonding & Stoichiometry Sprint
  insertExam.run(
    'ex_chem_sprint',
    'Chemistry Bonding & Stoichiometry Sprint',
    'Focused timed mock on lattice coordination numbers, quantum numbers, molarity, and periodic trends.',
    'c10',
    'chem',
    'ch_chem_bond',
    'practice',
    'free',
    20,
    16,
    40,
    1,
    'medium',
    5,
    1,
    1,
    0,
    4,
    0,
    0,
    'immediate',
    1,
    yesterday,
    inTenDays,
    'Attempt all 4 questions within 20 minutes. Negative marking (-1) applies to wrong answers.',
    teacherId,
    now
  );
  ['q_chem_1', 'q_chem_2', 'q_chem_3', 'q_chem_4'].forEach((qid, idx) =>
    insertExamQ.run('ex_chem_sprint', qid, idx)
  );

  // Exam 4: Upcoming Scheduled Biology Championship (starts in 2 days)
  insertExam.run(
    'ex_bio_champ',
    'National Biology & Microscopy Championship',
    'Scheduled championship evaluating cellular ultrastructure, Mendelian genetics, and endosymbiotic theory.',
    'c10',
    'bio',
    'ch_bio_cell',
    'scheduled',
    'premium',
    35,
    12,
    50,
    1,
    'olympiad',
    1,
    1,
    1,
    1,
    3,
    1,
    1,
    'manual',
    0,
    inTwoDays,
    inTenDays,
    'Scheduled proctored assessment. Results will be published by faculty after verification.',
    teacherId,
    now
  );
  ['q_bio_1', 'q_bio_2', 'q_bio_3'].forEach((qid, idx) =>
    insertExamQ.run('ex_bio_champ', qid, idx)
  );

  // 8. Seed Historical Attempts & Results for Leaderboard + Student Charts
  const examQuestionsRows = db
    .prepare(
      `SELECT q.*, s.name as subject_name, ch.name as chapter_name
       FROM exam_questions eq
       JOIN questions q ON q.id = eq.question_id
       JOIN subjects s ON s.id = q.subject_id
       JOIN chapters ch ON ch.id = q.chapter_id
       WHERE eq.exam_id = ? ORDER BY eq.sort_order`
    )
    .all('ex_phy_mock_1') as any[];

  const mappedPhyQuestions: Question[] = examQuestionsRows.map((r) => ({
    id: r.id,
    classId: r.class_id,
    subjectId: r.subject_id,
    chapterId: r.chapter_id,
    type: r.type,
    difficulty: r.difficulty,
    prompt: r.prompt,
    formula: r.formula,
    imageUrl: r.image_url,
    options: JSON.parse(r.options_json),
    matchPairs: JSON.parse(r.match_pairs_json),
    correctAnswer: JSON.parse(r.correct_answer_json),
    explanation: r.explanation,
    marks: r.marks,
    negativeMarks: r.negative_marks,
    createdBy: r.created_by,
    createdAt: r.created_at,
    subjectName: r.subject_name,
    chapterName: r.chapter_name,
  }));

  const seedHistoricalAttempt = (
    attemptId: string,
    examId: string,
    studentId: string,
    responses: Record<string, { answer: unknown }>,
    timeSpentSeconds: number,
    submittedIso: string,
    questionsList: Question[],
    issueCert: boolean
  ) => {
    const computed = computeExamResult(questionsList, responses, {
      negativeMarkingEnabled: true,
      passingPercentage: 40,
    });
    db.prepare(
      `INSERT INTO exam_attempts (id, exam_id, student_id, status, started_at, expires_at, submitted_at, responses_json, question_order_json, violation_count, webcam_consented, review_status, seed)
       VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?, 0, 0, 'cleared', ?)`
    ).run(
      attemptId,
      examId,
      studentId,
      submittedIso,
      submittedIso,
      submittedIso,
      JSON.stringify(responses),
      JSON.stringify(questionsList.map((q) => q.id)),
      attemptId
    );
    db.prepare(
      `INSERT INTO results (id, attempt_id, exam_id, student_id, total_marks, obtained_marks, percentage, correct_count, incorrect_count, unattempted_count, accuracy, time_spent_seconds, passed, subject_breakdown_json, chapter_breakdown_json, per_question_status_json, submitted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `res_${attemptId}`,
      attemptId,
      examId,
      studentId,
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
      submittedIso
    );
    if (issueCert && computed.passed) {
      db.prepare(
        `INSERT INTO certificates (id, student_id, exam_id, attempt_id, score_percentage, rank, verification_code, issued_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        `cert_${attemptId}`,
        studentId,
        examId,
        attemptId,
        computed.percentage,
        `SO-2026-${attemptId.slice(-4).toUpperCase()}`,
        submittedIso
      );
    }
  };

  seedHistoricalAttempt(
    'att_seed_aarav_1',
    'ex_phy_mock_1',
    studentAaravId,
    {
      q_phy_1: { answer: 'Violet light (shortest wavelength)' },
      q_phy_2: { answer: '5' },
      q_phy_3: {
        answer: [
          'Equivalent resistance is 4 ohm',
          'Total current drawn from the battery is 3 A',
          'Power dissipated in the 12 ohm resistor is 12 W',
        ],
      },
      q_phy_4: { answer: 'True' },
      q_phy_5: { answer: 'dioptre' },
      q_phy_6: {
        answer: {
          'Electric Charge': 'Coulomb',
          'Electric Potential': 'Volt',
          'Magnetic Flux Density': 'Tesla',
          'Magnetic Flux': 'Weber',
        },
      },
    },
    1140,
    new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
    mappedPhyQuestions,
    true
  );

  seedHistoricalAttempt(
    'att_seed_diya_1',
    'ex_phy_mock_1',
    studentDiyaId,
    {
      q_phy_1: { answer: 'Violet light (shortest wavelength)' },
      q_phy_2: { answer: '5' },
      q_phy_3: { answer: ['Equivalent resistance is 4 ohm'] },
      q_phy_4: { answer: 'True' },
      q_phy_5: { answer: 'dioptre' },
    },
    1290,
    new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
    mappedPhyQuestions,
    false
  );

  seedHistoricalAttempt(
    'att_seed_rohan_1',
    'ex_phy_mock_1',
    studentRohanId,
    {
      q_phy_1: { answer: 'Violet light (shortest wavelength)' },
      q_phy_2: { answer: '5' },
      q_phy_4: { answer: 'True' },
      q_phy_5: { answer: 'dioptre' },
    },
    1380,
    new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    mappedPhyQuestions,
    false
  );

  // Also seed a Chemistry attempt for Aarav so his multi-subject chart has rich points
  const chemRows = db
    .prepare(
      `SELECT q.*, s.name as subject_name, ch.name as chapter_name
       FROM exam_questions eq
       JOIN questions q ON q.id = eq.question_id
       JOIN subjects s ON s.id = q.subject_id
       JOIN chapters ch ON ch.id = q.chapter_id
       WHERE eq.exam_id = ? ORDER BY eq.sort_order`
    )
    .all('ex_chem_sprint') as any[];
  const mappedChemQuestions: Question[] = chemRows.map((r) => ({
    id: r.id,
    classId: r.class_id,
    subjectId: r.subject_id,
    chapterId: r.chapter_id,
    type: r.type,
    difficulty: r.difficulty,
    prompt: r.prompt,
    formula: r.formula,
    imageUrl: r.image_url,
    options: JSON.parse(r.options_json),
    matchPairs: JSON.parse(r.match_pairs_json),
    correctAnswer: JSON.parse(r.correct_answer_json),
    explanation: r.explanation,
    marks: r.marks,
    negativeMarks: r.negative_marks,
    createdBy: r.created_by,
    createdAt: r.created_at,
    subjectName: r.subject_name,
    chapterName: r.chapter_name,
  }));

  seedHistoricalAttempt(
    'att_seed_aarav_chem',
    'ex_chem_sprint',
    studentAaravId,
    {
      q_chem_1: { answer: '6' },
      q_chem_2: { answer: '(3, 3, -1, +1/2)' },
      q_chem_3: { answer: '0.4' },
      q_chem_4: { answer: 'Fluorine (F)' }, // intentional 1 mistake for realistic 75% accuracy chart
    },
    840,
    new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    mappedChemQuestions,
    true
  );

  // 9. Notices
  const insertNotice = db.prepare(
    'INSERT INTO notices (id, title, category, content, pinned, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertNotice.run(
    'not_1',
    'All-India Junior Science Olympiad Qualifier Window Open',
    'exam',
    'Eligible students in Classes 8–10 can attempt the proctored IJSO Qualifier from their dashboard. Ensure fullscreen permissions and stable connectivity before starting.',
    1,
    teacherId,
    now
  );
  insertNotice.run(
    'not_2',
    'National Physics Olympiad Mock I Merit Certificates Published',
    'result',
    'Verified scorecards, chapter-wise accuracy breakdowns, and downloadable PDF merit certificates are now live in the Student Dashboard.',
    1,
    teacherId,
    now
  );
  insertNotice.run(
    'not_3',
    'Merit Scholarship Stipend for Top 25 All-India Rankers',
    'scholarship',
    'Students scoring above 85% across two scheduled Olympiad qualifiers qualify for free access to the All-India Champion Test Series.',
    0,
    teacherId,
    yesterday
  );

  // 10. Study Materials
  const insertMaterial = db.prepare(
    'INSERT INTO study_materials (id, title, description, class_id, subject_id, material_type, access_tier, resource_url, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertMaterial.run(
    'mat_1',
    'Ray Optics & Prism Dispersion Formula Compendium',
    'Complete Olympiad derivation sheet covering Snell’s law, minimum deviation, lensmaker’s formula, and chromatic aberration.',
    'c10',
    'phy',
    'pdf',
    'free',
    '/api/public/materials/mat_1/download',
    teacherId,
    now
  );
  insertMaterial.run(
    'mat_2',
    'Chemical Bonding & Crystal Lattice Geometry Notes',
    'Visual guide to octahedral/tetrahedral voids, VSEPR hybridization, and stoichiometry problem sets.',
    'c10',
    'chem',
    'notes',
    'free',
    '/api/public/materials/mat_2/download',
    teacherId,
    now
  );
  insertMaterial.run(
    'mat_3',
    'Compound Microscopy & Cell Ultrastructure Lecture',
    'Guided laboratory walkthrough on resolving power, staining protocols, and organelle identification.',
    'c10',
    'bio',
    'video',
    'free',
    'https://www.youtube.com/watch?v=8IlzKri08kk',
    teacherId,
    now
  );
  insertMaterial.run(
    'mat_4',
    'Advanced Olympiad Number Theory & Modular Arithmetic Pack',
    'Curated problem bank with 45 solved Olympiad proofs on Fermat’s Little Theorem and Diophantine equations.',
    'c10',
    'math',
    'pdf',
    'premium',
    '/api/student/materials/mat_4/download',
    teacherId,
    now
  );

  // 11. Daily Science Quiz
  const todayStr = new Date().toISOString().slice(0, 10);
  db.prepare(
    `INSERT INTO daily_quiz (id, subject, prompt, formula, options_json, correct_answer, explanation, active_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'dq_today',
    'Physics · Gravitation',
    'If Earth’s radius were compressed to half its current value while keeping its mass unchanged, what would happen to the acceleration due to gravity g at the surface?',
    '$$g = \\frac{GM}{R^2}$$',
    JSON.stringify([
      'It becomes 4 times greater (4g)',
      'It becomes 2 times greater (2g)',
      'It decreases to half (g/2)',
      'It remains unchanged (g)',
    ]),
    'It becomes 4 times greater (4g)',
    'Since g is inversely proportional to R^2, halving R divides R^2 by 4, multiplying surface gravity by 4.',
    todayStr
  );
}
