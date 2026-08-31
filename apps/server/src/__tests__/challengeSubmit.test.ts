/**
 * Challenge submission tests — language resolution and question scoping.
 *
 * `submitAnswer` takes a caller-supplied `question_id`, so it has to prove the
 * question belongs to the session's room, and it has to run the tests in the
 * room's configured language rather than assuming Python.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSupabase, mockExecuteCode } = vi.hoisted(() => ({
  mockSupabase: { from: vi.fn() },
  mockExecuteCode: vi.fn(),
}));

vi.mock('../services/supabase.js', () => ({ supabase: mockSupabase }));
vi.mock('../services/judge0.js', () => ({ executeCode: mockExecuteCode }));

const SESSION_ID = 'session-1';
const USER_ID = 'user-1';
const ROOM_ID = 'room-1';
const QUESTION_ID = 'question-1';

interface Fixture {
  roomLanguage?: string;
  questionRoomId?: string;
  sessionActive?: boolean;
}

/** Resolve a table read to a fixed row, whatever filters get chained onto it. */
function row(data: unknown, error: { message: string } | null = null) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'order', 'limit', 'insert', 'update']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.single = vi.fn(() => Promise.resolve({ data, error }));
  chain.maybeSingle = vi.fn(() => Promise.resolve({ data, error }));
  return chain;
}

function stubDb(fx: Fixture = {}) {
  const selects: Record<string, string[]> = {};

  mockSupabase.from.mockImplementation((table: string) => {
    if (table === 'challenge_sessions') {
      return row({
        id: SESSION_ID,
        user_id: USER_ID,
        room_id: ROOM_ID,
        current_question_index: 0,
        is_active: fx.sessionActive ?? true,
      });
    }
    if (table === 'challenge_questions') {
      const chain = row({
        id: QUESTION_ID,
        room_id: fx.questionRoomId ?? ROOM_ID,
        test_cases: [{ input: '1', expected_output: '2' }],
      });
      const originalSelect = chain.select as ReturnType<typeof vi.fn>;
      chain.select = vi.fn((cols: string) => {
        (selects.challenge_questions ??= []).push(cols);
        return originalSelect(cols);
      });
      return chain;
    }
    if (table === 'rooms') {
      return row({ language: fx.roomLanguage ?? 'python' });
    }
    if (table === 'challenge_submissions') {
      return row({ id: 'submission-1' });
    }
    return row(null);
  });

  return selects;
}

function passingJudge0() {
  mockExecuteCode.mockResolvedValue({
    status: 'Accepted',
    stdout: '2',
    stderr: null,
    exit_code: 0,
    time: '0.01',
    memory: 1024,
    token: 'token-1',
  });
}

async function submit(questionId = QUESTION_ID) {
  const { submitAnswer } = await import('../services/challenge.js');
  return submitAnswer(SESSION_ID, USER_ID, { question_id: questionId, code: 'print(2)' });
}

describe('submitAnswer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs tests in the room's configured language", async () => {
    stubDb({ roomLanguage: 'javascript' });
    passingJudge0();

    const result = await submit();

    expect(result.success).toBe(true);
    expect(result.passed).toBe(1);
    expect(mockExecuteCode).toHaveBeenCalledWith('javascript', 'print(2)', '1');
  });

  it('falls back to python when the room language has no Judge0 runtime', async () => {
    stubDb({ roomLanguage: 'brainfuck' });
    passingJudge0();

    await submit();

    expect(mockExecuteCode).toHaveBeenCalledWith('python', 'print(2)', '1');
  });

  it('does not ask PostgREST to embed challenge_questions into itself', async () => {
    const selects = stubDb();
    passingJudge0();

    await submit();

    for (const cols of selects.challenge_questions ?? []) {
      expect(cols).not.toContain('challenge_questions!inner');
    }
    expect(selects.challenge_questions).toContain('*');
  });

  it("rejects a question belonging to another room", async () => {
    stubDb({ questionRoomId: 'some-other-room' });
    passingJudge0();

    const result = await submit();

    expect(result).toEqual({ success: false, message: 'Question not found' });
    expect(mockExecuteCode).not.toHaveBeenCalled();
  });

  it('rejects submissions on an inactive session', async () => {
    stubDb({ sessionActive: false });
    passingJudge0();

    const result = await submit();

    expect(result).toEqual({ success: false, message: 'Challenge not active' });
    expect(mockExecuteCode).not.toHaveBeenCalled();
  });

  it('rejects a session owned by somebody else', async () => {
    stubDb();
    passingJudge0();

    const { submitAnswer } = await import('../services/challenge.js');
    const result = await submitAnswer(SESSION_ID, 'someone-else', {
      question_id: QUESTION_ID,
      code: 'print(2)',
    });

    expect(result).toEqual({ success: false, message: 'Not authorized' });
    expect(mockExecuteCode).not.toHaveBeenCalled();
  });

  it('surfaces a question lookup failure instead of reporting it as missing', async () => {
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'challenge_sessions') {
        return row({
          id: SESSION_ID,
          user_id: USER_ID,
          room_id: ROOM_ID,
          current_question_index: 0,
          is_active: true,
        });
      }
      if (table === 'challenge_questions') {
        return row(null, { message: 'connection reset' });
      }
      return row(null);
    });
    passingJudge0();

    const result = await submit();

    expect(result).toEqual({ success: false, message: 'Failed to load question' });
    expect(mockExecuteCode).not.toHaveBeenCalled();
  });
});
