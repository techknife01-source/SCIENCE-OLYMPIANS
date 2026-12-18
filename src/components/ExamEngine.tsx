import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Maximize2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  Examination,
  QuestionPublic,
  StudentResponseMap,
} from '../shared/types';
import { isResponseEmpty } from '../shared/examEngine';
import { apiFetch } from '../utils/api';
import { ImageWithFallback } from './ImageWithFallback';
import { MathText } from './MathText';

interface ExamEngineProps {
  exam: Examination;
  onExit: () => void;
  onCompleted: (attemptId: string) => void;
}

interface StartResponse {
  attempt: {
    id: string;
    examId: string;
    startedAt: string;
    expiresAt: string;
    remainingSeconds: number;
    responses: StudentResponseMap;
    violationCount: number;
    webcamConsented: boolean;
  };
  exam: Examination;
  questions: QuestionPublic[];
}

export function ExamEngine({ exam, onExit, onCompleted }: ExamEngineProps) {
  const [stage, setStage] = useState<'instructions' | 'active'>('instructions');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const [webcamConsent, setWebcamConsent] = useState(false);
  const [webcamActive, setWebcamActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [attemptId, setAttemptId] = useState<string>('');
  const [liveExam, setLiveExam] = useState<Examination>(exam);
  const [questions, setQuestions] = useState<QuestionPublic[]>([]);
  const [responses, setResponses] = useState<StudentResponseMap>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(exam.durationMinutes * 60);
  const [expiresAtMs, setExpiresAtMs] = useState<number>(0);

  const [violationCount, setViolationCount] = useState(0);
  const [securityWarning, setSecurityWarning] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [saveIndicator, setSaveIndicator] = useState<'saved' | 'saving' | 'offline'>('saved');

  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const lastSecurityEventRef = useRef<number>(0);
  const submittedRef = useRef(false);

  // Stop webcam stream on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  async function enableWebcamIfConsented() {
    if (!webcamConsent || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      setWebcamActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setWebcamActive(false);
    }
  }

  async function handleStartExam() {
    setStarting(true);
    setStartError(null);
    try {
      if (exam.requireFullscreen && document.documentElement.requestFullscreen) {
        try {
          await document.documentElement.requestFullscreen();
          setIsFullscreen(true);
        } catch {
          // Graceful fallback if browser blocks fullscreen
        }
      }
      if (webcamConsent) {
        await enableWebcamIfConsented();
      }

      const res = await apiFetch<StartResponse>(`/api/student/exams/${exam.id}/start`, {
        method: 'POST',
        body: { webcamConsented: webcamConsent },
      });

      setAttemptId(res.attempt.id);
      setLiveExam(res.exam);
      setQuestions(res.questions);

      // Merge server responses with any offline sessionStorage backup
      let mergedResponses = res.attempt.responses || {};
      try {
        const localRaw = sessionStorage.getItem(`so_draft_${res.attempt.id}`);
        if (localRaw) {
          const parsedLocal = JSON.parse(localRaw) as StudentResponseMap;
          mergedResponses = { ...mergedResponses, ...parsedLocal };
        }
      } catch {
        // ignore storage errors
      }

      setResponses(mergedResponses);
      setViolationCount(res.attempt.violationCount || 0);
      setExpiresAtMs(new Date(res.attempt.expiresAt).getTime());
      setRemainingSeconds(res.attempt.remainingSeconds);
      setStage('active');
    } catch (err: any) {
      setStartError(err.message || 'Unable to start examination.');
    } finally {
      setStarting(false);
    }
  }

  const submitExam = useCallback(
    async (timedOut = false) => {
      if (submittedRef.current || !attemptId) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        await apiFetch(`/api/student/attempts/${attemptId}/submit`, {
          method: 'POST',
          body: { responses, timedOut },
        });
        try {
          sessionStorage.removeItem(`so_draft_${attemptId}`);
        } catch {
          // ignore
        }
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        onCompleted(attemptId);
      } catch (err: any) {
        submittedRef.current = false;
        setSubmitting(false);
        setSecurityWarning(err.message || 'Submission encountered a network error. Please retry.');
      }
    },
    [attemptId, onCompleted, responses]
  );

  // Countdown timer synced to server expiresAt timestamp
  useEffect(() => {
    if (stage !== 'active' || !expiresAtMs) return;
    const interval = setInterval(() => {
      const secsLeft = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
      setRemainingSeconds(secsLeft);
      if (secsLeft <= 0 && !submittedRef.current) {
        clearInterval(interval);
        submitExam(true);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [stage, expiresAtMs, submitExam]);

  // Security event reporter
  const reportSecurityEvent = useCallback(
    async (
      eventType:
        | 'tab_switch'
        | 'window_blur'
        | 'fullscreen_exit'
        | 'copy_attempt'
        | 'paste_attempt'
        | 'context_menu',
      details: string
    ) => {
      if (stage !== 'active' || !attemptId || submittedRef.current) return;
      const now = Date.now();
      // Debounce rapid duplicate blur/visibility triggers within 1.5s
      if (
        (eventType === 'tab_switch' || eventType === 'window_blur') &&
        now - lastSecurityEventRef.current < 1500
      ) {
        return;
      }
      lastSecurityEventRef.current = now;

      try {
        const res = await apiFetch<{
          action: 'ok' | 'warn' | 'auto_submit' | 'already_submitted';
          violationCount: number;
          maxViolations: number;
        }>(`/api/student/attempts/${attemptId}/security-event`, {
          method: 'POST',
          body: { eventType, details },
        });
        setViolationCount(res.violationCount);
        setSecurityWarning(
          `Integrity alert logged (${eventType.replace('_', ' ')}). Warnings: ${res.violationCount}/${res.maxViolations}.`
        );
        if (res.action === 'auto_submit' || res.action === 'already_submitted') {
          submittedRef.current = true;
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          onCompleted(attemptId);
        }
      } catch {
        // Offline resilience
      }
    },
    [attemptId, onCompleted, stage]
  );

  // Attach anti-cheat browser listeners during active examination
  useEffect(() => {
    if (stage !== 'active') return;

    const handleVisibility = () => {
      if (document.hidden) {
        reportSecurityEvent('tab_switch', 'Document visibility changed to hidden.');
      }
    };
    const handleBlur = () => {
      reportSecurityEvent('window_blur', 'Browser window lost focus.');
    };
    const handleFullscreen = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (liveExam.requireFullscreen && !fsActive) {
        reportSecurityEvent('fullscreen_exit', 'Student exited fullscreen mode.');
      }
    };
    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      reportSecurityEvent('copy_attempt', 'Blocked clipboard copy attempt.');
    };
    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      reportSecurityEvent('paste_attempt', 'Blocked clipboard paste attempt.');
    };
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      reportSecurityEvent('context_menu', 'Blocked right-click context menu.');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreen);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('contextmenu', handleContextMenu);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreen);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('contextmenu', handleContextMenu);
    };
  }, [stage, liveExam.requireFullscreen, reportSecurityEvent]);

  // Attach webcam stream once video element mounts
  useEffect(() => {
    if (stage === 'active' && webcamActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [stage, webcamActive]);

  async function saveResponse(questionId: string, answer: unknown, markedForReview?: boolean) {
    const existing = responses[questionId] || { answer: null, markedForReview: false };
    const nextEntry = {
      answer,
      markedForReview: markedForReview !== undefined ? markedForReview : existing.markedForReview,
    };
    const nextResponses = { ...responses, [questionId]: nextEntry };
    setResponses(nextResponses);

    try {
      sessionStorage.setItem(`so_draft_${attemptId}`, JSON.stringify(nextResponses));
    } catch {
      // ignore
    }

    setSaveIndicator('saving');
    try {
      await apiFetch(`/api/student/attempts/${attemptId}/answer`, {
        method: 'PUT',
        body: {
          questionId,
          answer: nextEntry.answer,
          markedForReview: nextEntry.markedForReview,
        },
      });
      setSaveIndicator('saved');
    } catch {
      setSaveIndicator('offline');
    }
  }

  function formatTimer(secs: number): string {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  // =========================================================================
  // STAGE 1: INSTRUCTIONS & SECURITY CONSENT
  // =========================================================================
  if (stage === 'instructions') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 px-4">
        <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              {exam.subjectName} · {exam.className} · {exam.mode === 'scheduled' ? 'Proctored Qualifier' : 'Practice Mock'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
              {exam.title}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">{exam.description}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Duration</p>
              <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {exam.durationMinutes} mins
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Questions</p>
              <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {exam.questionCount ?? '—'} items
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Maximum Marks</p>
              <p className="font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {exam.totalMarks} marks
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Negative Marking</p>
              <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                {exam.negativeMarkingEnabled ? 'Enabled (-1)' : 'None'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Examination Instructions
            </h2>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
              {exam.instructions || 'Read every question carefully before selecting your final response.'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-2 text-xs text-slate-700 dark:text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200 text-sm">
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <span>Transparent Examination Security Policy</span>
            </div>
            <p>
              {exam.requireFullscreen
                ? 'Fullscreen mode is required for this paper. Tab switches, window focus loss, fullscreen exits, and copy/paste attempts are logged with timestamps for faculty review.'
                : 'Tab switches and copy/paste attempts are logged for integrity transparency.'}{' '}
              {exam.autoSubmitOnViolation
                ? `Exceeding ${exam.maxViolations} recorded warnings will automatically submit your active attempt.`
                : `Violations are flagged on your attempt report (limit ${exam.maxViolations} warnings).`}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Note: Browser controls deter casual misconduct and preserve an audit trail, while final grading and deadlines are strictly enforced on our server.
            </p>
          </div>

          {exam.allowWebcamProctoring && (
            <label className="flex items-start gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={webcamConsent}
                onChange={(e) => setWebcamConsent(e.target.checked)}
                className="mt-1 rounded border-slate-300"
              />
              <div className="text-xs text-slate-700 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-blue-600" />
                  Optional Webcam Presence Check (Explicit Consent)
                </span>
                <p className="mt-1 text-slate-500 dark:text-slate-400">
                  Enable your camera preview locally during this attempt to verify candidate presence. Video stays private and is never recorded silently.
                </p>
              </div>
            </label>
          )}

          {startError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200">
              {startError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2.5 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Return to Dashboard
            </button>
            <button
              type="button"
              disabled={starting}
              onClick={handleStartExam}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors"
            >
              {starting
                ? 'Preparing Paper...'
                : exam.requireFullscreen
                  ? 'Enter Fullscreen & Begin Exam'
                  : 'Begin Examination'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // STAGE 2: ACTIVE EXAMINATION ENGINE
  // =========================================================================
  const currentQ = questions[currentIdx];
  const currentResp = currentQ ? responses[currentQ.id] : undefined;

  const answeredCount = questions.filter((q) => !isResponseEmpty(responses[q.id]?.answer)).length;
  const markedCount = questions.filter((q) => responses[q.id]?.markedForReview).length;
  const unansweredCount = questions.length - answeredCount;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col select-none">
      {/* Top Exam Control Bar */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
            {liveExam.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Question {currentIdx + 1} of {questions.length} ·{' '}
            {saveIndicator === 'saving'
              ? 'Saving...'
              : saveIndicator === 'offline'
                ? 'Saved locally (reconnecting)'
                : 'Auto-saved'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {liveExam.requireFullscreen && !isFullscreen && (
            <button
              type="button"
              onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-100 dark:bg-amber-950 dark:text-amber-200 rounded-lg"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Restore Fullscreen</span>
            </button>
          )}

          <div
            className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold tabular-nums flex items-center gap-1.5 ${
              remainingSeconds <= 60
                ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-950 dark:border-rose-800 dark:text-rose-200'
                : remainingSeconds <= 300
                  ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950 dark:border-amber-800 dark:text-amber-200'
                  : 'bg-slate-100 border-slate-200 text-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{formatTimer(remainingSeconds)}</span>
          </div>

          <span className="hidden md:inline-flex items-center gap-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <ShieldAlert className="w-3.5 h-3.5 text-violet-600" />
            {violationCount}/{liveExam.maxViolations}
          </span>

          <button
            type="button"
            onClick={() => setConfirmSubmitOpen(true)}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Submit Exam
          </button>
        </div>
      </header>

      {/* Security Alert Banner */}
      {securityWarning && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 px-4 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {securityWarning}
          </span>
          <button
            type="button"
            onClick={() => setSecurityWarning(null)}
            className="underline text-xs shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split: Question Area + Palette Sidebar */}
      <div className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Question Viewport */}
        <main className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
          {currentQ ? (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {currentQ.subjectName} · {currentQ.chapterName} ·{' '}
                  {currentQ.type.replace('_', ' ').toUpperCase()}
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                  +{currentQ.marks} / -{liveExam.negativeMarkingEnabled ? currentQ.negativeMarks : 0} marks
                </span>
              </div>

              <div className="mt-5 space-y-4">
                <div className="text-base sm:text-lg font-medium text-slate-900 dark:text-white leading-relaxed">
                  <MathText text={currentQ.prompt} />
                </div>

                {currentQ.formula && (
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-blue-900 dark:text-blue-200">
                    <MathText text={currentQ.formula} />
                  </div>
                )}

                {currentQ.imageUrl && (
                  <div className="max-w-md rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
                    <ImageWithFallback
                      src={currentQ.imageUrl}
                      alt="Question scientific diagram"
                      className="w-full h-auto block"
                    />
                  </div>
                )}

                {/* Answer Input Widgets by Question Type */}
                <div className="pt-2 space-y-2.5">
                  {(currentQ.type === 'single_mcq' ||
                    currentQ.type === 'image_mcq' ||
                    currentQ.type === 'true_false') &&
                    currentQ.options.map((opt, oIdx) => {
                      const selected = currentResp?.answer === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => saveResponse(currentQ.id, opt)}
                          className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm flex items-center gap-3 transition-colors ${
                            selected
                              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-950 dark:text-blue-100 font-medium'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full border flex items-center justify-center text-xs font-mono shrink-0 ${
                              selected
                                ? 'bg-blue-700 border-blue-700 text-white'
                                : 'border-slate-300 dark:border-slate-700 text-slate-500'
                            }`}
                          >
                            {String.fromCharCode(65 + oIdx)}
                          </span>
                          <MathText text={opt} />
                        </button>
                      );
                    })}

                  {currentQ.type === 'multiple_mcq' && (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Select all correct options:
                      </p>
                      {currentQ.options.map((opt) => {
                        const selectedArr = Array.isArray(currentResp?.answer)
                          ? (currentResp.answer as string[])
                          : [];
                        const checked = selectedArr.includes(opt);
                        return (
                          <label
                            key={opt}
                            className={`w-full px-4 py-3.5 rounded-xl border text-sm flex items-center gap-3 cursor-pointer transition-colors ${
                              checked
                                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-950 dark:text-blue-100 font-medium'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? selectedArr.filter((v) => v !== opt)
                                  : [...selectedArr, opt];
                                saveResponse(currentQ.id, next);
                              }}
                              className="rounded border-slate-300"
                            />
                            <MathText text={opt} />
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {currentQ.type === 'fill_blank' && (
                    <div>
                      <label htmlFor="fill-input" className="block text-xs font-medium text-slate-500 mb-1.5">
                        Type your exact text response:
                      </label>
                      <input
                        id="fill-input"
                        type="text"
                        value={typeof currentResp?.answer === 'string' ? currentResp.answer : ''}
                        onChange={(e) => saveResponse(currentQ.id, e.target.value)}
                        placeholder="Enter answer..."
                        className="w-full max-w-md px-4 py-3 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  )}

                  {currentQ.type === 'numerical' && (
                    <div>
                      <label htmlFor="num-input" className="block text-xs font-medium text-slate-500 mb-1.5">
                        Enter numerical value (decimals accepted):
                      </label>
                      <input
                        id="num-input"
                        type="number"
                        step="any"
                        value={
                          currentResp?.answer !== undefined && currentResp?.answer !== null
                            ? String(currentResp.answer)
                            : ''
                        }
                        onChange={(e) => saveResponse(currentQ.id, e.target.value)}
                        placeholder="e.g. 5 or 0.4"
                        className="w-full max-w-xs px-4 py-3 text-sm font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  )}

                  {currentQ.type === 'match_following' && (
                    <div className="space-y-3">
                      {(currentQ.matchPairs || []).map((pair) => {
                        const matchMap =
                          typeof currentResp?.answer === 'object' && currentResp?.answer !== null
                            ? (currentResp.answer as Record<string, string>)
                            : {};
                        return (
                          <div
                            key={pair.left}
                            className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                          >
                            <span className="text-sm font-medium text-slate-900 dark:text-white">
                              {pair.left}
                            </span>
                            <select
                              aria-label={`Match for ${pair.left}`}
                              value={matchMap[pair.left] || ''}
                              onChange={(e) =>
                                saveResponse(currentQ.id, {
                                  ...matchMap,
                                  [pair.left]: e.target.value,
                                })
                              }
                              className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                            >
                              <option value="">Select match...</option>
                              {currentQ.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-slate-500">Loading questions...</p>
          )}

          {/* Question Action Footer */}
          {currentQ && (
            <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    saveResponse(
                      currentQ.id,
                      currentResp?.answer ?? null,
                      !currentResp?.markedForReview
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                    currentResp?.markedForReview
                      ? 'bg-violet-50 border-violet-400 text-violet-800 dark:bg-violet-950 dark:border-violet-700 dark:text-violet-200'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{currentResp?.markedForReview ? 'Marked for Review' : 'Mark for Review'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => saveResponse(currentQ.id, null, false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Clear Response</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={currentIdx >= questions.length - 1}
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-lg"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </main>

        {/* Right Sidebar: Question Palette & Optional Webcam Monitor */}
        <aside className="lg:col-span-4 space-y-5">
          {webcamActive && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-blue-600" />
                <span>Candidate Presence Preview</span>
              </p>
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-36 object-cover rounded-xl bg-slate-950"
              />
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              Question Palette
            </h2>
            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const r = responses[q.id];
                const isAnswered = !isResponseEmpty(r?.answer);
                const isMarked = Boolean(r?.markedForReview);
                const isCurrent = idx === currentIdx;

                let btnClass =
                  'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
                if (isMarked) {
                  btnClass =
                    'bg-violet-100 dark:bg-violet-950 text-violet-800 dark:text-violet-200 border-violet-400 dark:border-violet-700';
                } else if (isAnswered) {
                  btnClass =
                    'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-400 dark:border-emerald-700';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-label={`Jump to Question ${idx + 1}`}
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-10 rounded-lg border text-xs font-mono font-semibold tabular-nums transition-all ${btnClass} ${
                      isCurrent ? 'ring-2 ring-blue-600 ring-offset-1 dark:ring-offset-slate-900' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              <div>
                <p className="font-semibold text-emerald-700 dark:text-emerald-400">{answeredCount}</p>
                <p>Answered</p>
              </div>
              <div>
                <p className="font-semibold text-violet-700 dark:text-violet-400">{markedCount}</p>
                <p>Marked</p>
              </div>
              <div>
                <p className="font-semibold text-slate-700 dark:text-slate-300">{unansweredCount}</p>
                <p>Remaining</p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Final Submission Confirmation Modal */}
      {confirmSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-slate-900 dark:text-white">
              <CheckCircle2 className="w-5 h-5 text-blue-700" />
              <h2 className="text-lg font-bold">Confirm Final Submission</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Once submitted, you cannot modify your responses for this attempt.
            </p>
            <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center text-xs tabular-nums">
              <div>
                <p className="font-bold text-base text-emerald-700 dark:text-emerald-400">{answeredCount}</p>
                <p className="text-slate-500">Answered</p>
              </div>
              <div>
                <p className="font-bold text-base text-violet-700 dark:text-violet-400">{markedCount}</p>
                <p className="text-slate-500">Marked</p>
              </div>
              <div>
                <p className="font-bold text-base text-slate-700 dark:text-slate-300">{unansweredCount}</p>
                <p className="text-slate-500">Unanswered</p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-4 py-2 text-sm font-medium border border-slate-300 dark:border-slate-700 rounded-xl"
              >
                Review Paper
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => submitExam(false)}
                className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl"
              >
                {submitting ? 'Submitting...' : 'Submit Final Answers'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
