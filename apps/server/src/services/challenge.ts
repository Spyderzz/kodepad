/**
 * Challenge Service — Question bank, lifecycle, candidate sessions, test runner.
 *
 * Uses existing Judge0 service for code execution.
 */
import { supabase } from './supabase.js';
import { logger } from '../lib/logger.js';
import { submitCode, getSubmission } from './judge0.js';
import type {
  ChallengeQuestion,
  TestCase,
  ChallengeSession,
  ChallengeSubmission,
  ChallengeStatus,
  ChallengeQuestionCreateRequest,
  ChallengeQuestionUpdateRequest,
  ChallengeSubmitRequest,
} from '@kodepad/shared';

// ─── Test Runner ──────────────────────────────────────────────────

/**
 * Run code against test cases using Judge0.
 * Returns { passed, total, details }.
 */
async function runTests(
  code: string,
  language: string,
  testCases: TestCase[],
): Promise<{ passed: number; total: number; details: Array<{ testIndex: number; passed: boolean; actual: string; expected: string }> }> {
  if (!testCases || testCases.length === 0) {
    return { passed: 0, total: 0, details: [] };
  }

  const details: Array<{ testIndex: number; passed: boolean; actual: string; expected: string }> = [];
  let passed = 0;

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    try {
      const token = await submitCode('python', code, tc.input);
      // Poll for result
      let result: { status: string; stdout: string | null; stderr: string | null; exit_code: number | null; time: string | null; memory: number | null } | null = null;
      const maxAttempts = 30;
      let attempts = 0;

      while (attempts < maxAttempts) {
        result = await getSubmission(token);
        if (result !== null) break;
        attempts++;
        await new Promise((r) => setTimeout(r, 1000));
      }

      if (!result) {
        details.push({ testIndex: i, passed: false, actual: '', expected: tc.expected_output });
        continue;
      }

      const actual = (result.stdout ?? '').trim();
      const expected = (tc.expected_output ?? '').trim();
      const didPass = actual === expected;

      if (didPass) passed++;
      details.push({ testIndex: i, passed: didPass, actual: actual.slice(0, 500), expected: expected.slice(0, 500) });
    } catch (err) {
      details.push({ testIndex: i, passed: false, actual: (err as Error).message, expected: tc.expected_output });
    }
  }

  return { passed, total: testCases.length, details };
}

// ─── Question Bank ────────────────────────────────────────────────

/**
 * Add a question to a room's challenge bank.
 */
export async function addQuestion(
  roomId: string,
  data: ChallengeQuestionCreateRequest,
  userId: string,
): Promise<{ success: boolean; message: string; question?: ChallengeQuestion }> {
  // Verify room exists and user is owner
  const { data: room } = await supabase
    .from('rooms')
    .select('id, owner_id')
    .eq('id', roomId)
    .single();

  if (!room || room.owner_id !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  const { question_index, title, description, starter_code, test_cases, time_limit_seconds } = data;

  const { data: question, error } = await supabase
    .from('challenge_questions')
    .insert({
      room_id: roomId,
      question_index,
      title: title.trim(),
      description: description.trim(),
      starter_code: starter_code?.trim() ?? '',
      test_cases: test_cases ?? [],
      time_limit_seconds: time_limit_seconds ?? null,
    })
    .select()
    .single();

  if (error || !question) {
    logger.error('Failed to add challenge question', { error: error?.message, roomId });
    return { success: false, message: 'Failed to add question' };
  }

  return { success: true, message: 'Question added', question };
}

/**
 * Update a challenge question.
 */
export async function updateQuestion(
  roomId: string,
  questionId: string,
  userId: string,
  data: ChallengeQuestionUpdateRequest,
): Promise<{ success: boolean; message: string; question?: ChallengeQuestion }> {
  const { data: question } = await supabase
    .from('challenge_questions')
    .select('id, room_id')
    .eq('id', questionId)
    .single();

  if (!question || question.room_id !== roomId) {
    return { success: false, message: 'Question not found' };
  }

  // Verify ownership
  const { data: room } = await supabase
    .from('rooms')
    .select('owner_id')
    .eq('id', roomId)
    .single();

  if (!room || room.owner_id !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  const updates: Record<string, unknown> = {};
  if (data.title !== undefined) updates.title = data.title.trim();
  if (data.description !== undefined) updates.description = data.description.trim();
  if (data.starter_code !== undefined) updates.starter_code = data.starter_code.trim();
  if (data.test_cases !== undefined) updates.test_cases = data.test_cases;
  if (data.time_limit_seconds !== undefined) updates.time_limit_seconds = data.time_limit_seconds;

  if (Object.keys(updates).length === 0) {
    return { success: false, message: 'No fields to update' };
  }

  const { data: updated, error } = await supabase
    .from('challenge_questions')
    .update(updates)
    .eq('id', questionId)
    .select()
    .single();

  if (error || !updated) {
    return { success: false, message: 'Failed to update question' };
  }

  return { success: true, message: 'Question updated', question: updated };
}

/**
 * Delete a challenge question.
 */
export async function deleteQuestion(
  roomId: string,
  questionId: string,
  userId: string,
): Promise<{ success: boolean; message: string }> {
  const { data: question } = await supabase
    .from('challenge_questions')
    .select('id, room_id')
    .eq('id', questionId)
    .single();

  if (!question || question.room_id !== roomId) {
    return { success: false, message: 'Question not found' };
  }

  const { data: room } = await supabase
    .from('rooms')
    .select('owner_id')
    .eq('id', roomId)
    .single();

  if (!room || room.owner_id !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  const { error } = await supabase
    .from('challenge_questions')
    .delete()
    .eq('id', questionId);

  if (error) {
    return { success: false, message: 'Failed to delete question' };
  }

  return { success: true, message: 'Question deleted' };
}

/**
 * List all questions for a room.
 */
export async function getQuestions(
  roomId: string,
): Promise<ChallengeQuestion[]> {
  const { data, error } = await supabase
    .from('challenge_questions')
    .select('*')
    .eq('room_id', roomId)
    .order('question_index', { ascending: true });

  if (error) {
    logger.error('Failed to get challenge questions', { error: error.message, roomId });
    return [];
  }

  return (data ?? []) as ChallengeQuestion[];
}

/**
 * Get a specific question by index.
 */
export async function getQuestion(
  roomId: string,
  questionIndex: number,
): Promise<ChallengeQuestion | null> {
  const { data, error } = await supabase
    .from('challenge_questions')
    .select('*')
    .eq('room_id', roomId)
    .eq('question_index', questionIndex)
    .maybeSingle();

  if (error || !data) return null;
  return data as ChallengeQuestion;
}

// ─── Challenge Lifecycle ──────────────────────────────────────────

/**
 * Start a challenge: set status=active, record start time, compute timer end.
 */
export async function startChallenge(
  roomId: string,
  userId: string,
): Promise<{ success: boolean; message: string }> {
  // Verify ownership
  const { data: room } = await supabase
    .from('rooms')
    .select('id, owner_id, challenge_status, challenge_timer_end')
    .eq('id', roomId)
    .single();

  if (!room || room.owner_id !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  if (room.challenge_status === 'active') {
    return { success: false, message: 'Challenge already active' };
  }

  // Total time = sum of per-question limits (or default)
  const { data: questions } = await supabase
    .from('challenge_questions')
    .select('time_limit_seconds')
    .eq('room_id', roomId);

  const totalSeconds = (questions ?? []).reduce((sum, q) => sum + (q.time_limit_seconds ?? 1800), 0) || 3600;
  const timerEnd = new Date(Date.now() + totalSeconds * 1000).toISOString();

  const { error } = await supabase
    .from('rooms')
    .update({
      challenge_status: 'active',
      challenge_started_at: new Date().toISOString(),
      challenge_timer_end: timerEnd,
    })
    .eq('id', roomId);

  if (error) {
    logger.error('Failed to start challenge', { error: error.message, roomId });
    return { success: false, message: 'Failed to start challenge' };
  }

  return { success: true, message: 'Challenge started' };
}

/**
 * End a challenge: set status=completed.
 */
export async function endChallenge(
  roomId: string,
  userId: string,
): Promise<{ success: boolean; message: string }> {
  const { data: room } = await supabase
    .from('rooms')
    .select('id, owner_id, challenge_status')
    .eq('id', roomId)
    .single();

  if (!room || room.owner_id !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  if (room.challenge_status !== 'active') {
    return { success: false, message: 'Challenge not active' };
  }

  const { error } = await supabase
    .from('rooms')
    .update({
      challenge_status: 'completed',
      challenge_timer_end: null,
    })
    .eq('id', roomId);

  if (error) {
    return { success: false, message: 'Failed to end challenge' };
  }

  // Deactivate all sessions
  await supabase
    .from('challenge_sessions')
    .update({ is_active: false, completed_at: new Date().toISOString() })
    .eq('room_id', roomId)
    .eq('is_active', true);

  return { success: true, message: 'Challenge ended' };
}

/**
 * Get all candidate sessions for a room (interviewer view).
 */
export async function getCandidateSessions(
  roomId: string,
): Promise<ChallengeSession[]> {
  const { data, error } = await supabase
    .from('challenge_sessions')
    .select('*')
    .eq('room_id', roomId)
    .order('joined_at', { ascending: true });

  if (error) {
    logger.error('Failed to get candidate sessions', { error: error.message, roomId });
    return [];
  }

  return (data ?? []) as ChallengeSession[];
}

/**
 * Submit an answer for the current question.
 * Runs test cases and records submission.
 */
export async function submitAnswer(
  sessionId: string,
  userId: string,
  data: ChallengeSubmitRequest,
): Promise<{ success: boolean; message: string; passed?: number; total?: number }> {
  // Verify session ownership
  const { data: session } = await supabase
    .from('challenge_sessions')
    .select('id, user_id, room_id, current_question_index, is_active')
    .eq('id', sessionId)
    .single();

  if (!session || session.user_id !== userId) {
    return { success: false, message: 'Not authorized' };
  }

  if (!session.is_active) {
    return { success: false, message: 'Challenge not active' };
  }

  const { code, question_id } = data;

  // Fetch question
  const { data: question } = await supabase
    .from('challenge_questions')
    .select('*, challenge_questions!inner(room_id)')
    .eq('id', question_id)
    .single();

  if (!question) {
    return { success: false, message: 'Question not found' };
  }

  // Run tests
  const testCases = (question.test_cases ?? []) as TestCase[];
  const language = 'python'; // Could be per-room config

  const { passed, total, details } = await runTests(code, language, testCases);

  // Record submission
  const { data: submission, error } = await supabase
    .from('challenge_submissions')
    .insert({
      session_id: sessionId,
      question_id: data.question_id,
      code,
      passed_tests: passed,
      total_tests: total,
      execution_time_ms: null, // Could extract from Judge0 result
    })
    .select()
    .single();

  if (error || !submission) {
    logger.error('Failed to record submission', { error: error?.message });
    return { success: false, message: 'Failed to record submission' };
  }

  // Advance to next question if this was the last test
  // For MVP: each question submitted once; advance manually or on correct pass
  // Here we just record; client handles advancement

  return { success: true, message: 'Submission recorded', passed, total };
}

/**
 * Get candidate results for a room (interviewer results view).
 */
export async function getRoomResults(
  roomId: string,
): Promise<Array<{
  user_id: string;
  username: string | null;
  display_name: string | null;
  questions_solved: number;
  total_passed_tests: number;
  total_tests: number;
  total_execution_ms: number;
  submissions: ChallengeSubmission[];
}>> {
  // Get all sessions
  const sessions = await getCandidateSessions(roomId);
  const sessionIds = sessions.map((s) => s.id);

  if (sessionIds.length === 0) return [];

  // Get all submissions for these sessions
  const { data: subs } = await supabase
    .from('challenge_submissions')
    .select('*')
    .in('session_id', sessionIds);

  const submissionsBySession = new Map<string, ChallengeSubmission[]>();
  for (const sub of (subs ?? []) as ChallengeSubmission[]) {
    if (!submissionsBySession.has(sub.session_id)) {
      submissionsBySession.set(sub.session_id, []);
    }
    submissionsBySession.get(sub.session_id)!.push(sub);
  }

  // Fetch user info
  const userIds = sessions.map((s) => s.user_id);
  const { data: users } = await supabase
    .from('users')
    .select('id, username, display_name')
    .in('id', userIds);

  const userMap = new Map((users ?? []).map((u) => [u.id, u]));

  return sessions.map((s) => {
    const subs = submissionsBySession.get(s.id) ?? [];
    const user = userMap.get(s.user_id);
    const passed = subs.reduce((sum, sub) => sum + sub.passed_tests, 0);
    const total = subs.reduce((sum, sub) => sum + sub.total_tests, 0);
    const time = subs.reduce((sum, sub) => sum + (sub.execution_time_ms ?? 0), 0);

    return {
      user_id: s.user_id,
      username: user?.username ?? null,
      display_name: user?.display_name ?? null,
      questions_solved: subs.filter((sub) => sub.passed_tests === sub.total_tests && sub.total_tests > 0).length,
      total_passed_tests: passed,
      total_tests: total,
      total_execution_ms: time,
      submissions: subs,
    };
  });
}

/**
 * Get candidate's active session in a room.
 */
export async function getActiveSession(
  roomId: string,
  userId: string,
): Promise<ChallengeSession | null> {
  const { data } = await supabase
    .from('challenge_sessions')
    .select('*')
    .eq('room_id', roomId)
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();

  return data as ChallengeSession | null;
}

/**
 * Create or get candidate session (joining challenge).
 */
export async function joinChallenge(
  roomId: string,
  userId: string,
): Promise<{ success: boolean; message: string; session?: ChallengeSession }> {
  // Check room is a challenge room and active
  const { data: room } = await supabase
    .from('rooms')
    .select('id, room_type, challenge_status, challenge_started_at')
    .eq('id', roomId)
    .single();

  if (!room || room.room_type !== 'challenge') {
    return { success: false, message: 'Not a challenge room' };
  }

  if (room.challenge_status !== 'active') {
    return { success: false, message: 'Challenge not active' };
  }

  // Check if already joined
  let { data: existing } = await supabase
    .from('challenge_sessions')
    .select('*')
    .eq('room_id', roomId)
    .eq('user_id', userId)
    .maybeSingle();

  if (existing) {
    return { success: true, message: 'Already joined', session: existing };
  }

  const { data: session, error } = await supabase
    .from('challenge_sessions')
    .insert({
      room_id: roomId,
      user_id: userId,
      current_question_index: 0,
      is_active: true,
    })
    .select()
    .single();

  if (error || !session) {
    return { success: false, message: 'Failed to join challenge' };
  }

  return { success: true, message: 'Joined challenge', session };
}