import { useEffect, useState } from 'react';
import {
  BarChart3,
  BookPlus,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Plus,
  ShieldAlert,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AcademicClass,
  AiFeatureFlags,
  Chapter,
  DifficultyLevel,
  Examination,
  GeneratedMcqDraft,
  Question,
  QuestionType,
  Subject,
  UserAccount,
} from '../shared/types';
import { apiFetch, downloadProtectedFile, formatAnswerDisplay } from '../utils/api';
import { MathText } from './MathText';

interface TeacherDashboardData {
  profile: UserAccount;
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  questions: Question[];
  exams: Array<Examination & { attemptCount: number; flaggedCount: number }>;
  flaggedAttempts: Array<{
    attemptId: string;
    examId: string;
    examTitle: string;
    studentName: string;
    studentEmail: string;
    violationCount: number;
    reviewStatus: string;
    status: string;
    submittedAt: string | null;
  }>;
  aiFeatures: AiFeatureFlags;
  aiQuotaUsedToday: number;
}

interface TeacherDashboardProps {
  user: UserAccount;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGoHome: () => void;
  onLogout: () => void;
}

export function TeacherDashboard({
  user,
  theme,
  onToggleTheme,
  onGoHome,
  onLogout,
}: TeacherDashboardProps) {
  const [tab, setTab] = useState<'overview' | 'questions' | 'exams' | 'analytics'>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Question Bank filters & creator
  const [qSubjectFilter, setQSubjectFilter] = useState('all');
  const [qSearch, setQSearch] = useState('');
  const [showQForm, setShowQForm] = useState(false);
  const [newQ, setNewQ] = useState({
    classId: 'c10',
    subjectId: 'phy',
    chapterId: 'ch_phy_opt',
    type: 'single_mcq' as QuestionType,
    difficulty: 'medium' as DifficultyLevel,
    prompt: '',
    formula: '',
    imageUrl: '',
    optionsText: 'Option A|Option B|Option C|Option D',
    correctAnswerText: 'Option A',
    explanation: '',
    marks: 4,
    negativeMarks: 1,
  });

  // Bulk import state
  const [importReport, setImportReport] = useState<{
    totalRows: number;
    insertedCount: number;
    errorCount: number;
    errors: { rowNumber: number; message: string }[];
  } | null>(null);

  // AI Question Generator & Review Workbench
  const [showAiGen, setShowAiGen] = useState(false);
  const [aiForm, setAiForm] = useState({
    classId: 'c10',
    subjectId: 'phy',
    chapterId: 'ch_phy_opt',
    topic: '',
    difficulty: 'medium' as DifficultyLevel,
    count: 3,
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDrafts, setAiDrafts] = useState<Array<GeneratedMcqDraft & { approved: boolean }>>([]);

  // Exam builder state
  const [showExamForm, setShowExamForm] = useState(false);
  const [newExam, setNewExam] = useState({
    title: '',
    description: '',
    classId: 'c10',
    subjectId: 'phy',
    mode: 'practice' as 'practice' | 'scheduled',
    accessTier: 'free' as 'free' | 'premium',
    durationMinutes: 30,
    passingPercentage: 40,
    negativeMarkingEnabled: true,
    difficulty: 'medium' as DifficultyLevel,
    maxAttempts: 2,
    randomizeQuestions: true,
    randomizeOptions: true,
    requireFullscreen: true,
    maxViolations: 3,
    autoSubmitOnViolation: true,
    allowWebcamProctoring: false,
    resultPublishMode: 'immediate' as 'immediate' | 'manual',
    startTime: '',
    endTime: '',
    instructions: 'Read every question carefully. Violations are logged automatically.',
    questionIds: [] as string[],
  });

  // Exam analytics state
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [examAnalytics, setExamAnalytics] = useState<any | null>(null);

  async function loadDashboard() {
    setLoading(true);
    try {
      const res = await apiFetch<TeacherDashboardData>('/api/teacher/dashboard');
      setData(res);
      if (res.exams.length > 0 && !selectedExamId) {
        setSelectedExamId(res.exams[0].id);
      }
      if (res.chapters.length > 0) {
        setNewQ((prev) => ({
          ...prev,
          chapterId: res.chapters.find((c) => c.subjectId === prev.subjectId)?.id || res.chapters[0].id,
        }));
        setAiForm((prev) => ({
          ...prev,
          chapterId: res.chapters.find((c) => c.subjectId === prev.subjectId)?.id || res.chapters[0].id,
        }));
      }
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function loadExamAnalytics(examId: string) {
    if (!examId) return;
    try {
      const res = await apiFetch(`/api/teacher/exams/${examId}/analytics`);
      setExamAnalytics(res);
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  useEffect(() => {
    if (tab === 'analytics' && selectedExamId) {
      loadExamAnalytics(selectedExamId);
    }
  }, [tab, selectedExamId]);

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('image', file);
    try {
      const res = await apiFetch<{ imageUrl: string }>('/api/teacher/upload-image', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setNewQ((prev) => ({ ...prev, imageUrl: res.imageUrl }));
      setBannerMsg({ type: 'ok', text: 'Question image uploaded.' });
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  async function handleCreateQuestion(e: React.FormEvent) {
    e.preventDefault();
    setBannerMsg(null);
    const options =
      newQ.type === 'true_false'
        ? ['True', 'False']
        : newQ.optionsText
            .split('|')
            .map((s) => s.trim())
            .filter(Boolean);

    let correctAnswer: unknown = newQ.correctAnswerText.trim();
    if (newQ.type === 'multiple_mcq') {
      correctAnswer = newQ.correctAnswerText
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (newQ.type === 'numerical') {
      correctAnswer = { value: Number(newQ.correctAnswerText), tolerance: 0.05 };
    }

    try {
      await apiFetch('/api/teacher/questions', {
        method: 'POST',
        body: {
          classId: newQ.classId,
          subjectId: newQ.subjectId,
          chapterId: newQ.chapterId,
          type: newQ.type,
          difficulty: newQ.difficulty,
          prompt: newQ.prompt,
          formula: newQ.formula || null,
          imageUrl: newQ.imageUrl || null,
          options,
          correctAnswer,
          explanation: newQ.explanation,
          marks: Number(newQ.marks),
          negativeMarks: Number(newQ.negativeMarks),
        },
      });
      setBannerMsg({ type: 'ok', text: 'Question added to bank successfully.' });
      setShowQForm(false);
      setNewQ((prev) => ({ ...prev, prompt: '', formula: '', imageUrl: '', explanation: '' }));
      await loadDashboard();
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  async function handleBulkImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiFetch<any>('/api/teacher/questions/import', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setImportReport(res);
      setBannerMsg({
        type: 'ok',
        text: `Imported ${res.insertedCount} of ${res.totalRows} questions.`,
      });
      await loadDashboard();
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  async function handleDeleteQuestion(id: string) {
    try {
      await apiFetch(`/api/teacher/questions/${id}`, { method: 'DELETE' });
      await loadDashboard();
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  async function handleAiGenerateQuestions(e: React.FormEvent) {
    e.preventDefault();
    setAiError(null);
    setAiLoading(true);
    try {
      const res = await apiFetch<{
        draftQuestions: GeneratedMcqDraft[];
        rejectedCount: number;
        quotaUsedToday?: number;
      }>('/api/teacher/ai/generate-questions', {
        method: 'POST',
        body: {
          classId: aiForm.classId,
          subjectId: aiForm.subjectId,
          chapterId: aiForm.chapterId,
          topic: aiForm.topic,
          difficulty: aiForm.difficulty,
          count: Number(aiForm.count),
        },
      });
      setAiDrafts(res.draftQuestions.map((q) => ({ ...q, approved: true })));
      if (typeof res.quotaUsedToday === 'number') {
        setData((prev) => (prev ? { ...prev, aiQuotaUsedToday: res.quotaUsedToday! } : prev));
      }
      if (res.rejectedCount > 0) {
        setBannerMsg({
          type: 'ok',
          text: `Generated ${res.draftQuestions.length} validated draft MCQs (${res.rejectedCount} malformed draft filtered out). Review and approve before saving.`,
        });
      }
    } catch (err: any) {
      setAiError(err.message || 'Failed to generate AI questions.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleApproveAndSaveAiDrafts() {
    const selected = aiDrafts.filter((q) => q.approved);
    if (selected.length === 0) {
      setAiError('Select at least one reviewed question to save to the Question Bank.');
      return;
    }
    setAiError(null);
    setAiSaving(true);
    try {
      const res = await apiFetch<{ insertedCount: number }>('/api/teacher/questions/batch', {
        method: 'POST',
        body: {
          classId: aiForm.classId,
          subjectId: aiForm.subjectId,
          chapterId: aiForm.chapterId,
          questions: selected.map((q) => ({
            prompt: q.prompt,
            formula: q.formula,
            options: q.options,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            marks: Number(q.marks),
            negativeMarks: Number(q.negativeMarks),
            difficulty: q.difficulty,
          })),
        },
      });
      setBannerMsg({
        type: 'ok',
        text: `Approved and saved ${res.insertedCount} AI-generated question(s) to the Question Bank.`,
      });
      setAiDrafts([]);
      setShowAiGen(false);
      await loadDashboard();
    } catch (err: any) {
      setAiError(err.message || 'Failed to save approved questions.');
    } finally {
      setAiSaving(false);
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    if (newExam.questionIds.length === 0) {
      setBannerMsg({ type: 'err', text: 'Select at least 1 question from the Question Bank.' });
      return;
    }
    try {
      await apiFetch('/api/teacher/exams', {
        method: 'POST',
        body: {
          ...newExam,
          startTime: newExam.startTime ? new Date(newExam.startTime).toISOString() : null,
          endTime: newExam.endTime ? new Date(newExam.endTime).toISOString() : null,
        },
      });
      setBannerMsg({ type: 'ok', text: 'Examination created and scheduled.' });
      setShowExamForm(false);
      setNewExam((prev) => ({ ...prev, title: '', description: '', questionIds: [] }));
      await loadDashboard();
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  async function handlePublishExam(examId: string) {
    try {
      await apiFetch(`/api/teacher/exams/${examId}/publish`, { method: 'POST' });
      setBannerMsg({ type: 'ok', text: 'Results published to students.' });
      await loadDashboard();
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  async function handleReviewAttempt(attemptId: string, reviewStatus: 'cleared' | 'invalidated') {
    try {
      await apiFetch(`/api/teacher/attempts/${attemptId}/review`, {
        method: 'POST',
        body: { reviewStatus },
      });
      setBannerMsg({ type: 'ok', text: `Attempt marked as ${reviewStatus}.` });
      await loadDashboard();
      if (selectedExamId) await loadExamAnalytics(selectedExamId);
    } catch (err: any) {
      setBannerMsg({ type: 'err', text: err.message });
    }
  }

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'questions', label: 'Question Bank', icon: BookPlus },
    { id: 'exams', label: 'Examinations', icon: ClipboardList },
    { id: 'analytics', label: 'Analytics & Proctoring', icon: BarChart3 },
  ] as const;

  const filteredQuestions = (data?.questions ?? []).filter((q) => {
    const subjOk = qSubjectFilter === 'all' || q.subjectId === qSubjectFilter;
    const textOk =
      !qSearch.trim() ||
      q.prompt.toLowerCase().includes(qSearch.toLowerCase()) ||
      (q.chapterName ?? '').toLowerCase().includes(qSearch.toLowerCase());
    return subjOk && textOk;
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      <aside
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          {!sidebarCollapsed && (
            <span className="font-display font-bold text-base truncate">Faculty Console</span>
          )}
          <button
            type="button"
            aria-label="Toggle sidebar"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={onGoHome}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Home className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Public Website</span>}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open mobile navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{user.name}</p>
              <p className="text-xs text-slate-500 truncate">
                {user.qualification || 'Olympiad Faculty'} · {user.schoolName || 'Academic Council'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-lg"
            >
              Logout
            </button>
          </div>
        </header>

        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 lg:hidden flex">
            <div className="w-64 bg-white dark:bg-slate-900 h-full p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                  <span className="font-bold">Teacher Studio</span>
                  <button type="button" aria-label="Close mobile navigation" onClick={() => setMobileNavOpen(false)}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <nav className="mt-4 space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                          tab === item.id
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <div className="space-y-1 border-t border-slate-200 dark:border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={onGoHome}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Home className="w-4 h-4" />
                  <span>Public Website</span>
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
            <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1280px] w-full mx-auto space-y-6">
          {bannerMsg && (
            <div
              className={`p-3.5 rounded-xl border text-sm flex items-center justify-between ${
                bannerMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              }`}
            >
              <span>{bannerMsg.text}</span>
              <button type="button" onClick={() => setBannerMsg(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loading || !data ? (
            <p className="text-sm text-slate-500">Loading faculty workspace...</p>
          ) : (
            <>
              {/* TAB 1: OVERVIEW */}
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Question Bank Items</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums">{data.questions.length}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Created Examinations</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums">{data.exams.length}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Student Attempts</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums">
                        {data.exams.reduce((s, e) => s + e.attemptCount, 0)}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                      <p className="text-xs text-slate-500">Flagged Integrity Reviews</p>
                      <p className="mt-1 text-2xl font-bold tabular-nums text-amber-600">
                        {data.flaggedAttempts.length}
                      </p>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="text-base font-bold">Flagged Attempts Requiring Faculty Review</h2>
                      <ShieldAlert className="w-5 h-5 text-amber-600" />
                    </div>
                    {data.flaggedAttempts.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No flagged integrity violations recorded yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                              <th className="py-2 pr-3">Student</th>
                              <th className="py-2 px-3">Exam</th>
                              <th className="py-2 px-3 text-right">Violations</th>
                              <th className="py-2 px-3">Status</th>
                              <th className="py-2 pl-3 text-right">Review</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {data.flaggedAttempts.map((fa) => (
                              <tr key={fa.attemptId}>
                                <td className="py-3 pr-3">
                                  <p className="font-medium">{fa.studentName}</p>
                                  <p className="text-xs text-slate-500">{fa.studentEmail}</p>
                                </td>
                                <td className="py-3 px-3">{fa.examTitle}</td>
                                <td className="py-3 px-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400">
                                  {fa.violationCount}
                                </td>
                                <td className="py-3 px-3 text-xs uppercase font-semibold">{fa.reviewStatus}</td>
                                <td className="py-3 pl-3 text-right space-x-2">
                                  <button
                                    type="button"
                                    onClick={() => handleReviewAttempt(fa.attemptId, 'cleared')}
                                    className="px-2.5 py-1 text-xs font-semibold text-emerald-700 border border-emerald-300 rounded-md"
                                  >
                                    Clear
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReviewAttempt(fa.attemptId, 'invalidated')}
                                    className="px-2.5 py-1 text-xs font-semibold text-rose-700 border border-rose-300 rounded-md"
                                  >
                                    Invalidate
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: QUESTION BANK & BULK UPLOAD */}
              {tab === 'questions' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Filter questions by subject"
                        value={qSubjectFilter}
                        onChange={(e) => setQSubjectFilter(e.target.value)}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        <option value="all">All Subjects</option>
                        {data.subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="search"
                        value={qSearch}
                        onChange={(e) => setQSearch(e.target.value)}
                        placeholder="Search prompts or chapters..."
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-56"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadProtectedFile(
                            '/api/teacher/questions/template',
                            'science_olympians_question_template.xlsx'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Excel Template</span>
                      </button>

                      <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 rounded-lg cursor-pointer bg-white dark:bg-slate-900">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Import CSV/Excel</span>
                        <input
                          type="file"
                          accept=".csv,.xlsx"
                          onChange={handleBulkImport}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => setShowAiGen((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI Question Generator</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowQForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Question</span>
                      </button>
                    </div>
                  </div>

                  {/* AI Question Generator & Teacher Approval Workbench */}
                  {showAiGen && (
                    <div className="bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-800/70 rounded-2xl p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-violet-700 dark:text-violet-400" />
                            <h3 className="text-base font-bold">AI Question Generator (Teacher Review Required)</h3>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            Generates structured 4-option MCQs with explanations. Quota used today: {data.aiQuotaUsedToday} / {data.aiFeatures.dailyUserQuota}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAiGen(false)}
                          aria-label="Close AI Question Generator"
                          className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {!data.aiFeatures.question_gen ? (
                        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                          AI Question Generator is currently disabled by the platform administrator.
                        </div>
                      ) : (
                        <form onSubmit={handleAiGenerateQuestions} className="space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                            <select
                              aria-label="AI Class"
                              value={aiForm.classId}
                              onChange={(e) => setAiForm({ ...aiForm, classId: e.target.value })}
                              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              {data.classes.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="AI Subject"
                              value={aiForm.subjectId}
                              onChange={(e) => {
                                const sId = e.target.value;
                                const firstChap = data.chapters.find((c) => c.subjectId === sId);
                                setAiForm({
                                  ...aiForm,
                                  subjectId: sId,
                                  chapterId: firstChap?.id || aiForm.chapterId,
                                });
                              }}
                              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              {data.subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label="AI Chapter"
                              value={aiForm.chapterId}
                              onChange={(e) => setAiForm({ ...aiForm, chapterId: e.target.value })}
                              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              {data.chapters.map((ch) => (
                                <option key={ch.id} value={ch.id}>
                                  {ch.name}
                                </option>
                              ))}
                            </select>
                            <input
                              required
                              type="text"
                              value={aiForm.topic}
                              onChange={(e) => setAiForm({ ...aiForm, topic: e.target.value })}
                              placeholder="Topic (e.g. Snell's Law & Total Internal Reflection)"
                              className="lg:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <div className="flex gap-2">
                              <select
                                aria-label="AI Difficulty"
                                value={aiForm.difficulty}
                                onChange={(e) =>
                                  setAiForm({ ...aiForm, difficulty: e.target.value as DifficultyLevel })
                                }
                                className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              >
                                <option value="easy">Easy</option>
                                <option value="medium">Medium</option>
                                <option value="hard">Hard</option>
                                <option value="olympiad">Olympiad</option>
                              </select>
                              <input
                                aria-label="Question count"
                                type="number"
                                min={1}
                                max={10}
                                value={aiForm.count}
                                onChange={(e) => setAiForm({ ...aiForm, count: Number(e.target.value) })}
                                className="w-16 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                              />
                            </div>
                          </div>

                          {aiError && (
                            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                              {aiError}
                            </div>
                          )}

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="submit"
                              disabled={aiLoading}
                              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 disabled:opacity-50 rounded-lg"
                            >
                              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                              <span>{aiLoading ? 'Generating MCQs...' : 'Generate Draft Questions'}</span>
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Teacher Review & Approval Queue */}
                      {aiDrafts.length > 0 && (
                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-sm font-bold">
                              Review Drafts ({aiDrafts.filter((q) => q.approved).length} of {aiDrafts.length} approved)
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setAiDrafts([])}
                                className="px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg"
                              >
                                Discard Drafts
                              </button>
                              <button
                                type="button"
                                disabled={aiSaving}
                                onClick={handleApproveAndSaveAiDrafts}
                                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                              >
                                {aiSaving ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {aiSaving
                                    ? 'Saving...'
                                    : `Approve & Save Selected (${aiDrafts.filter((q) => q.approved).length})`}
                                </span>
                              </button>
                            </div>
                          </div>

                          <div className="space-y-3">
                            {aiDrafts.map((draft, idx) => (
                              <div
                                key={draft.tempId}
                                className={`p-4 rounded-xl border space-y-3 ${
                                  draft.approved
                                    ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/20'
                                    : 'border-slate-200 dark:border-slate-800 opacity-70'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={draft.approved}
                                      onChange={(e) =>
                                        setAiDrafts((prev) =>
                                          prev.map((d, i) =>
                                            i === idx ? { ...d, approved: e.target.checked } : d
                                          )
                                        )
                                      }
                                    />
                                    <span>Draft #{idx + 1} · Approve for Question Bank</span>
                                  </label>
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className="uppercase font-semibold text-slate-500">
                                      {draft.difficulty}
                                    </span>
                                    <input
                                      aria-label={`Draft ${idx + 1} marks`}
                                      type="number"
                                      min={1}
                                      max={20}
                                      value={draft.marks}
                                      onChange={(e) =>
                                        setAiDrafts((prev) =>
                                          prev.map((d, i) =>
                                            i === idx ? { ...d, marks: Number(e.target.value) } : d
                                          )
                                        )
                                      }
                                      className="w-14 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                                    />
                                    <span className="text-slate-500">marks</span>
                                  </div>
                                </div>

                                <textarea
                                  rows={2}
                                  value={draft.prompt}
                                  onChange={(e) =>
                                    setAiDrafts((prev) =>
                                      prev.map((d, i) => (i === idx ? { ...d, prompt: e.target.value } : d))
                                    )
                                  }
                                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                />

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {draft.options.map((opt, optIdx) => (
                                    <input
                                      key={optIdx}
                                      type="text"
                                      value={opt}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setAiDrafts((prev) =>
                                          prev.map((d, i) => {
                                            if (i !== idx) return d;
                                            const nextOpts = [...d.options] as [string, string, string, string];
                                            const wasCorrect = d.correctAnswer === nextOpts[optIdx];
                                            nextOpts[optIdx] = val;
                                            return {
                                              ...d,
                                              options: nextOpts,
                                              correctAnswer: wasCorrect ? val : d.correctAnswer,
                                            };
                                          })
                                        );
                                      }}
                                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                    />
                                  ))}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <select
                                    aria-label={`Correct answer for draft ${idx + 1}`}
                                    value={draft.correctAnswer}
                                    onChange={(e) =>
                                      setAiDrafts((prev) =>
                                        prev.map((d, i) =>
                                          i === idx ? { ...d, correctAnswer: e.target.value } : d
                                        )
                                      )
                                    }
                                    className="px-2.5 py-1.5 text-xs rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-950 font-medium"
                                  >
                                    {draft.options.map((o, oIdx) => (
                                      <option key={oIdx} value={o}>
                                        Correct: {o}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="text"
                                    value={draft.explanation}
                                    onChange={(e) =>
                                      setAiDrafts((prev) =>
                                        prev.map((d, i) =>
                                          i === idx ? { ...d, explanation: e.target.value } : d
                                        )
                                      )
                                    }
                                    placeholder="Solution explanation"
                                    className="sm:col-span-2 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bulk Import Validation Report */}
                  {importReport && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="font-bold">
                          Bulk Import Report: {importReport.insertedCount} inserted,{' '}
                          {importReport.errorCount} rejected
                        </p>
                        <button type="button" onClick={() => setImportReport(null)}>
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      {importReport.errors.length > 0 && (
                        <ul className="list-disc pl-4 text-rose-700 dark:text-rose-300 space-y-0.5">
                          {importReport.errors.map((er, i) => (
                            <li key={i}>
                              Row {er.rowNumber}: {er.message}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Add Question Form + Live Preview */}
                  {showQForm && (
                    <form
                      onSubmit={handleCreateQuestion}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                    >
                      <h3 className="text-base font-bold">Create Olympiad Question</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                        <select
                          aria-label="Class"
                          value={newQ.classId}
                          onChange={(e) => setNewQ({ ...newQ, classId: e.target.value })}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {data.classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Subject"
                          value={newQ.subjectId}
                          onChange={(e) => {
                            const sId = e.target.value;
                            const firstChap = data.chapters.find((c) => c.subjectId === sId);
                            setNewQ({
                              ...newQ,
                              subjectId: sId,
                              chapterId: firstChap?.id || newQ.chapterId,
                            });
                          }}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {data.subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Chapter"
                          value={newQ.chapterId}
                          onChange={(e) => setNewQ({ ...newQ, chapterId: e.target.value })}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {data.chapters.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              {ch.name}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Question type"
                          value={newQ.type}
                          onChange={(e) => setNewQ({ ...newQ, type: e.target.value as QuestionType })}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="single_mcq">Single MCQ</option>
                          <option value="multiple_mcq">Multiple MCQ</option>
                          <option value="true_false">True / False</option>
                          <option value="fill_blank">Fill in the Blank</option>
                          <option value="numerical">Numerical</option>
                          <option value="image_mcq">Image MCQ</option>
                        </select>

                        <select
                          aria-label="Difficulty"
                          value={newQ.difficulty}
                          onChange={(e) =>
                            setNewQ({ ...newQ, difficulty: e.target.value as DifficultyLevel })
                          }
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="easy">Easy</option>
                          <option value="medium">Medium</option>
                          <option value="hard">Hard</option>
                          <option value="olympiad">Olympiad</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium mb-1">
                          Question Prompt (supports LaTeX $...$)
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={newQ.prompt}
                          onChange={(e) => setNewQ({ ...newQ, prompt: e.target.value })}
                          placeholder="e.g. Find the net force when mass is 5 kg and acceleration is 4 m/s^2."
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Mathematical Formula (optional KaTeX)
                          </label>
                          <input
                            type="text"
                            value={newQ.formula}
                            onChange={(e) => setNewQ({ ...newQ, formula: e.target.value })}
                            placeholder="$$F = m \cdot a$$"
                            className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Diagram Image Upload (PNG/JPG max 2MB)
                          </label>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleImageUpload}
                            className="text-xs"
                          />
                        </div>
                      </div>

                      {newQ.formula && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm">
                          <span className="text-xs text-slate-500 block mb-1">Formula Preview:</span>
                          <MathText text={newQ.formula} />
                        </div>
                      )}

                      {newQ.type !== 'numerical' && newQ.type !== 'fill_blank' && newQ.type !== 'true_false' && (
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Options (pipe-separated |)
                          </label>
                          <input
                            type="text"
                            value={newQ.optionsText}
                            onChange={(e) => setNewQ({ ...newQ, optionsText: e.target.value })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Correct Answer {newQ.type === 'multiple_mcq' ? '(pipe-separated |)' : ''}
                          </label>
                          <input
                            required
                            type="text"
                            value={newQ.correctAnswerText}
                            onChange={(e) => setNewQ({ ...newQ, correctAnswerText: e.target.value })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Marks</label>
                          <input
                            type="number"
                            min={1}
                            value={newQ.marks}
                            onChange={(e) => setNewQ({ ...newQ, marks: Number(e.target.value) })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Negative Marks</label>
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={newQ.negativeMarks}
                            onChange={(e) => setNewQ({ ...newQ, negativeMarks: Number(e.target.value) })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium mb-1">Solution Explanation</label>
                        <input
                          type="text"
                          value={newQ.explanation}
                          onChange={(e) => setNewQ({ ...newQ, explanation: e.target.value })}
                          placeholder="Step-by-step derivation shown after result publication"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowQForm(false)}
                          className="px-4 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                        >
                          Save Question
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Question List */}
                  <div className="space-y-3">
                    {filteredQuestions.map((q) => (
                      <div
                        key={q.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <p className="text-xs text-slate-500">
                            {q.subjectName} · {q.className} · {q.chapterName} · {q.type} ·{' '}
                            <span className="font-semibold uppercase">{q.difficulty}</span>
                          </p>
                          <div className="text-sm font-medium">
                            <MathText text={q.prompt} />
                          </div>
                          {q.formula && (
                            <div className="text-xs text-blue-700 dark:text-blue-300">
                              <MathText text={q.formula} />
                            </div>
                          )}
                          <p className="text-xs text-emerald-700 dark:text-emerald-400">
                            Answer: {formatAnswerDisplay(q.correctAnswer)}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete question ${q.id}`}
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: EXAMINATIONS & SCHEDULING */}
              {tab === 'exams' && (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-bold">Examinations & Scheduling</h2>
                    <button
                      type="button"
                      onClick={() => setShowExamForm((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                    >
                      <CalendarPlus className="w-4 h-4" />
                      <span>Create Examination</span>
                    </button>
                  </div>

                  {showExamForm && (
                    <form
                      onSubmit={handleCreateExam}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                    >
                      <h3 className="text-base font-bold">Configure New Examination Paper</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium mb-1">Examination Title</label>
                          <input
                            required
                            type="text"
                            value={newExam.title}
                            onChange={(e) => setNewExam({ ...newExam, title: e.target.value })}
                            placeholder="e.g. Optics & Mechanics Olympiad Qualifier"
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium mb-1">Description</label>
                          <input
                            type="text"
                            value={newExam.description}
                            onChange={(e) => setNewExam({ ...newExam, description: e.target.value })}
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <select
                          aria-label="Exam class"
                          value={newExam.classId}
                          onChange={(e) => setNewExam({ ...newExam, classId: e.target.value })}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {data.classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Exam subject"
                          value={newExam.subjectId}
                          onChange={(e) => setNewExam({ ...newExam, subjectId: e.target.value })}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {data.subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Exam mode"
                          value={newExam.mode}
                          onChange={(e) =>
                            setNewExam({ ...newExam, mode: e.target.value as 'practice' | 'scheduled' })
                          }
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="practice">Practice Mock</option>
                          <option value="scheduled">Scheduled Proctored</option>
                        </select>
                        <select
                          aria-label="Result publish mode"
                          value={newExam.resultPublishMode}
                          onChange={(e) =>
                            setNewExam({
                              ...newExam,
                              resultPublishMode: e.target.value as 'immediate' | 'manual',
                            })
                          }
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="immediate">Immediate Results</option>
                          <option value="manual">Manual Publish</option>
                        </select>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs mb-1">Duration (mins)</label>
                          <input
                            type="number"
                            min={1}
                            value={newExam.durationMinutes}
                            onChange={(e) =>
                              setNewExam({ ...newExam, durationMinutes: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs mb-1">Passing %</label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={newExam.passingPercentage}
                            onChange={(e) =>
                              setNewExam({ ...newExam, passingPercentage: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs mb-1">Max Attempts</label>
                          <input
                            type="number"
                            min={1}
                            value={newExam.maxAttempts}
                            onChange={(e) =>
                              setNewExam({ ...newExam, maxAttempts: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs mb-1">Violation Threshold</label>
                          <input
                            type="number"
                            min={1}
                            value={newExam.maxViolations}
                            onChange={(e) =>
                              setNewExam({ ...newExam, maxViolations: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-4 text-xs">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={newExam.negativeMarkingEnabled}
                            onChange={(e) =>
                              setNewExam({ ...newExam, negativeMarkingEnabled: e.target.checked })
                            }
                          />
                          Negative Marking
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={newExam.requireFullscreen}
                            onChange={(e) =>
                              setNewExam({ ...newExam, requireFullscreen: e.target.checked })
                            }
                          />
                          Require Fullscreen
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={newExam.autoSubmitOnViolation}
                            onChange={(e) =>
                              setNewExam({ ...newExam, autoSubmitOnViolation: e.target.checked })
                            }
                          />
                          Auto-Submit on Violation Limit
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={newExam.randomizeQuestions}
                            onChange={(e) =>
                              setNewExam({ ...newExam, randomizeQuestions: e.target.checked })
                            }
                          />
                          Randomize Order
                        </label>
                      </div>

                      <div>
                        <p className="text-xs font-semibold mb-2">
                          Select Questions from Bank ({newExam.questionIds.length} selected)
                        </p>
                        <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                          {data.questions.map((q) => {
                            const checked = newExam.questionIds.includes(q.id);
                            return (
                              <label
                                key={q.id}
                                className="flex items-start gap-2.5 p-2.5 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setNewExam((prev) => ({
                                      ...prev,
                                      questionIds: checked
                                        ? prev.questionIds.filter((id) => id !== q.id)
                                        : [...prev.questionIds, q.id],
                                    }))
                                  }
                                />
                                <span>
                                  <strong>[{q.subjectName}]</strong> {q.prompt.slice(0, 110)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowExamForm(false)}
                          className="px-4 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                        >
                          Publish Examination
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {data.exams.map((ex) => (
                      <div
                        key={ex.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div>
                          <p className="text-xs text-slate-500">
                            {ex.subjectName} · {ex.className} · {ex.mode.toUpperCase()} ·{' '}
                            {ex.resultsPublished ? 'Results Published' : 'Results Held'}
                          </p>
                          <h3 className="font-bold text-base mt-1">{ex.title}</h3>
                          <p className="text-xs text-slate-500 mt-1 tabular-nums">
                            {ex.questionCount} Qs · {ex.totalMarks} Marks · {ex.attemptCount} Attempts ·{' '}
                            {ex.flaggedCount} Flagged
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedExamId(ex.id);
                              setTab('analytics');
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-lg"
                          >
                            View Analytics
                          </button>
                          {!ex.resultsPublished && (
                            <button
                              type="button"
                              onClick={() => handlePublishExam(ex.id)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                            >
                              Publish Results
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: ANALYTICS, PROCTORING LOGS & PDF/EXCEL REPORTS */}
              {tab === 'analytics' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <select
                      aria-label="Select examination for analytics"
                      value={selectedExamId}
                      onChange={(e) => setSelectedExamId(e.target.value)}
                      className="px-3.5 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium"
                    >
                      {data.exams.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {ex.title}
                        </option>
                      ))}
                    </select>

                    {selectedExamId && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedFile(
                              `/api/teacher/exams/${selectedExamId}/report/pdf`,
                              `Exam_Report_${selectedExamId}.pdf`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download PDF Report</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedFile(
                              `/api/teacher/exams/${selectedExamId}/report/excel`,
                              `Exam_Report_${selectedExamId}.xlsx`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>Download Excel (.xlsx)</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {examAnalytics && (
                    <>
                      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                          <p className="text-xs text-slate-500">Total Attempts</p>
                          <p className="text-xl font-bold tabular-nums">{examAnalytics.summary.totalAttempts}</p>
                        </div>
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                          <p className="text-xs text-slate-500">Class Average</p>
                          <p className="text-xl font-bold tabular-nums">{examAnalytics.summary.avgPercentage}%</p>
                        </div>
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                          <p className="text-xs text-slate-500">Highest Score</p>
                          <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {examAnalytics.summary.highestPercentage}%
                          </p>
                        </div>
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                          <p className="text-xs text-slate-500">Lowest Score</p>
                          <p className="text-xl font-bold tabular-nums">{examAnalytics.summary.lowestPercentage}%</p>
                        </div>
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                          <p className="text-xs text-slate-500">Flagged Sessions</p>
                          <p className="text-xl font-bold tabular-nums text-amber-600">
                            {examAnalytics.summary.flaggedCount}
                          </p>
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                        <h3 className="text-base font-bold mb-4">Question-Wise Accuracy & Weak Topic Diagnostics</h3>
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={examAnalytics.questionStats}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                              <XAxis dataKey="chapterName" tick={{ fontSize: 11 }} />
                              <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Bar dataKey="accuracy" name="Correct %" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                        <h3 className="text-base font-bold mb-3">Student Attempts & Integrity Log</h3>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                                <th className="py-2 pr-3">Student</th>
                                <th className="py-2 px-3 text-right">Score</th>
                                <th className="py-2 px-3 text-right">Accuracy</th>
                                <th className="py-2 px-3 text-right">Flags</th>
                                <th className="py-2 px-3">Review</th>
                                <th className="py-2 pl-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {examAnalytics.attempts.map((a: any) => (
                                <tr key={a.attemptId}>
                                  <td className="py-2.5 pr-3">
                                    <p className="font-medium">{a.studentName}</p>
                                    <p className="text-xs text-slate-500">{a.studentEmail}</p>
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums">
                                    {a.percentage !== null ? `${a.percentage}%` : a.status}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums">
                                    {a.accuracy !== null ? `${a.accuracy}%` : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono">{a.violationCount}</td>
                                  <td className="py-2.5 px-3 text-xs uppercase font-semibold">{a.reviewStatus}</td>
                                  <td className="py-2.5 pl-3 text-right space-x-2">
                                    <button
                                      type="button"
                                      onClick={() => handleReviewAttempt(a.attemptId, 'cleared')}
                                      className="text-xs font-semibold text-emerald-700 hover:underline"
                                    >
                                      Clear
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleReviewAttempt(a.attemptId, 'invalidated')}
                                      className="text-xs font-semibold text-rose-700 hover:underline"
                                    >
                                      Invalidate
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
