import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { apiGet, apiPost, apiPatch, apiDelete } from '../services/api';
import { useChallengeYjs } from '../hooks/useChallengeYjs';
import MonacoEditor from '../components/editor/MonacoEditor';
import { SUPPORTED_LANGUAGES } from '@kodepad/shared';
import type {
  ChallengeQuestion,
  ChallengeSession,
  ChallengeResult,
  TestCase,
  ChallengeStatus,
  SupportedLanguage,
} from '@kodepad/shared';

const DEFAULT_LANGUAGE: SupportedLanguage = 'python';

/** `rooms.language` is free-form text, so narrow it before Monaco sees it. */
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

interface CandidateTab {
  userId: string;
  username: string;
  docYjs: ReturnType<typeof useChallengeYjs>;
}

function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function ChallengeInterviewerView() {
  const { nanoid } = useParams<{ nanoid: string }>();
  const { isSignedIn, isLoaded } = useAuth();

  const [room, setRoom] = useState<RoomMeta | null>(null);
  const [questions, setQuestions] = useState<ChallengeQuestion[]>([]);
  const [sessions, setSessions] = useState<ChallengeSession[]>([]);
  const [results, setResults] = useState<ChallengeResult[]>([]);
  const [loading, setLoading] = useState(true);

  // Timer
  const [remaining, setRemaining] = useState(0);
  const [totalTime, setTotalTime] = useState(0);

  // Question editor (setup phase)
  const [showAddQ, setShowAddQ] = useState(false);
  const [newQ, setNewQ] = useState({
    title: '',
    description: '',
    starter_code: '',
    test_cases: [] as TestCase[],
    time_limit_seconds: 1800,
  });

  // Active tab (interviewer multiplex)
  const [activeCandidate, setActiveCandidate] = useState<string | null>(null);

  // ── Load room + questions ─────────────────────────────────────
  useEffect(() => {
    if (!nanoid) return;
    setLoading(true);

    fetch(`/api/v1/rooms/${nanoid}`)
      .then((r) => r.json())
      .then((data) => data.success && setRoom(data.data))
      .catch(() => {});

    apiGet<ChallengeQuestion[]>(`/rooms/${nanoid}/challenge/questions`)
      .then((qs) => setQuestions(qs))
      .catch(() => {});

    setLoading(false);
  }, [nanoid]);

  // ── Refresh sessions periodically (interviewer) ──────────────
  const refreshSessions = useCallback(() => {
    if (!nanoid) return;
    apiGet<ChallengeSession[]>(`/rooms/${nanoid}/challenge/sessions`)
      .then((s) => setSessions(s))
      .catch(() => {});
  }, [nanoid]);

  useEffect(() => {
    refreshSessions();
    const interval = setInterval(refreshSessions, 5000);
    return () => clearInterval(interval);
  }, [refreshSessions]);

  // ── Timer ticker ──────────────────────────────────────────────
  useEffect(() => {
    if (!room?.challenge_timer_end) return;

    const computeRemaining = () => {
      const end = new Date(room.challenge_timer_end!).getTime();
      const now = Date.now();
      const rem = Math.max(0, Math.floor((end - now) / 1000));
      setRemaining(rem);
      if (room.challenge_started_at) {
        const start = new Date(room.challenge_started_at).getTime();
        if (now > start) setTotalTime((end - start) / 1000);
      }
      if (rem === 0) setRoom(room ? { ...room, challenge_status: 'completed' } : room);
    };

    computeRemaining();
    const interval = setInterval(computeRemaining, 1000);
    return () => clearInterval(interval);
  }, [room]);

  // ── Actions ──────────────────────────────────────────────────
  const handleStart = async () => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/challenge/start`, {});
    // Refetch room to get timer end
    fetch(`/api/v1/rooms/${nanoid}`)
      .then((r) => r.json())
      .then((data) => data.success && setRoom(data.data));
  };

  const handleEnd = async () => {
    if (!nanoid) return;
    await apiPost(`/rooms/${nanoid}/challenge/end`, {});
    setRoom(room ? { ...room, challenge_status: 'completed' } : room);
    loadResults();
  };

  const loadResults = useCallback(async () => {
    if (!nanoid) return;
    try {
      const res = await apiGet<ChallengeResult[]>(`/rooms/${nanoid}/challenge/results`);
      setResults(res);
    } catch {}
  }, [nanoid]);

  useEffect(() => {
    if (room?.challenge_status === 'completed') loadResults();
  }, [room?.challenge_status, loadResults]);

  // ── Question bank management (setup) ──────────────────────────
  const handleAddQuestion = async () => {
    if (!nanoid || !newQ.title) return;
    try {
      await apiPost(`/rooms/${nanoid}/challenge/questions`, {
        question_index: questions.length,
        title: newQ.title,
        description: newQ.description,
        starter_code: newQ.starter_code,
        test_cases: newQ.test_cases,
        time_limit_seconds: newQ.time_limit_seconds,
      });
      const qs = await apiGet<ChallengeQuestion[]>(`/rooms/${nanoid}/challenge/questions`);
      setQuestions(qs);
      setShowAddQ(false);
      setNewQ({ title: '', description: '', starter_code: '', test_cases: [] as TestCase[], time_limit_seconds: 1800 });
    } catch (err) {
      alert((err as Error).message || 'Failed to add question');
    }
  };

  const handleDeleteQuestion = async (qId: string) => {
    if (!nanoid) return;
    try {
      await apiDelete(`/rooms/${nanoid}/challenge/questions/${qId}`);
      const qs = await apiGet<ChallengeQuestion[]>(`/rooms/${nanoid}/challenge/questions`);
      setQuestions(qs);
    } catch (err) {
      alert((err as Error).message || 'Failed to delete question');
    }
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `challenge-results-${nanoid}.json`;
    a.click();
    URL.revokeObjectURL(url);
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

  // ═══ SETUP PHASE ═══════════════════════════════════════════
  if (room.challenge_status === 'pending') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-lg font-semibold text-white">{room.title}</h1>
            <p className="text-xs text-surface-500">Challenge setup</p>
          </div>
          <div className="flex gap-2 items-center">
            <span className="text-xs text-surface-500">Share link:</span>
            <code className="px-2 py-1 text-xs bg-surface-800 rounded">{window.location.origin}/room/{nanoid}</code>
          </div>
        </div>

        {/* Question bank */}
        <div className="rounded-2xl border border-surface-800/60 bg-surface-900/60 p-5 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-white">Question Bank ({questions.length})</h2>
            <button
              onClick={() => setShowAddQ(!showAddQ)}
              className="rounded-lg bg-surface-800/80 px-3 py-1.5 text-xs font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
            >
              + Add Question
            </button>
          </div>

          {showAddQ && (
            <div className="mb-4 p-4 bg-surface-800/50 rounded-lg space-y-3">
              <input
                type="text"
                value={newQ.title}
                onChange={(e) => setNewQ({ ...newQ, title: e.target.value })}
                placeholder="Question title"
                className="w-full rounded-lg bg-surface-900 border border-surface-700 px-3 py-2 text-sm text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
              />
              <textarea
                value={newQ.description}
                onChange={(e) => setNewQ({ ...newQ, description: e.target.value })}
                placeholder="Question description (markdown)"
                rows={4}
                className="w-full rounded-lg bg-surface-900 border border-surface-700 px-3 py-2 text-sm text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
              />
              <textarea
                value={newQ.starter_code}
                onChange={(e) => setNewQ({ ...newQ, starter_code: e.target.value })}
                placeholder="Starter code"
                rows={3}
                className="w-full font-mono rounded-lg bg-surface-900 border border-surface-700 px-3 py-2 text-xs text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  value={newQ.time_limit_seconds}
                  onChange={(e) => setNewQ({ ...newQ, time_limit_seconds: parseInt(e.target.value) })}
                  placeholder="Time limit (seconds)"
                  className="flex-1 rounded-lg bg-surface-900 border border-surface-700 px-3 py-2 text-sm text-white placeholder:text-surface-500 outline-none focus:border-brand-500/50"
                />
                <button
                  onClick={handleAddQuestion}
                  className="rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-500"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {questions.length === 0 ? (
            <p className="text-sm text-surface-500">No questions yet. Add one to begin.</p>
          ) : (
            <div className="space-y-2">
              {questions.map((q, i) => (
                <div key={q.id} className="flex items-center justify-between p-3 bg-surface-800/50 rounded-lg">
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate">Q{i + 1}: {q.title}</p>
                    <p className="text-xs text-surface-500">{(q.test_cases ?? []).length} test cases</p>
                  </div>
                  <button
                    onClick={() => handleDeleteQuestion(q.id)}
                    className="px-2 py-1 text-xs text-error bg-error/10 hover:bg-error/20 rounded"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Start button */}
        <button
          onClick={handleStart}
          disabled={questions.length === 0}
          className="w-full rounded-xl bg-brand-600 py-3 text-sm font-semibold text-white hover:bg-brand-500 disabled:opacity-40 transition-all"
        >
          Start Challenge
        </button>
      </div>
    );
  }

  // ═══ RESULTS PHASE ═════════════════════════════════════════
  if (room.challenge_status === 'completed') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-lg font-semibold text-white">{room.title} — Results</h1>
          <button
            onClick={handleExport}
            className="rounded-lg bg-surface-800/80 px-3 py-1.5 text-xs font-medium text-surface-300 hover:bg-surface-700/80 hover:text-white transition-colors"
          >
            Export JSON
          </button>
        </div>

        {results.length === 0 ? (
          <p className="text-sm text-surface-500">No candidate submissions yet.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-surface-800/60">
            <table className="w-full">
              <thead className="bg-surface-800/60 border-b border-surface-700">
                <tr>
                  <th className="px-4 py-3 text-left text-xs text-surface-400">Candidate</th>
                  <th className="px-4 py-3 text-left text-xs text-surface-400">Solved</th>
                  <th className="px-4 py-3 text-left text-xs text-surface-400">Tests</th>
                  <th className="px-4 py-3 text-right text-xs text-surface-400">Submissions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-800">
                {results.map((r) => (
                  <tr key={r.user_id} className="bg-surface-900/60">
                    <td className="px-4 py-3 text-sm text-white">{r.display_name || r.username || 'Candidate'}</td>
                    <td className="px-4 py-3 text-sm text-surface-300">{r.questions_solved}</td>
                    <td className="px-4 py-3 text-sm text-surface-300">{r.total_passed_tests}/{r.total_tests}</td>
                    <td className="px-4 py-3 text-sm text-surface-500 text-right">{r.submissions.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // ═══ ACTIVE PHASE (interviewer multiplex) ══════════════════
  const percent = totalTime > 0 ? (remaining / totalTime) * 100 : 0;
  const availableCandidates = sessions.filter((s) => s.is_active);

  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <div className="flex h-12 items-center justify-between border-b border-surface-800/60 bg-surface-950/90 px-4">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-semibold text-white">{room.title}</h1>
          <span className="text-[10px] text-surface-500">Live — {availableCandidates.length} candidates</span>
        </div>
        <div className="flex items-center gap-4">
          <span className={`font-mono text-lg tabular-nums ${remaining < 300 ? 'text-error' : 'text-white'}`}>
            {formatTime(remaining * 1000)}
          </span>
          <button
            onClick={handleEnd}
            className="rounded-lg bg-error/10 border border-error/20 px-3 py-1.5 text-xs font-medium text-error hover:bg-error/20 transition-colors"
          >
            End Challenge
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-surface-800">
        <div className="h-full bg-brand-500 transition-all" style={{ width: `${percent}%` }} />
      </div>

      {/* Candidate tabs + view */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex-1 flex flex-col">
          {/* Candidate tab bar */}
          <div className="flex h-10 border-b border-surface-800/60 bg-surface-950 overflow-x-auto">
            {availableCandidates.length === 0 ? (
              <button className="px-4 text-xs text-surface-500">No candidates connected</button>
            ) : (
              availableCandidates.map((s) => (
                <button
                  key={s.user_id}
                  onClick={() => setActiveCandidate(s.user_id)}
                  className={`px-4 flex items-center gap-2 text-[10px] transition-colors ${
                    activeCandidate === s.user_id
                      ? 'text-white bg-surface-900/80 border-b-2 border-brand-500'
                      : 'text-surface-400 hover:text-white hover:bg-surface-900/40'
                  }`}
                >
                  Candidate {s.user_id.slice(0, 4)}
                </button>
              ))
            )}
          </div>

          {/* Active candidate editor (read-only) */}
          <div className="flex-1 relative">
            {activeCandidate ? (
              <CandidateViewer
                userId={activeCandidate}
                nanoid={nanoid ?? ''}
                language={toSupportedLanguage(room?.language)}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <p className="text-sm text-surface-500">Select a candidate tab to view their live code</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Per-candidate read-only viewer using the challenge Yjs hook
function CandidateViewer({
  userId,
  nanoid,
  language,
}: {
  userId: string;
  nanoid: string;
  language: SupportedLanguage;
}) {
  const yjs = useChallengeYjs({ roomNanoid: nanoid, candidateDbUserId: userId });
  return (
    <>
      <MonacoEditor yDoc={yjs.doc} provider={yjs.provider} language={language} readOnly />
      {!yjs.isConnected && (
        <div className="absolute top-2 right-2 text-[10px] text-surface-500">
          {yjs.isSynced ? 'Syncing...' : 'Connecting...'}
        </div>
      )}
    </>
  );
}