import { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CheckCircle2,
  ClipboardList,
  Download,
  Home,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  PlayCircle,
  Send,
  Sparkles,
  Sun,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AiFeatureFlags,
  AiPerformanceReport,
  AiPracticeSession,
  AiTutorMessage,
  CertificateRecord,
  DifficultyLevel,
  Examination,
  NoticeItem,
  StudyMaterial,
  Subject,
  UserAccount,
} from '../shared/types';
import { apiFetch, downloadProtectedFile, formatAnswerDisplay } from '../utils/api';
import { MathText } from './MathText';

interface StudentDashboardData {
  profile: UserAccount;
  kpis: {
    totalAttempts: number;
    avgScore: number;
    highestScore: number;
    currentRank: number | null;
    avgAccuracy: number;
  };
  history: Array<{
    attemptId: string;
    examId: string;
    examTitle: string;
    totalMarks: number;
    obtainedMarks: number | null;
    percentage: number | null;
    accuracy: number | null;
    passed: boolean | null;
    resultsPublished: boolean;
    violationCount: number;
    reviewStatus: string;
    submittedAt: string;
  }>;
  subjectPerformance: Array<{ name: string; scorePercentage: number; accuracy: number }>;
  chapterPerformance: Array<{ name: string; scorePercentage: number; accuracy: number }>;
  exams: Array<Examination & { myAttempts: number; activeAttemptId: string | null }>;
  certificates: CertificateRecord[];
  notices: NoticeItem[];
  materials: StudyMaterial[];
  subjects: Subject[];
  aiFeatures: AiFeatureFlags;
  aiQuotaUsedToday: number;
}

interface StudentDashboardProps {
  user: UserAccount;
  theme: 'light' | 'dark';
  initialResultAttemptId?: string | null;
  onToggleTheme: () => void;
  onStartExam: (exam: Examination) => void;
  onGoHome: () => void;
  onLogout: () => void;
}

export function StudentDashboard({
  user,
  theme,
  initialResultAttemptId,
  onToggleTheme,
  onStartExam,
  onGoHome,
  onLogout,
}: StudentDashboardProps) {
  const [tab, setTab] = useState<
    'overview' | 'exams' | 'results' | 'ai_tutor' | 'ai_coach' | 'materials' | 'certificates'
  >('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedResult, setSelectedResult] = useState<any | null>(null);
  const [resultLoading, setResultLoading] = useState(false);

  // AI Explanation state (per question in published results)
  const [aiExplanations, setAiExplanations] = useState<
    Record<
      string,
      {
        coreConcept: string;
        whyMissed: string;
        stepByStepSolution: string;
        examTip: string;
      }
    >
  >({});
  const [explainLoadingId, setExplainLoadingId] = useState<string | null>(null);
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});

  // AI Tutor state
  const [tutorMessages, setTutorMessages] = useState<AiTutorMessage[]>([]);
  const [tutorInput, setTutorInput] = useState('');
  const [tutorSubject, setTutorSubject] = useState('');
  const [tutorIncludePractice, setTutorIncludePractice] = useState(false);
  const [tutorLoading, setTutorLoading] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [tutorQuizAnswers, setTutorQuizAnswers] = useState<Record<string, string>>({});

  // AI Performance Analyzer state
  const [perfReport, setPerfReport] = useState<AiPerformanceReport | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  const [perfError, setPerfError] = useState<string | null>(null);

  // AI Practice Generator state
  const [practiceForm, setPracticeForm] = useState({
    subjectId: '',
    topic: '',
    difficulty: 'medium' as DifficultyLevel,
    count: 5,
  });
  const [practiceSession, setPracticeSession] = useState<AiPracticeSession | null>(null);
  const [practiceAnswers, setPracticeAnswers] = useState<Record<string, string>>({});
  const [practiceSubmitted, setPracticeSubmitted] = useState(false);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const [practiceError, setPracticeError] = useState<string | null>(null);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StudentDashboardData>('/api/student/dashboard');
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load student dashboard.');
    } finally {
      setLoading(false);
    }
  }

  async function loadTutorHistory() {
    try {
      const res = await apiFetch<{ messages: AiTutorMessage[] }>('/api/student/ai/tutor/history');
      setTutorMessages(res.messages);
    } catch {
      // silent if initial fetch skipped
    }
  }

  async function openResultDetail(attemptId: string) {
    setTab('results');
    setResultLoading(true);
    setAiExplanations({});
    setExplainErrors({});
    try {
      const res = await apiFetch(`/api/student/results/${attemptId}`);
      setSelectedResult(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setResultLoading(false);
    }
  }

  async function handleExplainQuestion(attemptId: string, questionId: string) {
    setExplainLoadingId(questionId);
    setExplainErrors((prev) => {
      const copy = { ...prev };
      delete copy[questionId];
      return copy;
    });
    try {
      const res = await apiFetch<{
        coreConcept: string;
        whyMissed: string;
        stepByStepSolution: string;
        examTip: string;
        quotaUsedToday: number;
      }>('/api/student/ai/explain-question', {
        method: 'POST',
        body: { attemptId, questionId },
      });
      setAiExplanations((prev) => ({
        ...prev,
        [questionId]: {
          coreConcept: res.coreConcept,
          whyMissed: res.whyMissed,
          stepByStepSolution: res.stepByStepSolution,
          examTip: res.examTip,
        },
      }));
      setData((prev) => (prev ? { ...prev, aiQuotaUsedToday: res.quotaUsedToday } : prev));
    } catch (err: any) {
      setExplainErrors((prev) => ({
        ...prev,
        [questionId]: err.message || 'Unable to generate explanation.',
      }));
    } finally {
      setExplainLoadingId(null);
    }
  }

  async function handleTutorSend(e?: React.FormEvent, presetText?: string) {
    if (e) e.preventDefault();
    const message = (presetText ?? tutorInput).trim();
    if (!message || tutorLoading) return;
    setTutorError(null);
    setTutorLoading(true);
    try {
      const res = await apiFetch<{
        userMessage: AiTutorMessage;
        assistantMessage: AiTutorMessage;
        quotaUsedToday: number;
      }>('/api/student/ai/tutor', {
        method: 'POST',
        body: {
          message,
          subjectName: tutorSubject || undefined,
          includePracticeQuestion: tutorIncludePractice,
        },
      });
      setTutorMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (!presetText) setTutorInput('');
      setData((prev) => (prev ? { ...prev, aiQuotaUsedToday: res.quotaUsedToday } : prev));
    } catch (err: any) {
      setTutorError(err.message || 'AI Tutor request failed.');
    } finally {
      setTutorLoading(false);
    }
  }

  async function handleClearTutorHistory() {
    try {
      await apiFetch('/api/student/ai/tutor/history', { method: 'DELETE' });
      setTutorMessages([]);
    } catch (err: any) {
      setTutorError(err.message);
    }
  }

  async function handleRunPerformanceAnalysis() {
    setPerfError(null);
    setPerfLoading(true);
    try {
      const res = await apiFetch<{ report: AiPerformanceReport; quotaUsedToday: number }>(
        '/api/student/ai/performance-analyze',
        { method: 'POST', body: {} }
      );
      setPerfReport(res.report);
      setData((prev) => (prev ? { ...prev, aiQuotaUsedToday: res.quotaUsedToday } : prev));
    } catch (err: any) {
      setPerfError(err.message || 'Performance analysis failed.');
    } finally {
      setPerfLoading(false);
    }
  }

  async function handleGeneratePractice(e: React.FormEvent) {
    e.preventDefault();
    setPracticeError(null);
    setPracticeLoading(true);
    try {
      const res = await apiFetch<{ session: AiPracticeSession; quotaUsedToday: number }>(
        '/api/student/ai/practice-generate',
        {
          method: 'POST',
          body: {
            subjectId: practiceForm.subjectId || undefined,
            topic: practiceForm.topic || undefined,
            difficulty: practiceForm.difficulty,
            count: Number(practiceForm.count),
          },
        }
      );
      setPracticeSession(res.session);
      setPracticeAnswers({});
      setPracticeSubmitted(false);
      setData((prev) => (prev ? { ...prev, aiQuotaUsedToday: res.quotaUsedToday } : prev));
    } catch (err: any) {
      setPracticeError(err.message || 'Failed to generate AI practice quiz.');
    } finally {
      setPracticeLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    loadTutorHistory();
  }, []);

  useEffect(() => {
    if (initialResultAttemptId) {
      openResultDetail(initialResultAttemptId);
    }
  }, [initialResultAttemptId]);

  const navItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'exams', label: 'Mock & Scheduled Exams', icon: ClipboardList },
    { id: 'results', label: 'Results & Analytics', icon: BarChart3 },
    { id: 'ai_tutor', label: 'AI Science Tutor', icon: Bot },
    { id: 'ai_coach', label: 'AI Study Coach', icon: Sparkles },
    { id: 'materials', label: 'Study Materials', icon: BookOpen },
    { id: 'certificates', label: 'Certificates', icon: Award },
  ] as const;

  const progressChartData = (data?.history ?? [])
    .filter((h) => h.resultsPublished && h.percentage !== null)
    .slice()
    .reverse()
    .map((h, i) => ({
      label: `#${i + 1}`,
      exam: h.examTitle.slice(0, 18),
      percentage: h.percentage,
      accuracy: h.accuracy,
    }));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      {/* Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          {!sidebarCollapsed && (
            <span className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
              Science Olympians
            </span>
          )}
          <button
            type="button"
            aria-label="Toggle sidebar"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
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
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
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

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open mobile navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Welcome back, {user.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.className || 'Class 10'} · {user.schoolName || 'Science Olympians Scholar'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setTab('exams')}
              className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
            >
              Take Mock Test
            </button>
          </div>
        </header>

        {/* Mobile Nav Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 lg:hidden flex">
            <div className="w-64 bg-white dark:bg-slate-900 h-full p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                  <span className="font-bold">Student Portal</span>
                  <button type="button" onClick={() => setMobileNavOpen(false)}>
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
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Icon className="w-4 h-4" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <div className="space-y-1 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={onGoHome} className="w-full text-left px-3 py-2 text-sm">
                  Public Website
                </button>
                <button type="button" onClick={onLogout} className="w-full text-left px-3 py-2 text-sm text-rose-600">
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1280px] w-full mx-auto space-y-6">
          {error && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-24 rounded-xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse" />
              ))}
            </div>
          ) : (
            data && (
              <>
                {/* TAB 1: OVERVIEW */}
                {tab === 'overview' && (
                  <div className="space-y-6">
                    {/* 5 KPI Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                        <p className="text-xs text-slate-500">Exams Attempted</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums">{data.kpis.totalAttempts}</p>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                        <p className="text-xs text-slate-500">Average Score</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums">{data.kpis.avgScore}%</p>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                        <p className="text-xs text-slate-500">Highest Score</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-400">
                          {data.kpis.highestScore}%
                        </p>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                        <p className="text-xs text-slate-500">Current Rank</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-violet-700 dark:text-violet-400">
                          {data.kpis.currentRank ? `#${data.kpis.currentRank}` : '—'}
                        </p>
                      </div>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                        <p className="text-xs text-slate-500">Overall Accuracy</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums">{data.kpis.avgAccuracy}%</p>
                      </div>
                    </div>

                    {/* Interactive Charts */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                        <h2 className="text-base font-bold mb-4">Score & Accuracy Progression</h2>
                        <div className="h-64">
                          {progressChartData.length === 0 ? (
                            <p className="text-sm text-slate-500 py-16 text-center">
                              Complete your first exam to see progression trends.
                            </p>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={progressChartData}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                                <XAxis dataKey="exam" tick={{ fontSize: 11 }} />
                                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                                <Tooltip />
                                <Area
                                  type="monotone"
                                  dataKey="percentage"
                                  name="Score %"
                                  stroke="#1d4ed8"
                                  fill="#3b82f6"
                                  fillOpacity={0.2}
                                />
                                <Area
                                  type="monotone"
                                  dataKey="accuracy"
                                  name="Accuracy %"
                                  stroke="#7c3aed"
                                  fill="#8b5cf6"
                                  fillOpacity={0.12}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                        <h2 className="text-base font-bold mb-4">Subject-Wise Performance</h2>
                        <div className="h-64">
                          {data.subjectPerformance.length === 0 ? (
                            <p className="text-sm text-slate-500 py-16 text-center">
                              Subject mastery appears after graded attempts.
                            </p>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={data.subjectPerformance}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                                <Tooltip />
                                <Bar dataKey="scorePercentage" name="Score %" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                                <Bar dataKey="accuracy" name="Accuracy %" fill="#6d28d9" radius={[6, 6, 0, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Chapter Mastery + Announcements + Recommended Tests */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                        <h2 className="text-base font-bold mb-4">Recent Examination History</h2>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                                <th className="py-2 pr-3">Examination</th>
                                <th className="py-2 px-3 text-right">Score</th>
                                <th className="py-2 px-3 text-right">Accuracy</th>
                                <th className="py-2 pl-3 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {data.history.map((h) => (
                                <tr key={h.attemptId}>
                                  <td className="py-3 pr-3">
                                    <p className="font-medium">{h.examTitle}</p>
                                    <p className="text-xs text-slate-500 tabular-nums">
                                      {new Date(h.submittedAt).toLocaleDateString()}
                                    </p>
                                  </td>
                                  <td className="py-3 px-3 text-right tabular-nums font-semibold">
                                    {h.resultsPublished ? `${h.percentage}%` : 'Pending'}
                                  </td>
                                  <td className="py-3 px-3 text-right tabular-nums">
                                    {h.resultsPublished ? `${h.accuracy}%` : '—'}
                                  </td>
                                  <td className="py-3 pl-3 text-right">
                                    <button
                                      type="button"
                                      aria-label={`View analysis for ${h.examTitle}`}
                                      onClick={() => openResultDetail(h.attemptId)}
                                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                                    >
                                      View Analysis
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                        <div className="flex items-center gap-2">
                          <Bell className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                          <h2 className="text-base font-bold">Latest Notices</h2>
                        </div>
                        <div className="space-y-3">
                          {data.notices.slice(0, 3).map((n) => (
                            <div
                              key={n.id}
                              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                            >
                              <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase">
                                {n.category}
                              </p>
                              <p className="text-sm font-semibold mt-0.5">{n.title}</p>
                              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                                {n.content}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: EXAMS */}
                {tab === 'exams' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {data.exams.map((ex) => {
                      const attemptsLeft = Math.max(0, ex.maxAttempts - ex.myAttempts);
                      return (
                        <div
                          key={ex.id}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-4"
                        >
                          <div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {ex.subjectName} · {ex.className} ·{' '}
                              {ex.mode === 'scheduled' ? 'Scheduled Proctored' : 'Practice Mock'}
                            </p>
                            <h3 className="text-lg font-bold mt-1">{ex.title}</h3>
                            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5">
                              {ex.description}
                            </p>
                          </div>
                          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                            <div className="text-xs text-slate-500 tabular-nums">
                              {ex.durationMinutes} mins · {ex.questionCount} Qs · Attempts left:{' '}
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {attemptsLeft}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={!ex.activeAttemptId && attemptsLeft <= 0}
                              aria-label={`${ex.activeAttemptId ? 'Resume' : 'Start'} ${ex.title}`}
                              onClick={() => onStartExam(ex)}
                              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-lg"
                            >
                              {ex.activeAttemptId
                                ? 'Resume Active Session'
                                : attemptsLeft > 0
                                  ? 'Start Exam'
                                  : 'Max Attempts Used'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* TAB 3: RESULTS & DETAILED ANALYTICS */}
                {tab === 'results' && (
                  <div className="space-y-6">
                    {resultLoading && <p className="text-sm text-slate-500">Loading detailed report...</p>}

                    {selectedResult ? (
                      selectedResult.published === false ? (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
                          <h3 className="text-lg font-bold">{selectedResult.examTitle}</h3>
                          <p className="text-sm text-slate-600 dark:text-slate-300">
                            {selectedResult.message}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-6">
                          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                              <div>
                                <p className="text-xs text-slate-500">Official Examination Scorecard</p>
                                <h2 className="text-2xl font-bold mt-0.5">{selectedResult.examTitle}</h2>
                              </div>
                              <div className="flex items-center gap-3">
                                {selectedResult.certificateId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      downloadProtectedFile(
                                        `/api/student/certificates/${selectedResult.certificateId}/pdf`,
                                        `Certificate_${selectedResult.attemptId}.pdf`
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Download Certificate (PDF)</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedResult(null)}
                                  className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-700 rounded-lg"
                                >
                                  All Results
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 mt-5 tabular-nums">
                              <div>
                                <p className="text-xs text-slate-500">Obtained Marks</p>
                                <p className="text-xl font-bold">
                                  {selectedResult.obtainedMarks} / {selectedResult.totalMarks}
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Percentage</p>
                                <p className="text-xl font-bold text-blue-700 dark:text-blue-400">
                                  {selectedResult.percentage}%
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Class Average</p>
                                <p className="text-xl font-bold">{selectedResult.classAveragePercentage}%</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Rank / Percentile</p>
                                <p className="text-xl font-bold">
                                  #{selectedResult.rank} · {selectedResult.percentile}%ile
                                </p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Accuracy</p>
                                <p className="text-xl font-bold">{selectedResult.accuracy}%</p>
                              </div>
                              <div>
                                <p className="text-xs text-slate-500">Correct / Wrong</p>
                                <p className="text-xl font-bold">
                                  {selectedResult.correctCount} / {selectedResult.incorrectCount}
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Question-by-Question Review */}
                          <div className="space-y-4">
                            <h3 className="text-base font-bold">Question Review & Solutions</h3>
                            {selectedResult.questionReview.map((q: any, idx: number) => (
                              <div
                                key={q.id}
                                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5"
                              >
                                <div className="flex items-center justify-between gap-3 text-xs">
                                  <span className="font-semibold text-slate-500">
                                    Q{idx + 1} · {q.subjectName} · {q.chapterName}
                                  </span>
                                  <span
                                    className={`font-semibold ${
                                      q.status === 'correct'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : q.status === 'incorrect'
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {q.status.toUpperCase()} ({q.awardedMarks >= 0 ? `+${q.awardedMarks}` : q.awardedMarks} marks)
                                  </span>
                                </div>
                                <div className="text-sm font-medium">
                                  <MathText text={q.prompt} />
                                </div>
                                {q.formula && <MathText text={q.formula} />}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
                                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                                    <span className="text-slate-500 block mb-0.5">Your Answer:</span>
                                    <span className="font-semibold">
                                      {formatAnswerDisplay(q.studentAnswer)}
                                    </span>
                                  </div>
                                  <div className="p-3 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                                    <span className="text-emerald-800 dark:text-emerald-300 block mb-0.5">
                                      Correct Answer:
                                    </span>
                                    <span className="font-semibold text-emerald-900 dark:text-emerald-100">
                                      {formatAnswerDisplay(q.correctAnswer)}
                                    </span>
                                  </div>
                                </div>
                                {q.explanation && (
                                  <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                                    Official Explanation: {q.explanation}
                                  </p>
                                )}

                                {/* AI Post-Publication Explanation System */}
                                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    {data.aiFeatures?.explanation ? (
                                      <button
                                        type="button"
                                        disabled={explainLoadingId === q.id}
                                        onClick={() => handleExplainQuestion(selectedResult.attemptId, q.id)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/50 hover:bg-violet-100 dark:hover:bg-violet-900/50 border border-violet-200 dark:border-violet-800 rounded-lg disabled:opacity-50"
                                      >
                                        {explainLoadingId === q.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Sparkles className="w-3.5 h-3.5" />
                                        )}
                                        <span>
                                          {explainLoadingId === q.id
                                            ? 'Generating AI Breakdown...'
                                            : aiExplanations[q.id]
                                              ? 'Regenerate AI Explanation'
                                              : 'Explain with AI'}
                                        </span>
                                      </button>
                                    ) : (
                                      <span className="text-xs text-slate-400">
                                        AI Question Explanations disabled by administrator.
                                      </span>
                                    )}
                                  </div>

                                  {explainErrors[q.id] && (
                                    <p className="text-xs text-rose-700 dark:text-rose-300">
                                      {explainErrors[q.id]}
                                    </p>
                                  )}

                                  {aiExplanations[q.id] && (
                                    <div className="p-3.5 rounded-xl bg-violet-50/60 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800/70 space-y-2 text-xs">
                                      <p className="font-bold text-violet-900 dark:text-violet-200">
                                        Core Concept: {aiExplanations[q.id].coreConcept}
                                      </p>
                                      {aiExplanations[q.id].whyMissed && (
                                        <div className="text-slate-700 dark:text-slate-300">
                                          <span className="font-semibold">Diagnosis: </span>
                                          <MathText text={aiExplanations[q.id].whyMissed} />
                                        </div>
                                      )}
                                      <div className="text-slate-700 dark:text-slate-200">
                                        <span className="font-semibold">Step-by-Step Solution: </span>
                                        <MathText text={aiExplanations[q.id].stepByStepSolution} />
                                      </div>
                                      {aiExplanations[q.id].examTip && (
                                        <p className="text-violet-800 dark:text-violet-300 font-medium">
                                          Olympiad Tip: {aiExplanations[q.id].examTip}
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                        <h2 className="text-base font-bold mb-4">All Attempted Examinations</h2>
                        {data.history.length === 0 ? (
                          <p className="text-sm text-slate-500">No examinations attempted yet.</p>
                        ) : (
                          <div className="divide-y divide-slate-200 dark:divide-slate-800">
                            {data.history.map((h) => (
                              <div key={h.attemptId} className="py-3.5 flex items-center justify-between gap-4">
                                <div>
                                  <p className="font-semibold text-sm">{h.examTitle}</p>
                                  <p className="text-xs text-slate-500 tabular-nums">
                                    Submitted {new Date(h.submittedAt).toLocaleString()} · Flags: {h.violationCount}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Open report for ${h.examTitle}`}
                                  onClick={() => openResultDetail(h.attemptId)}
                                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                                >
                                  Open Report
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: AI SCIENCE TUTOR */}
                {tab === 'ai_tutor' && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col min-h-[540px]">
                    <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-700 dark:text-blue-300">
                          <Bot className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-base font-bold">AI Science Tutor ({user.className || 'Class 10'})</h2>
                          <p className="text-xs text-slate-500 tabular-nums">
                            Concept explanations, examples, and instant practice questions · Daily quota: {data.aiQuotaUsedToday} / {data.aiFeatures.dailyUserQuota}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Tutor subject focus"
                          value={tutorSubject}
                          onChange={(e) => setTutorSubject(e.target.value)}
                          className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="">All Science Subjects</option>
                          {data.subjects.map((s) => (
                            <option key={s.id} value={s.name}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        {tutorMessages.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearTutorHistory}
                            aria-label="Clear tutor conversation"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {!data.aiFeatures.tutor ? (
                      <div className="p-8 text-center text-sm text-amber-800 dark:text-amber-300">
                        AI Science Tutor is currently disabled by the platform administrator.
                      </div>
                    ) : (
                      <>
                        <div className="flex-1 p-4 sm:p-5 space-y-4 overflow-y-auto max-h-[460px]">
                          {tutorMessages.length === 0 ? (
                            <div className="py-8 text-center space-y-4 max-w-xl mx-auto">
                              <p className="text-sm text-slate-600 dark:text-slate-300">
                                Ask any Physics, Chemistry, Biology, Mathematics, or Astronomy question tailored for {user.className || 'Class 10'}.
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                                {[
                                  "Explain Snell's Law and why violet light bends more in a prism.",
                                  'Why does Chlorine have higher electron affinity than Fluorine?',
                                  'Give me an example and practice question on Kepler’s Third Law.',
                                  'How do I calculate molarity of an NaCl solution step-by-step?',
                                ].map((sample) => (
                                  <button
                                    key={sample}
                                    type="button"
                                    onClick={() => handleTutorSend(undefined, sample)}
                                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-blue-400 text-xs text-slate-700 dark:text-slate-200 transition-colors"
                                  >
                                    {sample}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            tutorMessages.map((msg) => (
                              <div
                                key={msg.id}
                                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                              >
                                <div
                                  className={`max-w-[85%] rounded-2xl p-4 text-sm space-y-3 ${
                                    msg.role === 'user'
                                      ? 'bg-blue-700 text-white'
                                      : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  <div className="leading-relaxed whitespace-pre-wrap">
                                    <MathText text={msg.content} />
                                  </div>

                                  {msg.suggestedQuestion && (
                                    <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-800 space-y-2 text-xs">
                                      <p className="font-bold text-violet-700 dark:text-violet-300">
                                        Practice Check:
                                      </p>
                                      <div className="font-medium">
                                        <MathText text={msg.suggestedQuestion.prompt} />
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                        {msg.suggestedQuestion.options.map((opt) => {
                                          const picked = tutorQuizAnswers[msg.id];
                                          const isChosen = picked === opt;
                                          const isRight = opt === msg.suggestedQuestion!.correctAnswer;
                                          return (
                                            <button
                                              key={opt}
                                              type="button"
                                              onClick={() =>
                                                setTutorQuizAnswers((prev) => ({ ...prev, [msg.id]: opt }))
                                              }
                                              className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                                                picked
                                                  ? isRight
                                                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 font-semibold'
                                                    : isChosen
                                                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200'
                                                      : 'border-slate-200 dark:border-slate-800 opacity-70'
                                                  : 'border-slate-200 dark:border-slate-700 hover:border-blue-500'
                                              }`}
                                            >
                                              <MathText text={opt} />
                                            </button>
                                          );
                                        })}
                                      </div>
                                      {tutorQuizAnswers[msg.id] && (
                                        <p className="text-slate-600 dark:text-slate-300 pt-1">
                                          <span className="font-semibold">Explanation: </span>
                                          <MathText text={msg.suggestedQuestion.explanation} />
                                        </p>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                          {tutorError && (
                            <p className="text-xs text-rose-700 dark:text-rose-300">{tutorError}</p>
                          )}
                          <form onSubmit={(e) => handleTutorSend(e)} className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={tutorInput}
                              onChange={(e) => setTutorInput(e.target.value)}
                              placeholder="Ask your science question..."
                              className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <div className="flex items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={tutorIncludePractice}
                                  onChange={(e) => setTutorIncludePractice(e.target.checked)}
                                />
                                <span>Add practice Q</span>
                              </label>
                              <button
                                type="submit"
                                disabled={tutorLoading || tutorInput.trim().length < 2}
                                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl whitespace-nowrap"
                              >
                                {tutorLoading ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Send className="w-4 h-4" />
                                )}
                                <span>{tutorLoading ? 'Thinking...' : 'Ask Tutor'}</span>
                              </button>
                            </div>
                          </form>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* TAB: AI STUDY COACH (PERFORMANCE ANALYZER + PERSONALIZED PRACTICE GENERATOR) */}
                {tab === 'ai_coach' && (
                  <div className="space-y-6">
                    {/* 1. AI Performance Analyzer */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <BarChart3 className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                            <h2 className="text-lg font-bold">AI Performance Analyzer</h2>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Diagnoses your real strengths, weak subjects, weak chapters, and study plan strictly from published database results.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={perfLoading || !data.aiFeatures.analyzer}
                          onClick={handleRunPerformanceAnalysis}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl"
                        >
                          {perfLoading ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Sparkles className="w-4 h-4" />
                          )}
                          <span>{perfLoading ? 'Analyzing Results...' : 'Analyze My Performance'}</span>
                        </button>
                      </div>

                      {!data.aiFeatures.analyzer && (
                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                          AI Performance Analyzer is currently disabled by the platform administrator.
                        </div>
                      )}

                      {perfError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                          {perfError}
                        </div>
                      )}

                      {perfReport && (
                        <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                              <p className="text-xs text-slate-500">Published Exams Analyzed</p>
                              <p className="text-lg font-bold">{perfReport.statsSnapshot.examsCount}</p>
                            </div>
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                              <p className="text-xs text-slate-500">Real Avg Score</p>
                              <p className="text-lg font-bold text-blue-700 dark:text-blue-400">
                                {perfReport.statsSnapshot.avgPercentage}%
                              </p>
                            </div>
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                              <p className="text-xs text-slate-500">Real Highest Score</p>
                              <p className="text-lg font-bold">{perfReport.statsSnapshot.highestPercentage}%</p>
                            </div>
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                              <p className="text-xs text-slate-500">Real Accuracy</p>
                              <p className="text-lg font-bold">{perfReport.statsSnapshot.avgAccuracy}%</p>
                            </div>
                          </div>

                          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                            {perfReport.summary}
                          </p>

                          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                            <div className="p-4 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 space-y-2">
                              <h3 className="text-xs font-bold uppercase text-emerald-800 dark:text-emerald-300">
                                Verified Strengths
                              </h3>
                              <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                                {perfReport.strengths.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>

                            <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 space-y-2">
                              <h3 className="text-xs font-bold uppercase text-amber-800 dark:text-amber-300">
                                Weak Subjects
                              </h3>
                              <div className="space-y-2 text-xs">
                                {perfReport.weakSubjects.map((ws, i) => (
                                  <div key={i}>
                                    <p className="font-semibold tabular-nums">
                                      {ws.subject} ({ws.currentScore}% score · {ws.accuracy}% acc)
                                    </p>
                                    <p className="text-slate-600 dark:text-slate-300">{ws.diagnosis}</p>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="p-4 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 space-y-2">
                              <h3 className="text-xs font-bold uppercase text-rose-800 dark:text-rose-300">
                                Priority Weak Chapters
                              </h3>
                              <div className="space-y-2 text-xs">
                                {perfReport.weakChapters.map((wc, i) => (
                                  <div key={i}>
                                    <p className="font-semibold tabular-nums">
                                      {wc.chapter} ({wc.accuracy}% acc)
                                    </p>
                                    <p className="text-slate-600 dark:text-slate-300">{wc.recommendation}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="space-y-3">
                            <h3 className="text-sm font-bold">Suggested Personalized Study Plan</h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              {perfReport.studyPlan.map((step, i) => (
                                <div
                                  key={i}
                                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                                >
                                  <p className="text-xs font-bold text-blue-700 dark:text-blue-400">
                                    {step.phase}
                                  </p>
                                  <p className="text-sm font-semibold">{step.focus}</p>
                                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                                    {step.actionItems.map((act, idx) => (
                                      <li key={idx}>{act}</li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. AI Practice Generator (Isolated from Official Exam Results) */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-violet-700 dark:text-violet-400" />
                            <h2 className="text-lg font-bold">AI Personalized Practice Generator</h2>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Generates targeted practice sets from your class ({user.className || 'Class 10'}) and weakest chapters. Practice scores never alter official examination records.
                          </p>
                        </div>
                      </div>

                      {!data.aiFeatures.practice ? (
                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                          AI Practice Generator is currently disabled by the platform administrator.
                        </div>
                      ) : (
                        <form onSubmit={handleGeneratePractice} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                          <select
                            aria-label="Practice subject"
                            value={practiceForm.subjectId}
                            onChange={(e) => setPracticeForm({ ...practiceForm, subjectId: e.target.value })}
                            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="">Auto (Weakest Chapters)</option>
                            {data.subjects.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={practiceForm.topic}
                            onChange={(e) => setPracticeForm({ ...practiceForm, topic: e.target.value })}
                            placeholder="Optional focus topic..."
                            className="lg:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <div className="flex gap-2">
                            <select
                              aria-label="Practice difficulty"
                              value={practiceForm.difficulty}
                              onChange={(e) =>
                                setPracticeForm({
                                  ...practiceForm,
                                  difficulty: e.target.value as DifficultyLevel,
                                })
                              }
                              className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              <option value="easy">Easy</option>
                              <option value="medium">Medium</option>
                              <option value="hard">Hard</option>
                              <option value="olympiad">Olympiad</option>
                            </select>
                            <input
                              aria-label="Practice question count"
                              type="number"
                              min={3}
                              max={8}
                              value={practiceForm.count}
                              onChange={(e) =>
                                setPracticeForm({ ...practiceForm, count: Number(e.target.value) })
                              }
                              className="w-16 px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={practiceLoading}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-violet-700 hover:bg-violet-800 disabled:opacity-50 rounded-lg"
                          >
                            {practiceLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            <span>{practiceLoading ? 'Building Set...' : 'Generate Practice'}</span>
                          </button>
                        </form>
                      )}

                      {practiceError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                          {practiceError}
                        </div>
                      )}

                      {practiceSession && (
                        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h3 className="text-base font-bold">{practiceSession.title}</h3>
                              <p className="text-xs text-slate-500">
                                Target Focus: {practiceSession.focusAreas.join(' · ')}
                              </p>
                            </div>
                            {practiceSubmitted && (
                              <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-900 dark:text-emerald-200 tabular-nums">
                                Self-Practice Score:{' '}
                                {
                                  practiceSession.questions.filter(
                                    (q) => practiceAnswers[q.tempId] === q.correctAnswer
                                  ).length
                                }{' '}
                                / {practiceSession.questions.length}
                              </div>
                            )}
                          </div>

                          <div className="space-y-4">
                            {practiceSession.questions.map((q, idx) => {
                              const picked = practiceAnswers[q.tempId];
                              return (
                                <div
                                  key={q.tempId}
                                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
                                >
                                  <p className="text-xs font-semibold text-slate-500 uppercase">
                                    Practice Q{idx + 1} · {q.difficulty}
                                  </p>
                                  <div className="text-sm font-medium">
                                    <MathText text={q.prompt} />
                                  </div>
                                  {q.formula && <MathText text={q.formula} />}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                    {q.options.map((opt) => {
                                      const isSelected = picked === opt;
                                      const isCorrect = opt === q.correctAnswer;
                                      return (
                                        <button
                                          key={opt}
                                          type="button"
                                          disabled={practiceSubmitted}
                                          onClick={() =>
                                            setPracticeAnswers((prev) => ({ ...prev, [q.tempId]: opt }))
                                          }
                                          className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                                            practiceSubmitted
                                              ? isCorrect
                                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-semibold'
                                                : isSelected
                                                  ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
                                                  : 'border-slate-200 dark:border-slate-800 opacity-70'
                                              : isSelected
                                                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 font-semibold'
                                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400'
                                          }`}
                                        >
                                          <MathText text={opt} />
                                        </button>
                                      );
                                    })}
                                  </div>
                                  {practiceSubmitted && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                                      <span className="font-semibold">Explanation: </span>
                                      <MathText text={q.explanation} />
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex justify-end gap-2">
                            {!practiceSubmitted ? (
                              <button
                                type="button"
                                onClick={() => setPracticeSubmitted(true)}
                                className="px-5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                              >
                                Check Practice Answers
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setPracticeAnswers({});
                                  setPracticeSubmitted(false);
                                }}
                                className="px-4 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg"
                              >
                                Retry Same Set
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 4: STUDY MATERIALS */}
                {tab === 'materials' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {data.materials.map((m) => (
                      <div
                        key={m.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-start justify-between gap-4"
                      >
                        <div>
                          <p className="text-xs text-slate-500">
                            {m.subjectName} · {m.className} · {m.materialType.toUpperCase()}
                          </p>
                          <h3 className="font-bold text-base mt-1">{m.title}</h3>
                          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{m.description}</p>
                        </div>
                        {m.materialType === 'video' ? (
                          <a
                            href={m.resourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg shrink-0"
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            <span>Watch</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Download ${m.title} PDF`}
                            onClick={() =>
                              downloadProtectedFile(
                                `/api/student/materials/${m.id}/download`,
                                `${m.id}_notes.pdf`
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* TAB 5: CERTIFICATES */}
                {tab === 'certificates' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    {data.certificates.length === 0 ? (
                      <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
                        <Trophy className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                        <p className="text-sm text-slate-500">
                          Pass published Olympiad examinations to earn verifiable merit certificates.
                        </p>
                      </div>
                    ) : (
                      data.certificates.map((cert) => (
                        <div
                          key={cert.id}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-4"
                        >
                          <div>
                            <p className="text-xs font-mono text-violet-700 dark:text-violet-400">
                              {cert.verificationCode}
                            </p>
                            <h3 className="text-lg font-bold mt-1">{cert.examTitle}</h3>
                            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                              Score: {cert.scorePercentage}% · Rank #{cert.rank} · Issued{' '}
                              {new Date(cert.issuedAt).toLocaleDateString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Download certificate for ${cert.examTitle}`}
                            onClick={() =>
                              downloadProtectedFile(
                                `/api/student/certificates/${cert.id}/pdf`,
                                `Certificate_${cert.verificationCode}.pdf`
                              )
                            }
                            className="self-start inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download Official PDF</span>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </>
            )
          )}
        </main>
      </div>
    </div>
  );
}
