export type UserRole = 'student' | 'teacher' | 'admin';
export type AccountStatus = 'active' | 'pending' | 'suspended';

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  classId?: string | null;
  className?: string | null;
  schoolName?: string | null;
  qualification?: string | null;
  createdAt: string;
}

export interface AcademicClass {
  id: string;
  name: string;
  gradeLevel: number;
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  description: string;
}

export interface Chapter {
  id: string;
  subjectId: string;
  classId: string;
  name: string;
  subjectName?: string;
  className?: string;
}

export type QuestionType =
  | 'single_mcq'
  | 'multiple_mcq'
  | 'true_false'
  | 'fill_blank'
  | 'match_following'
  | 'numerical'
  | 'image_mcq';

export type DifficultyLevel = 'easy' | 'medium' | 'hard' | 'olympiad';

export interface MatchPair {
  left: string;
  right: string;
}

export interface Question {
  id: string;
  classId: string;
  subjectId: string;
  chapterId: string;
  type: QuestionType;
  difficulty: DifficultyLevel;
  prompt: string;
  formula?: string | null;
  imageUrl?: string | null;
  options: string[];
  matchPairs?: MatchPair[];
  correctAnswer: unknown;
  explanation: string;
  marks: number;
  negativeMarks: number;
  createdBy: string;
  createdAt: string;
  className?: string;
  subjectName?: string;
  chapterName?: string;
}

export type QuestionPublic = Omit<Question, 'correctAnswer' | 'explanation'>;

export interface Examination {
  id: string;
  title: string;
  description: string;
  classId: string;
  subjectId: string;
  chapterId?: string | null;
  className?: string;
  subjectName?: string;
  chapterName?: string;
  mode: 'practice' | 'scheduled';
  accessTier: 'free' | 'premium';
  durationMinutes: number;
  totalMarks: number;
  passingPercentage: number;
  negativeMarkingEnabled: boolean;
  difficulty: DifficultyLevel;
  maxAttempts: number;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  requireFullscreen: boolean;
  maxViolations: number;
  autoSubmitOnViolation: boolean;
  allowWebcamProctoring: boolean;
  resultPublishMode: 'immediate' | 'manual';
  resultsPublished: boolean;
  startTime?: string | null;
  endTime?: string | null;
  instructions: string;
  questionCount?: number;
  createdBy: string;
  createdAt: string;
}

export type AttemptStatus = 'in_progress' | 'submitted' | 'auto_submitted' | 'invalidated';

export interface StudentResponseMap {
  [questionId: string]: {
    answer: unknown;
    markedForReview?: boolean;
    timeSpentSeconds?: number;
  };
}

export interface BreakdownStat {
  id: string;
  name: string;
  correct: number;
  incorrect: number;
  unattempted: number;
  obtainedMarks: number;
  totalMarks: number;
  accuracy: number;
}

export interface ExamResultSummary {
  attemptId: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName?: string;
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  accuracy: number;
  timeSpentSeconds: number;
  passed: boolean;
  rank?: number;
  percentile?: number;
  classAveragePercentage?: number;
  resultsPublished: boolean;
  reviewStatus: 'pending' | 'cleared' | 'invalidated';
  violationCount: number;
  subjectBreakdown: BreakdownStat[];
  chapterBreakdown: BreakdownStat[];
  submittedAt: string;
}

export interface SecurityEvent {
  id: string;
  attemptId: string;
  examId: string;
  studentId: string;
  studentName?: string;
  eventType:
    | 'tab_switch'
    | 'window_blur'
    | 'fullscreen_exit'
    | 'copy_attempt'
    | 'paste_attempt'
    | 'context_menu'
    | 'webcam_consent'
    | 'face_missing'
    | 'auto_submit_triggered';
  details: string;
  createdAt: string;
}

export interface NoticeItem {
  id: string;
  title: string;
  category: 'exam' | 'result' | 'scholarship' | 'general';
  content: string;
  pinned: boolean;
  createdAt: string;
}

export interface StudyMaterial {
  id: string;
  title: string;
  description: string;
  classId: string;
  subjectId: string;
  className?: string;
  subjectName?: string;
  materialType: 'pdf' | 'video' | 'notes';
  accessTier: 'free' | 'premium';
  resourceUrl: string;
  createdAt: string;
}

export interface CertificateRecord {
  id: string;
  studentId: string;
  studentName: string;
  examId: string;
  examTitle: string;
  scorePercentage: number;
  rank: number;
  issuedAt: string;
  verificationCode: string;
}

export interface AuditLogItem {
  id: string;
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface DailyQuizQuestion {
  id: string;
  subject: string;
  prompt: string;
  formula?: string | null;
  options: string[];
}

export interface TestSeriesPlan {
  id: string;
  name: string;
  targetAudience: string;
  priceLabel: string;
  billingCycle: string;
  examCount: number;
  features: string[];
  highlighted?: boolean;
}

export type AiFeatureKey =
  | 'question_gen'
  | 'tutor'
  | 'explanation'
  | 'analyzer'
  | 'practice';

export interface AiFeatureFlags {
  question_gen: boolean;
  tutor: boolean;
  explanation: boolean;
  analyzer: boolean;
  practice: boolean;
  dailyUserQuota: number;
}

export interface GeneratedMcqDraft {
  tempId: string;
  prompt: string;
  formula: string | null;
  options: [string, string, string, string];
  correctAnswer: string;
  explanation: string;
  marks: number;
  negativeMarks: number;
  difficulty: DifficultyLevel;
}

export interface AiTutorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  subjectName?: string | null;
  suggestedQuestion?: GeneratedMcqDraft | null;
  createdAt: string;
}

export interface AiPerformanceReport {
  generatedAt: string;
  statsSnapshot: {
    examsCount: number;
    avgPercentage: number;
    highestPercentage: number;
    avgAccuracy: number;
    subjectPerformance: Array<{ name: string; scorePercentage: number; accuracy: number }>;
    chapterPerformance: Array<{ name: string; scorePercentage: number; accuracy: number }>;
  };
  summary: string;
  strengths: string[];
  weakSubjects: Array<{
    subject: string;
    currentScore: number;
    accuracy: number;
    diagnosis: string;
  }>;
  weakChapters: Array<{
    chapter: string;
    currentScore: number;
    accuracy: number;
    recommendation: string;
  }>;
  studyPlan: Array<{
    phase: string;
    focus: string;
    actionItems: string[];
  }>;
}

export interface AiPracticeSession {
  sessionId: string;
  title: string;
  className: string;
  focusAreas: string[];
  questions: GeneratedMcqDraft[];
  createdAt: string;
}

export interface AiUsageLogItem {
  id: string;
  userId: string;
  userEmail: string;
  userRole: string;
  feature: AiFeatureKey;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  status: 'success' | 'error' | 'blocked';
  errorMessage: string;
  createdAt: string;
}

export interface AiUsageSummary {
  totalCalls: number;
  successfulCalls: number;
  failedCalls: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  byFeature: Array<{
    feature: string;
    calls: number;
    tokens: number;
    estimatedCostUsd: number;
  }>;
  recentLogs: AiUsageLogItem[];
}

