import { useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './utils/api';
import type { Examination, UserAccount, UserRole } from './shared/types';
import { LandingPage, type PublicOverviewData } from './components/LandingPage';
import { AuthPortal } from './components/AuthPortal';
import { StudentDashboard } from './components/StudentDashboard';
import { TeacherDashboard } from './components/TeacherDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { ExamEngine } from './components/ExamEngine';

type ViewState = 'landing' | 'auth' | 'dashboard' | 'exam';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('so_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('so_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const [view, setView] = useState<ViewState>('landing');
  const [overview, setOverview] = useState<PublicOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [user, setUser] = useState<UserAccount | null>(null);
  const [adminClaimRequired, setAdminClaimRequired] = useState(false);
  const [requireBootstrapPasscode, setRequireBootstrapPasscode] = useState(false);
  const [isDevMode, setIsDevMode] = useState(false);

  const [authRole, setAuthRole] = useState<UserRole>('student');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [pendingExamId, setPendingExamId] = useState<string | null>(null);

  const [activeExam, setActiveExam] = useState<Examination | null>(null);
  const [lastCompletedAttemptId, setLastCompletedAttemptId] = useState<string | null>(null);

  async function refreshBootstrap() {
    setOverviewLoading(true);
    try {
      const [ov, authStat] = await Promise.all([
        apiFetch<PublicOverviewData>('/api/public/overview'),
        apiFetch<{
          user: UserAccount | null;
          adminClaimRequired: boolean;
          requireBootstrapPasscode: boolean;
          isDevMode: boolean;
        }>('/api/auth/status'),
      ]);
      setOverview(ov);
      setUser(authStat.user);
      setAdminClaimRequired(authStat.adminClaimRequired);
      setRequireBootstrapPasscode(authStat.requireBootstrapPasscode);
      setIsDevMode(authStat.isDevMode);
    } catch {
      // keep resilient
    } finally {
      setOverviewLoading(false);
    }
  }

  useEffect(() => {
    refreshBootstrap();
  }, []);

  function toggleTheme() {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }

  function openAuth(role: UserRole, mode: 'login' | 'register' = 'login') {
    setAuthRole(role);
    setAuthMode(mode);
    setView('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleAuthenticated(loggedInUser: UserAccount) {
    setUser(loggedInUser);
    setAdminClaimRequired(false);

    if (pendingExamId && loggedInUser.role === 'student') {
      const found = overview?.exams.find((e) => e.id === pendingExamId);
      setPendingExamId(null);
      if (found) {
        setActiveExam(found);
        setView('exam');
        return;
      }
    }
    setView('dashboard');
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setActiveExam(null);
    setLastCompletedAttemptId(null);
    setView('landing');
    refreshBootstrap();
  }

  function handleStartExamFromLanding(examId: string) {
    const found = overview?.exams.find((e) => e.id === examId);
    if (!found) return;
    if (!user) {
      setPendingExamId(examId);
      openAuth('student', 'login');
      return;
    }
    if (user.role !== 'student') {
      setView('dashboard');
      return;
    }
    setActiveExam(found);
    setView('exam');
  }

  if (view === 'exam' && activeExam && user?.role === 'student') {
    return (
      <ExamEngine
        exam={activeExam}
        onExit={() => {
          setActiveExam(null);
          setView('dashboard');
        }}
        onCompleted={(attemptId) => {
          setActiveExam(null);
          setLastCompletedAttemptId(attemptId);
          setView('dashboard');
        }}
      />
    );
  }

  if (view === 'auth') {
    return (
      <AuthPortal
        initialRole={authRole}
        initialMode={authMode}
        classes={overview?.classes ?? []}
        adminClaimRequired={adminClaimRequired}
        requireBootstrapPasscode={requireBootstrapPasscode}
        isDevMode={isDevMode}
        onAuthenticated={handleAuthenticated}
        onBack={() => setView('landing')}
      />
    );
  }

  if (view === 'dashboard' && user) {
    if (user.role === 'student') {
      return (
        <StudentDashboard
          user={user}
          theme={theme}
          initialResultAttemptId={lastCompletedAttemptId}
          onToggleTheme={toggleTheme}
          onStartExam={(exam) => {
            setLastCompletedAttemptId(null);
            setActiveExam(exam);
            setView('exam');
          }}
          onGoHome={() => {
            refreshBootstrap();
            setView('landing');
          }}
          onLogout={handleLogout}
        />
      );
    }

    if (user.role === 'teacher') {
      return (
        <TeacherDashboard
          user={user}
          theme={theme}
          onToggleTheme={toggleTheme}
          onGoHome={() => {
            refreshBootstrap();
            setView('landing');
          }}
          onLogout={handleLogout}
        />
      );
    }

    if (user.role === 'admin') {
      return (
        <AdminDashboard
          user={user}
          theme={theme}
          onToggleTheme={toggleTheme}
          onGoHome={() => {
            refreshBootstrap();
            setView('landing');
          }}
          onLogout={handleLogout}
        />
      );
    }
  }

  return (
    <LandingPage
      data={overview}
      loading={overviewLoading}
      user={user}
      theme={theme}
      onToggleTheme={toggleTheme}
      onOpenAuth={openAuth}
      onGoToDashboard={() => setView('dashboard')}
      onStartExamFromLanding={handleStartExamFromLanding}
    />
  );
}
