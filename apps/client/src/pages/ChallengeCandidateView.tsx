import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { apiGet, apiPost } from '../services/api';
import { useChallengeYjs } from '../hooks/useChallengeYjs';
import { executeCode } from '../services/execute';
import MonacoEditor, { type MonacoEditorHandle } from '../components/editor/MonacoEditor';
import { RunButton } from '../components/execution/RunButton';
import { ExecutionPanel } from '../components/execution/ExecutionPanel';
import { SUPPORTED_LANGUAGES } from '@kodepad/shared';
import type {
  ChallengeQuestion,
  ExecutionResult,
  ChallengeStatus,
  SupportedLanguage,
} from '@kodepad/shared';

const DEFAULT_LANGUAGE: SupportedLanguage = 'python';

/** `rooms.language` is free-form text, so narrow it before Judge0 or Monaco see it. */
function toSupportedLanguage(value: string | undefined): SupportedLanguage {
  return value && (SUPPORTED_LANGUAGES as string[]).includes(value)
    ? (value as SupportedLanguage)
    : DEFAULT_LANGUAGE;
}

interface RoomMeta {
  id: string;
  nanoid: string;
  title: string;
  challenge_status: ChallengeStatus;
  challenge_timer_end: string | null;
  challenge_started_at: string | null;
  language: string;
}

function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function ChallengeCandidateView() {
  const { nanoid } = useParams<{ nanoid: string }>();
  const { isSignedIn, isLoaded } = useAuth();

  const [room, setRoom] = useState<RoomMeta | null>(null);
  const [questions, setQuestions] = useState<ChallengeQuestion[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [loading, setLoading] = useState(true);

  // Timer
  const [remaining, setRemaining] = useState(0);
  const [totalTime, setTotalTime] = useState(0);

  // The editor is the source of truth for the answer, read on demand — pushing
  // `getValue()` out on every keystroke re-allocated the whole document and
  // re-rendered this page for each character typed. The starter code stays behind
  // as the fallback for a candidate who runs before touching the editor.
  const editorRef = useRef<MonacoEditorHandle>(null);
  const starterCodeRef = useRef('');
  const currentCode = useCallback(
    () => editorRef.current?.getCode() || starterCodeRef.current,
    [],
  );

  // Execution
  const [isRunning, setIsRunning] = useState(false);
  const [execResult, setExecResult] = useState<ExecutionResult | null>(null);
  const [execError, setExecError] = useState<string | null>(null);

  // Submission
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);

  // Challenge Yjs — connect to own candidate doc
  const challengeYjs = useChallengeYjs({ roomNanoid: nanoid ?? '' });

  // The room decides the language; running and highlighting must agree with the
  // Judge0 runtime the server submits to, otherwise a non-Python challenge
  // fails on syntax errors before any test case is compared.
  const language = toSupportedLanguage(room?.language);

  // ── Load room + questions ─────────────────────────────────────
  useEffect(() => {
    if (!nanoid) return;
    setLoading(true);

    // Fetch room meta
    fetch(`/api/v1/rooms/${nanoid}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success) {
          setRoom(data.data);
          if (data.data.challenge_status === 'active') {
            // Join challenge
            apiPost(`/rooms/${nanoid}/challenge/join`, {}).catch(() => {});
          }
        }
      })
      .catch(() => {});

    // Fetch questions
    apiGet<ChallengeQuestion[]>(`/rooms/${nanoid}/challenge/questions`)
      .then((qs) => {
        setQuestions(qs);
        if (qs[0]) starterCodeRef.current = qs[0].starter_code ?? '';
      })
      .catch(() => {});

    setLoading(false);
  }, [nanoid]);

  // ── Timer ticker ──────────────────────────────────────────────
  useEffect(() => {
    if (!room?.challenge_timer_end) return;

    const timerEnd = room.challenge_timer_end;
    const startedAt = room.challenge_started_at;

    const computeRemaining = () => {
      const end = new Date(timerEnd).getTime();
      const now = Date.now();
      const rem = Math.max(0, Math.floor((end - now) / 1000));
      setRemaining(rem);
      if (startedAt && now < end && now > new Date(startedAt).getTime()) {
        setTotalTime((end - new Date(startedAt).getTime()) / 1000);
      }
      if (rem === 0) {
        setRoom((prev) => (prev ? { ...prev, challenge_status: 'completed' } : prev));
      }
    };

    computeRemaining();
    const interval = setInterval(computeRemaining, 1000);
    return () => clearInterval(interval);
  }, [room?.challenge_timer_end, room?.challenge_started_at]);

  // ── Switch question ───────────────────────────────────────────
  const handleQuestionChange = (index: number) => {
    setCurrentQuestion(index);
    const q = questions[index];
    if (q) starterCodeRef.current = q.starter_code ?? '';
  };

  // ── Run / Submit ──────────────────────────────────────────────
  const handleRun = useCallback(async () => {
    if (isRunning) return;
    setIsRunning(true);
    setExecError(null);
    setExecResult(null);
    try {
      const result = await executeCode(language, currentCode(), undefined, nanoid);
      setExecResult(result);
    } catch (err) {
      setExecError((err as Error).message || 'Execution failed');
    } finally {
      setIsRunning(false);
    }
  }, [currentCode, isRunning, nanoid, language]);

  const handleSubmit = async () => {
    const q = questions[currentQuestion];
    if (!q || submitting) return;
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      const res = await apiPost<{ passed: number; total: number }>(`/rooms/${nanoid}/challenge/submit`, {
        question_id: q.id,
        code: currentCode(),
      });
      setSubmitMsg(`Submitted: ${res.passed}/${res.total} tests passed`);
      setExecResult(null);
    } catch (err) {
      setSubmitMsg((err as Error).message || 'Failed to submit');
    } finally {
      setSubmitting(false);
    }
  };

  // ── Loading ──────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="skeleton h-8 w-48" />
      </div>
    );
  }

  if (!room) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <h2 className="mb-1 text-lg font-semibold text-white">Room not found</h2>
        <Link to="/" className="text-xs text-brand-400 hover:text-brand-300">Back to home</Link>
      </div>
    );
  }

  // ── Waiting phase ────────────────────────────────────────────
  if (room.challenge_status === 'pending') {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="mb-4 text-4xl">⏳</div>
          <h2 className="mb-2 text-lg font-semibold text-white">Waiting for the challenge to begin</h2>
          <p className="text-sm text-surface-500">Room: {room.title}</p>
        </div>
      </div>
    );
  }

  // ── Completed ────────────────────────────────────────────────
  if (room.challenge_status === 'completed') {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="mb-4 text-4xl">🎉</div>
          <h2 className="mb-2 text-lg font-semibold text-white">Challenge complete</h2>
          {submitMsg && <p className="text-sm text-surface-500">{submitMsg}</p>}
        </div>
      </div>
    );
  }

  // ── Active challenge ─────────────────────────────────────────
  const q = questions[currentQuestion];
  const percent = totalTime > 0 ? (remaining / totalTime) * 100 : 0;

  return (
    <div className="flex h-full flex-col">
      {/* Top bar: title + timer */}
      <div className="flex h-12 items-center justify-between border-b border-surface-800/60 bg-surface-950/90 px-4">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold text-white">{room.title}</h1>
          <span className="text-[10px] text-surface-500">Challenge</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xs text-surface-400">Time remaining</span>
          <span className={`font-mono text-lg tabular-nums ${remaining < 300 ? 'text-error' : 'text-white'}`}>
            {formatTime(remaining * 1000)}
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-surface-800">
        <div className="h-full bg-brand-500 transition-all" style={{ width: `${percent}%` }} />
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: statement + question navigator */}
        <div className="w-1/3 border-r border-surface-800/60 bg-surface-950 p-4 overflow-y-auto">
          <h2 className="mb-2 text-sm font-semibold text-white">Challenge</h2>
          {questions.length > 1 && (
            <div className="mb-3 flex gap-1.5 flex-wrap">
              {questions.map((qq, i) => (
                <button
                  key={qq.id}
                  onClick={() => handleQuestionChange(i)}
                  className={`px-2 py-1 text-[10px] rounded ${i === currentQuestion ? 'bg-brand-600 text-white' : 'bg-surface-800 text-surface-400'}`}
                >
                  Q{i + 1}
                </button>
              ))}
            </div>
          )}
          {q ? (
            <>
              <h3 className="mb-2 text-base font-semibold text-white">{q.title}</h3>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-surface-300">{q.description}</div>
            </>
          ) : (
            <p className="text-sm text-surface-500">No questions available.</p>
          )}
        </div>

        {/* Right: editor + execution */}
        <div className="flex flex-1 flex-col">
          <div className="flex-1 relative">
            <MonacoEditor
              yDoc={challengeYjs.doc}
              provider={challengeYjs.provider}
              language={language}
              ref={editorRef}
              roomNanoid={nanoid}
            />
            {!challengeYjs.isConnected && (
              <div className="absolute top-2 right-2 text-[10px] text-surface-500">
                {challengeYjs.isSynced ? 'Syncing...' : 'Offline'}
              </div>
            )}
          </div>

          {/* Execution controls */}
          <div className="flex items-center gap-3 border-t border-surface-800/60 bg-surface-950 p-3">
            <RunButton onRun={handleRun} isRunning={isRunning} />
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-500 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Submitting...' : 'Submit Answer'}
            </button>
            {submitMsg && <span className="text-xs text-surface-400">{submitMsg}</span>}
          </div>
        </div>
      </div>

      <ExecutionPanel result={execResult} error={execError} isRunning={isRunning} onRetry={handleRun} />
    </div>
  );
}