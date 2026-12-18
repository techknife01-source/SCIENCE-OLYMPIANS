import { useState } from 'react';
import {
  ArrowRight,
  Atom,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileText,
  GraduationCap,
  Lock,
  Mail,
  MapPin,
  Menu,
  Moon,
  PlayCircle,
  ShieldCheck,
  Sun,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  AcademicClass,
  DailyQuizQuestion,
  Examination,
  NoticeItem,
  StudyMaterial,
  Subject,
  TestSeriesPlan,
  UserAccount,
  UserRole,
} from '../shared/types';
import { apiFetch } from '../utils/api';
import { ImageWithFallback } from './ImageWithFallback';
import { MathText } from './MathText';

export interface PublicOverviewData {
  classes: AcademicClass[];
  subjects: Subject[];
  exams: Examination[];
  notices: NoticeItem[];
  materials: StudyMaterial[];
  leaderboard: Array<{
    studentId: string;
    studentName: string;
    schoolName: string;
    className: string;
    avgPercentage: number;
    examsCompleted: number;
    avgAccuracy: number;
  }>;
  dailyQuiz: DailyQuizQuestion | null;
  stats: {
    studentsCount: number;
    questionsCount: number;
    examsCount: number;
    attemptsCount: number;
  };
  announcementBanner: string;
}

interface LandingPageProps {
  data: PublicOverviewData | null;
  loading: boolean;
  user: UserAccount | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenAuth: (role: UserRole, mode?: 'login' | 'register') => void;
  onGoToDashboard: () => void;
  onStartExamFromLanding: (examId: string) => void;
}

const TEST_SERIES_PLANS: TestSeriesPlan[] = [
  {
    id: 'plan_starter',
    name: 'Open Olympiad Starter',
    targetAudience: 'For Classes 6–12 exploring national science standards',
    priceLabel: 'Free',
    billingCycle: 'Unlimited access',
    examCount: 12,
    features: [
      'Free chapter-wise practice mock tests',
      'Daily Science Quiz with step-by-step solutions',
      'Downloadable formula compendiums (PDF)',
      'Instant accuracy and subject breakdown',
    ],
  },
  {
    id: 'plan_pro',
    name: 'Olympiad Pro Qualifier Pass',
    targetAudience: 'For serious NSO, IJSO, and HBCSE Olympiad aspirants',
    priceLabel: '$29',
    billingCycle: 'Per academic term (6 months)',
    examCount: 40,
    highlighted: true,
    features: [
      'All scheduled proctored national qualifier mocks',
      'Negative-marking & percentile rank benchmarking',
      'Verified digital merit certificates (PDF)',
      'Priority access to premium Olympiad problem sets',
    ],
  },
  {
    id: 'plan_school',
    name: 'Institutional Cohort Series',
    targetAudience: 'For schools and science clubs running guided batches',
    priceLabel: '$149',
    billingCycle: 'Up to 100 students / term',
    examCount: 60,
    features: [
      'Dedicated faculty question bank & CSV/Excel import',
      'Custom scheduled exam windows & violation rules',
      'Downloadable class-wide Excel & PDF performance reports',
      'Chapter-level weak-topic diagnostics per cohort',
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'How do I start taking free Science Olympiad mock tests?',
    a: 'Click Student Login or Start Preparation to create a free student account with your class (6–12). Once signed in, open Mock Tests in your dashboard and launch any available practice or scheduled exam.',
  },
  {
    q: 'How does the anti-cheating and exam security system work?',
    a: 'During secured examinations, the platform requests fullscreen mode, logs tab switches, window blurs, fullscreen exits, and copy/paste attempts with timestamps. Teachers configure violation thresholds per paper—no invasive silent recordings ever occur without explicit consent.',
  },
  {
    q: 'Can teachers upload questions in bulk with equations and diagrams?',
    a: 'Yes. Faculty members can download our structured Excel (.xlsx) template, populate questions across 7 formats including numerical and multiple-correct MCQs with LaTeX math, and upload them with row-by-row validation.',
  },
  {
    q: 'What happens if my browser refreshes or connection drops briefly during an exam?',
    a: 'Every answer you select is auto-saved to the server and backed up locally. Reopening the examination resumes your active session with your remaining server-verified timer intact.',
  },
  {
    q: 'When are results, answer keys, and merit certificates released?',
    a: 'Practice tests release detailed scorecards, explanations, and certificates immediately upon submission. Scheduled proctored qualifiers follow the faculty publication setting—either immediate or after integrity review.',
  },
];

const TESTIMONIALS = [
  {
    name: 'Ananya Deshmukh',
    role: 'Class 10 Merit Scholar · Pune Public Academy',
    quote:
      'Before using Science Olympians, I struggled with negative marking in Ray Optics. Practicing the timed chapter mocks raised my accuracy from 64% to 91% in eight weeks.',
  },
  {
    name: 'Dr. Rajeshwar Menon',
    role: 'Senior Physics Coordinator · National Junior Science Wing',
    quote:
      'Having CSV bulk import, KaTeX equation support, and transparent violation logs in one place cut our test preparation and post-exam analysis time by half.',
  },
  {
    name: 'Siddharth Verma',
    role: 'Class 11 Aspirant · Delhi Science Collegiate',
    quote:
      'The chapter-wise breakdown showed me exactly which Stoichiometry topics cost me marks, and the downloadable formula sheets made final revision effortless.',
  },
];

export function LandingPage({
  data,
  loading,
  user,
  theme,
  onToggleTheme,
  onOpenAuth,
  onGoToDashboard,
  onStartExamFromLanding,
}: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('all');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');
  const [materialFilter, setMaterialFilter] = useState<string>('all');

  // Daily Quiz Interactive State
  const [quizSelected, setQuizSelected] = useState<string>('');
  const [quizResult, setQuizResult] = useState<{
    isCorrect: boolean;
    correctAnswer: string;
    explanation: string;
  } | null>(null);
  const [quizChecking, setQuizChecking] = useState(false);

  // FAQ state
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Contact form state
  const [contactForm, setContactForm] = useState({
    name: '',
    email: '',
    subject: '',
    message: '',
  });
  const [contactStatus, setContactStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [contactSending, setContactSending] = useState(false);

  // Policy modal
  const [policyModal, setPolicyModal] = useState<'privacy' | 'integrity' | 'terms' | null>(null);

  const classes = data?.classes ?? [];
  const subjects = data?.subjects ?? [];
  const exams = data?.exams ?? [];
  const notices = data?.notices ?? [];
  const materials = data?.materials ?? [];
  const leaderboard = data?.leaderboard ?? [];
  const dailyQuiz = data?.dailyQuiz ?? null;

  const filteredExams = exams.filter((ex) => {
    const classOk = selectedClassFilter === 'all' || ex.classId === selectedClassFilter;
    const subjOk = selectedSubjectFilter === 'all' || ex.subjectId === selectedSubjectFilter;
    return classOk && subjOk;
  });

  const upcomingScheduled = exams.filter((ex) => ex.mode === 'scheduled');
  const filteredMaterials = materials.filter(
    (m) => materialFilter === 'all' || m.subjectId === materialFilter
  );

  async function handleQuizSubmit() {
    if (!dailyQuiz || !quizSelected) return;
    setQuizChecking(true);
    try {
      const res = await apiFetch<{
        isCorrect: boolean;
        correctAnswer: string;
        explanation: string;
      }>('/api/public/daily-quiz/check', {
        method: 'POST',
        body: { quizId: dailyQuiz.id, selectedOption: quizSelected },
      });
      setQuizResult(res);
    } catch {
      // handled silently
    } finally {
      setQuizChecking(false);
    }
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    setContactSending(true);
    setContactStatus(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/public/contact', {
        method: 'POST',
        body: contactForm,
      });
      setContactStatus({ type: 'ok', text: res.message });
      setContactForm({ name: '', email: '', subject: '', message: '' });
    } catch (err: any) {
      setContactStatus({ type: 'err', text: err.message || 'Unable to send message.' });
    } finally {
      setContactSending(false);
    }
  }

  const navLinks = [
    { label: 'Home', href: '#home' },
    { label: 'About Us', href: '#about' },
    { label: 'Courses', href: '#courses' },
    { label: 'Mock Tests', href: '#mock-tests' },
    { label: 'Test Series', href: '#test-series' },
    { label: 'Materials', href: '#materials' },
    { label: 'Leaderboard', href: '#leaderboard' },
    { label: 'Notices', href: '#notices' },
    { label: 'Contact', href: '#contact' },
  ];

  return (
    <div id="home" className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: Single-row 3-zone navigation */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1380px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#home"
            className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap min-w-0"
          >
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Atom className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <span className="truncate">Science Olympians</span>
          </a>

          {/* Zone 2: Clean single-line nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden xl:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 py-1"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Zone 3: Primary Action + Role Login + Theme Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={onGoToDashboard}
                className="px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Open Dashboard
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onOpenAuth('teacher', 'login')}
                  className="hidden sm:inline-flex px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
                >
                  Teacher Login
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('student', 'login')}
                  className="px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Student Login
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="xl:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="xl:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-4 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {navLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900"
                >
                  {item.label}
                </a>
              ))}
            </div>
            {!user && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuth('teacher', 'login');
                  }}
                  className="flex-1 py-2.5 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Teacher Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuth('student', 'register');
                  }}
                  className="flex-1 py-2.5 text-sm font-semibold bg-blue-700 text-white rounded-lg"
                >
                  Register
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Subtle announcement strip */}
      {data?.announcementBanner && (
        <div className="bg-blue-950 text-blue-100 text-xs sm:text-sm py-2 px-4 text-center border-b border-blue-900">
          <span>{data.announcementBanner}</span>
        </div>
      )}

      {/* 1. HERO SECTION + 2. START YOUR PREPARATION CTA */}
      <section className="max-w-[1240px] mx-auto px-4 sm:px-6 pt-10 pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2">
            <div>
              <p className="text-sm font-semibold tracking-wide text-blue-700 dark:text-blue-400 mb-3">
                Learn. Practice. Compete. Excel.
              </p>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] text-balance mb-5">
                Structured Science Olympiad preparation and proctored online testing.
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                Master Physics, Chemistry, Biology, Mathematics, and Astronomy for Classes 6–12 through timed Olympiad mocks, instant chapter diagnostics, and downloadable study compendiums.
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() =>
                    user ? onGoToDashboard() : onOpenAuth('student', 'register')
                  }
                  className="inline-flex items-center gap-2 px-6 py-3.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors whitespace-nowrap"
                >
                  <span>Start Your Preparation</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#mock-tests"
                  className="inline-flex items-center gap-2 px-5 py-3.5 text-sm font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-blue-600 rounded-xl transition-colors whitespace-nowrap"
                >
                  Explore Free Mock Tests
                </a>
              </div>
            </div>

            <div className="mt-10 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-6 text-sm text-slate-600 dark:text-slate-400">
              <span>Classes 6 to 12</span>
              <span aria-hidden="true">·</span>
              <span>7 Olympiad Question Formats</span>
              <span aria-hidden="true">·</span>
              <span>Layered Exam Security</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
              <ImageWithFallback
                src="/src/assets/images/hero_science_olympiad_1797582297561.jpg"
                alt="Science Olympians modern academic study atrium and laboratory"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Quantitative Strip below hero split */}
        <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Olympiad Question Bank</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : `${data?.stats.questionsCount ?? 16}+ Verified`}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Mock & Qualifier Papers</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : `${data?.stats.examsCount ?? 4} Live Series`}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Registered Student Scholars</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : `${data?.stats.studentsCount ?? 3}+ Enrolled`}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Evaluated Exam Attempts</p>
            <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : `${data?.stats.attemptsCount ?? 4}+ Graded`}
            </p>
          </div>
        </div>
      </section>

      {/* DAILY SCIENCE QUIZ & WEEKLY CHALLENGE */}
      {dailyQuiz && (
        <section className="max-w-[1240px] mx-auto px-4 sm:px-6 py-10">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-3">
              <p className="text-xs font-semibold text-violet-700 dark:text-violet-400">
                Daily Science Quiz · {dailyQuiz.subject}
              </p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white text-balance">
                Test your intuition with today’s Olympiad problem.
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Answer directly below for instant server-verified evaluation and mathematical derivation, or join the Weekly Challenge inside your student portal.
              </p>
            </div>
            <div className="lg:col-span-7 space-y-4">
              <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-base font-medium text-slate-900 dark:text-slate-100">
                  {dailyQuiz.prompt}
                </p>
                {dailyQuiz.formula && (
                  <div className="mt-2 text-blue-800 dark:text-blue-300">
                    <MathText text={dailyQuiz.formula} />
                  </div>
                )}
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {dailyQuiz.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setQuizSelected(opt);
                        setQuizResult(null);
                      }}
                      className={`text-left px-4 py-3 rounded-lg text-sm border transition-colors ${
                        quizSelected === opt
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-100 font-medium'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={!quizSelected || quizChecking}
                    onClick={handleQuizSubmit}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors"
                  >
                    {quizChecking ? 'Checking...' : 'Check Answer'}
                  </button>
                  {quizResult && (
                    <p
                      className={`text-sm font-semibold ${
                        quizResult.isCorrect
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {quizResult.isCorrect
                        ? 'Correct! Well reasoned.'
                        : `Incorrect. Correct answer: ${quizResult.correctAnswer}`}
                    </p>
                  )}
                </div>
                {quizResult && (
                  <p className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
                    {quizResult.explanation}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. EXPLORE CLASSES AND SUBJECTS (COURSES) */}
      <section id="courses" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Courses & Syllabus</p>
            <h2 className="text-3xl font-bold text-slate-900 dark:text-white mt-1 text-balance">
              Explore Classes 6–12 & Olympiad Disciplines
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSelectedClassFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                selectedClassFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All Classes
            </button>
            {classes.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedClassFilter(c.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  selectedClassFilter === c.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        {/* Visual Showcase Triad for Core Disciplines */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] overflow-hidden">
              <ImageWithFallback
                src="/src/assets/images/course_physics_optics_1797582296283.jpg"
                alt="Physics optics prism and laboratory caliper"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">PHY · Classical & Modern</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                  Physics Olympiad Track
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5">
                  Kinematics, ray optics, electromagnetism, and experimental error analysis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubjectFilter('phy');
                  document.getElementById('mock-tests')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                <span>View Physics Tests</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] overflow-hidden">
              <ImageWithFallback
                src="/src/assets/images/course_chemistry_molecular_1797582297080.jpg"
                alt="Chemistry volumetric flasks and molecular lattice"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">CHM · Physical & Inorganic</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                  Chemistry Olympiad Track
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5">
                  Atomic orbitals, crystal lattices, stoichiometry, and chemical thermodynamics.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubjectFilter('chem');
                  document.getElementById('mock-tests')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                <span>View Chemistry Tests</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] overflow-hidden">
              <ImageWithFallback
                src="/src/assets/images/course_biology_microscopy_1797582296299.jpg"
                alt="Biology research microscope and specimen slides"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">BIO · Cellular & Genetics</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                  Biology Olympiad Track
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5">
                  Microscopy, cell physiology, Mendelian genetics, and molecular pathways.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubjectFilter('bio');
                  document.getElementById('mock-tests')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                <span>View Biology Tests</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* All Subjects Compact Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {subjects.map((sub) => (
            <button
              key={sub.id}
              type="button"
              onClick={() => {
                setSelectedSubjectFilter(sub.id);
                document.getElementById('mock-tests')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-600 transition-colors"
            >
              <p className="text-xs font-mono text-blue-700 dark:text-blue-400">{sub.code}</p>
              <p className="font-semibold text-slate-900 dark:text-white mt-0.5">{sub.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                {sub.description}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* 4. POPULAR MOCK TESTS & 5. UPCOMING EXAMINATIONS */}
      <section id="mock-tests" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Online Examinations</p>
            <h2 className="text-3xl font-bold text-slate-900 dark:text-white mt-1">
              Popular Mock Tests & Scheduled Qualifiers
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSelectedSubjectFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                selectedSubjectFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Subjects
            </button>
            {subjects.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSelectedSubjectFilter(sub.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  selectedSubjectFilter === sub.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {sub.name}
              </button>
            ))}
          </div>
        </div>

        {filteredExams.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
            <p className="text-slate-600 dark:text-slate-300">
              No mock tests match the selected class and subject filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedClassFilter('all');
                setSelectedSubjectFilter('all');
              }}
              className="mt-4 px-4 py-2 text-sm font-semibold text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-lg"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filteredExams.map((ex) => (
              <div
                key={ex.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {ex.subjectName} · {ex.className} · {ex.mode === 'scheduled' ? 'Proctored Qualifier' : 'Practice Mock'}
                    </span>
                    <span className="font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                      {ex.accessTier}
                    </span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-2">
                    {ex.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                    {ex.description}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-blue-600" />
                      {ex.durationMinutes} mins
                    </span>
                    <span>{ex.questionCount} Qs</span>
                    <span>{ex.totalMarks} Marks</span>
                    {ex.requireFullscreen && (
                      <span className="inline-flex items-center gap-1 text-violet-700 dark:text-violet-400">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Fullscreen
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onStartExamFromLanding(ex.id)}
                    className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {ex.mode === 'scheduled' ? 'Enter Qualifier' : 'Attempt Mock'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Upcoming Scheduled Examinations Calendar Strip */}
        {upcomingScheduled.length > 0 && (
          <div className="mt-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <Calendar className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Upcoming & Active Scheduled Examinations
              </h3>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {upcomingScheduled.map((ex) => (
                <div
                  key={ex.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{ex.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      {ex.subjectName} · {ex.className} · Window:{' '}
                      {ex.startTime ? new Date(ex.startTime).toLocaleDateString() : 'Flexible'} –{' '}
                      {ex.endTime ? new Date(ex.endTime).toLocaleDateString() : 'Ongoing'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartExamFromLanding(ex.id)}
                    className="self-start sm:self-auto px-3.5 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg whitespace-nowrap"
                  >
                    View Instructions
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* TEST SERIES & SUBSCRIPTIONS */}
      <section id="test-series" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="max-w-2xl mb-8">
          <p className="text-sm font-semibold text-violet-700 dark:text-violet-400">Test Series & Passes</p>
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white mt-1 text-balance">
            Structured Assessment Passes for Every Stage
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-2">
            Start free with open mock tests or upgrade for full national qualifier series and institutional cohort reports.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {TEST_SERIES_PLANS.map((plan) => (
            <div
              key={plan.id}
              className={`rounded-2xl p-6 flex flex-col justify-between border ${
                plan.highlighted
                  ? 'bg-slate-900 text-white border-blue-600 dark:bg-slate-900 dark:border-blue-500'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div>
                <p
                  className={`text-xs font-medium ${
                    plan.highlighted ? 'text-blue-300' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {plan.targetAudience}
                </p>
                <h3 className="text-xl font-bold mt-2">{plan.name}</h3>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-3xl font-bold tabular-nums">{plan.priceLabel}</span>
                  <span
                    className={`text-xs ${
                      plan.highlighted ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {plan.billingCycle} · {plan.examCount} Papers
                  </span>
                </div>
                <ul className="mt-6 space-y-2.5 text-sm">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          plan.highlighted ? 'text-blue-400' : 'text-blue-700 dark:text-blue-400'
                        }`}
                      />
                      <span className={plan.highlighted ? 'text-slate-200' : 'text-slate-700 dark:text-slate-300'}>
                        {feat}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() =>
                  plan.id === 'plan_school'
                    ? document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' })
                    : onOpenAuth('student', 'register')
                }
                className={`mt-8 w-full py-2.5 px-4 text-sm font-semibold rounded-xl transition-colors ${
                  plan.highlighted
                    ? 'bg-blue-600 hover:bg-blue-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white'
                }`}
              >
                {plan.id === 'plan_school' ? 'Request Institutional Access' : 'Activate Student Pass'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 6. WHY CHOOSE SCIENCE OLYMPIANS? (Asymmetric Bento Grid) */}
      <section className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="max-w-2xl mb-8">
          <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Platform Architecture</p>
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white mt-1 text-balance">
            Built for Authentic Olympiad Rigor and Integrity
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400">01. Examination Engine</p>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-2">
              Resilient Timer, Auto-Save, and 7 Question Formats
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              Supports Single & Multiple-Correct MCQs, True/False, Fill in the Blanks, Match the Following, Numerical Tolerance Inputs, and Diagram-based problems with LaTeX equation rendering. Refreshing your browser never erases your saved responses.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <p className="text-xs font-mono text-violet-700 dark:text-violet-400">02. Exam Security</p>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-2">
              Transparent Layered Proctoring
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              Server-enforced deadlines, answer-key isolation, fullscreen enforcement, tab-switch telemetry, and configurable violation auto-submit thresholds.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400">03. Faculty Tools</p>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-2">
              Excel/CSV Question Bank & PDF Reports
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              Teachers import question papers from spreadsheets with validation reports and export class-wide PDF and Excel analytics.
            </p>
          </div>

          <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <p className="text-xs font-mono text-violet-700 dark:text-violet-400">04. Diagnostics</p>
            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-2">
              Chapter-Wise Mastery & National Benchmarking
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
              Every graded paper computes subject accuracy, chapter-level weak topics, percentile comparison against cohort averages, and verifiable merit certificates.
            </p>
          </div>
        </div>
      </section>

      {/* 7. STUDY MATERIALS & VIDEO LESSONS */}
      <section id="materials" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Learning Resources</p>
            <h2 className="text-3xl font-bold text-slate-900 dark:text-white mt-1">
              Study Materials, PDFs & Video Lessons
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMaterialFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                materialFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All Resources
            </button>
            {subjects.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setMaterialFilter(s.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                  materialFilter === s.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredMaterials.map((mat) => (
            <div
              key={mat.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-start justify-between gap-4"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {mat.subjectName} · {mat.className} · {mat.materialType.toUpperCase()} ·{' '}
                  <span className="font-semibold text-blue-700 dark:text-blue-400 uppercase">
                    {mat.accessTier}
                  </span>
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1.5">
                  {mat.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{mat.description}</p>
              </div>
              <div className="shrink-0">
                {mat.accessTier === 'premium' && !user ? (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('student', 'login')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg hover:border-blue-600 whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Sign In</span>
                  </button>
                ) : mat.materialType === 'video' ? (
                  <a
                    href={mat.resourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span>Watch Lesson</span>
                  </a>
                ) : (
                  <a
                    href={mat.resourceUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download PDF</span>
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 8. STUDENT ACHIEVEMENTS & 9. LEADERBOARD PREVIEW */}
      <section id="leaderboard" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Student Achievements Showcase */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
            <div>
              <p className="text-sm font-semibold text-violet-700 dark:text-violet-400">
                Merit & Recognition
              </p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                Verifiable Olympiad Certificates & Medals
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                Students crossing the passing merit threshold earn tamper-evident certificates with unique verification IDs, rank standings, and subject excellence awards.
              </p>
            </div>
            <div className="mt-6 aspect-square max-h-[280px] w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
              <ImageWithFallback
                src="/src/assets/images/achievement_olympiad_medal_1797582297560.jpg"
                alt="Science Olympiad Academic Merit Medal"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {/* Live Leaderboard Table */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex items-center justify-between gap-4 mb-5">
              <div>
                <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">
                  National Standings
                </p>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
                  Live Olympiad Leaderboard
                </h2>
              </div>
              <Trophy className="w-6 h-6 text-amber-500 shrink-0" />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-3 font-medium">Rank</th>
                    <th className="py-2.5 px-3 font-medium">Scholar</th>
                    <th className="py-2.5 px-3 font-medium">Class</th>
                    <th className="py-2.5 px-3 font-medium text-right">Exams</th>
                    <th className="py-2.5 px-3 font-medium text-right">Accuracy</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Avg Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {leaderboard.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Leaderboard rankings populate as results are published.
                      </td>
                    </tr>
                  ) : (
                    leaderboard.map((row, idx) => (
                      <tr key={row.studentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 pr-3 font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                          #{idx + 1}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-900 dark:text-white">{row.studentName}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{row.schoolName || 'Independent Scholar'}</p>
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{row.className}</td>
                        <td className="py-3 px-3 text-right tabular-nums">{row.examsCompleted}</td>
                        <td className="py-3 px-3 text-right tabular-nums">{row.avgAccuracy}%</td>
                        <td className="py-3 pl-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                          {row.avgPercentage}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* NOTICES BOARD */}
      <section id="notices" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="mb-8">
          <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Official Bulletins</p>
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Examination Notices & Announcements
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {notices.map((n) => (
            <article
              key={n.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-blue-700 dark:text-blue-400 uppercase">{n.category}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">{new Date(n.createdAt).toLocaleDateString()}</span>
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-white mt-2">
                  {n.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                  {n.content}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 10. ABOUT US, TESTIMONIALS & 11. FAQ */}
      <section id="about" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">About Science Olympians</p>
            <h2 className="text-3xl font-bold text-slate-900 dark:text-white text-balance">
              Rigorous Olympiad mentorship paired with fair digital assessment.
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Science Olympians unites subject-matter faculty, structured question banks, and verifiable online examination workflows for students in Classes 6 through 12. Every mock paper is calibrated to build deep conceptual fluency rather than rote memorization.
            </p>
            <div className="pt-2 space-y-3">
              {TESTIMONIALS.map((t) => (
                <div
                  key={t.name}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
                >
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    “{t.quote}”
                  </p>
                  <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white">{t.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.role}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7">
            <p className="text-sm font-semibold text-violet-700 dark:text-violet-400">
              Frequently Asked Questions
            </p>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white mt-1 mb-5">
              Platform, Proctoring & Scoring Answers
            </h3>
            <div className="space-y-3">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-slate-900 dark:text-white"
                    >
                      <span>{item.q}</span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 shrink-0 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-4 h-4 shrink-0 text-slate-500" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800 pt-3">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* CONTACT AND SUPPORT */}
      <section id="contact" className="max-w-[1240px] mx-auto px-4 sm:px-6 py-14 border-t border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Contact & Support</p>
            <h2 className="text-3xl font-bold text-slate-900 dark:text-white">
              Reach the Academic Examination Desk
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Questions regarding school cohort onboarding, faculty verification, or scheduled examination windows? Send a direct inquiry to our coordinators.
            </p>
            <div className="space-y-3 pt-2 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>support@scienceolympians.edu</span>
              </div>
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>Academic Assessment Wing, Science Campus Sector IV</span>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleContactSubmit}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="contact-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  required
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  placeholder="Dr. Kavita Rao"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Email Address
                </label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  placeholder="name@school.edu"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
            <div>
              <label htmlFor="contact-subject" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Subject
              </label>
              <input
                id="contact-subject"
                type="text"
                required
                value={contactForm.subject}
                onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                placeholder="School Olympiad Cohort Registration"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="contact-message" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Message
              </label>
              <textarea
                id="contact-message"
                rows={4}
                required
                minLength={10}
                value={contactForm.message}
                onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                placeholder="Share your query or institutional requirements..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {contactStatus && (
              <p
                className={`text-sm font-medium ${
                  contactStatus.type === 'ok'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {contactStatus.text}
              </p>
            )}

            <button
              type="submit"
              disabled={contactSending}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors"
            >
              {contactSending ? 'Sending Inquiry...' : 'Send Message'}
            </button>
          </form>
        </div>
      </section>

      {/* 12. QUIET FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-display font-bold text-slate-900 dark:text-white">Science Olympians</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Learn. Practice. Compete. Excel. · © {new Date().getFullYear()} Science Olympians Council.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600 dark:text-slate-400">
            <button type="button" onClick={() => setPolicyModal('privacy')} className="hover:text-blue-700 dark:hover:text-blue-400">
              Privacy Policy
            </button>
            <button type="button" onClick={() => setPolicyModal('integrity')} className="hover:text-blue-700 dark:hover:text-blue-400">
              Academic Integrity Policy
            </button>
            <button type="button" onClick={() => setPolicyModal('terms')} className="hover:text-blue-700 dark:hover:text-blue-400">
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('admin', 'login')}
              className="hover:text-blue-700 dark:hover:text-blue-400"
            >
              Administrator Console
            </button>
          </div>
        </div>
      </footer>

      {/* Policy Modal */}
      {policyModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {policyModal === 'privacy'
                  ? 'Privacy & Proctoring Data Policy'
                  : policyModal === 'integrity'
                    ? 'Academic Integrity & Exam Security Policy'
                    : 'Platform Terms of Service'}
              </h3>
              <button
                type="button"
                aria-label="Close policy dialog"
                onClick={() => setPolicyModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {policyModal === 'privacy'
                ? 'Science Olympians collects only academic registration details, assessment responses, and proctoring telemetry events during active examinations. Optional webcam checks run strictly with explicit student consent prior to starting.'
                : policyModal === 'integrity'
                  ? 'Secured examinations enforce fullscreen mode, randomize question and option orders, and log tab switches, window blurs, and copy attempts. Browser controls deter casual misconduct and provide transparent audit trails for faculty review.'
                  : 'Accounts are personal and non-transferable. Attempting to bypass examination timers, extract unpublished answer keys, or tamper with session controls results in attempt invalidation.'}
            </p>
            <button
              type="button"
              onClick={() => setPolicyModal(null)}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
