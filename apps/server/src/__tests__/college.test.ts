/**
 * College Verification Tests
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── Mocks ──────────────────────────────────────────────────────

vi.mock('../services/resend.js', () => ({
  resend: { emails: { send: vi.fn().mockResolvedValue({}) } },
  generateOtp: vi.fn(() => '123456'),
  sendOtpEmail: vi.fn().mockResolvedValue(true),
  OTP_TTL_MINUTES: 10,
}));

const { mockSupabaseClient } = vi.hoisted(() => ({
  mockSupabaseClient: { from: vi.fn(), rpc: vi.fn() },
}));
vi.mock('../services/supabase.js', () => ({
  supabase: mockSupabaseClient,
  supabaseRead: mockSupabaseClient,
}));

const redisStore = new Map<string, { value: string; ttl: number; expires: number }>();
vi.mock('../services/redis.js', () => ({
  redis: {
    get: vi.fn((key: string) => {
      const entry = redisStore.get(key);
      if (!entry || Date.now() > entry.expires) return Promise.resolve(null);
      return Promise.resolve(entry.value);
    }),
    set: vi.fn((key: string, value: string) => {
      redisStore.set(key, { value, ttl: 3600, expires: Date.now() + 3600000 });
      return Promise.resolve('OK');
    }),
    incr: vi.fn((key: string) => {
      const entry = redisStore.get(key);
      const val = entry ? parseInt(entry.value) + 1 : 1;
      redisStore.set(key, { value: String(val), ttl: 3600, expires: Date.now() + 3600000 });
      return Promise.resolve(val);
    }),
    expire: vi.fn().mockResolvedValue(1),
    del: vi.fn().mockResolvedValue(1),
  },
}));

vi.mock('../lib/config.js', async () => ({
  config: (await import('./fixtures/config.js')).testConfig,
}));

function buildChain(resolvedValue?: unknown, updates?: Record<string, unknown>[]) {
  const thenFn = resolvedValue
    ? vi.fn((resolve: (v: unknown) => unknown) => resolve(resolvedValue))
    : vi.fn((resolve: (v: unknown) => unknown) => resolve({ data: null, error: null }));

  const chain = {
    select: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn((payload?: Record<string, unknown>) => {
      if (updates && payload) updates.push(payload);
      return chain;
    }),
    upsert: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    range: vi.fn(() => chain),
    url: '',
    headers: {},
    urlLengthLimit: 0,
    cloneRequestState: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(resolvedValue ?? { data: null, error: null })),
    maybeSingle: vi.fn(() => Promise.resolve(resolvedValue ?? { data: null, error: null })),
    then: thenFn,
  };
  return chain;
}

/** The `verification_codes` row a confirm run finds, unless a test says otherwise. */
function otpRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'vc1',
    email: 'student@test.edu',
    code: '123456',
    college_id: 'c1',
    attempts: 0,
    expires_at: new Date(Date.now() + 600000).toISOString(),
    verified_at: null,
    ...overrides,
  };
}

/**
 * Wire the Supabase mock for one `confirmVerification` run.
 *
 * The function touches `verification_codes` twice — once to find the newest
 * unverified code, once to claim it — so the mock has to tell those apart by
 * call order. `updates` collects every write payload, which is how a test
 * checks that the attempt counter is no longer maintained from here.
 */
async function mockConfirmFlow(opts: {
  row?: Record<string, unknown> | null;
  claimed?: boolean;
  attempt?: number | null;
  attemptError?: string;
} = {}) {
  const { supabase } = await import('../services/supabase.js');
  const { row = otpRow(), claimed = true, attempt = 1, attemptError } = opts;
  const updates: Record<string, unknown>[] = [];
  const chains: ReturnType<typeof buildChain>[] = [];
  let codeCalls = 0;

  vi.mocked(supabase.from).mockImplementation((table: string) => {
    let resolved: unknown = { data: null, error: null };
    if (table === 'verification_codes') {
      codeCalls++;
      resolved = codeCalls === 1
        ? { data: row, error: null }
        : { data: claimed ? { id: 'vc1' } : null, error: null };
    } else if (table === 'colleges') {
      resolved = { data: { id: 'c1', name: 'Test University' }, error: null };
    }
    const chain = buildChain(resolved, updates);
    chains.push(chain);
    return chain as never;
  });

  vi.mocked(supabase.rpc).mockResolvedValue(
    (attemptError
      ? { data: null, error: { message: attemptError } }
      : { data: attempt, error: null }) as never,
  );

  return { updates, chains, rpc: vi.mocked(supabase.rpc) };
}


// ─── Tests ────────────────────────────────────────────────────

describe('College Verification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    redisStore.clear();
  });

  it('extracts domain from .edu email', async () => {
    const { requestVerification } = await import('../services/college.js');
    const { supabase } = await import('../services/supabase.js');

    // Mock: no existing college, create one
    let callCount = 0;
    (vi.mocked(supabase.from)).mockImplementation((table: string) => {
      callCount++;
      if (table === 'colleges' && callCount === 1) {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        } as never;
      }
      if (table === 'colleges' && callCount === 2) {
        return {
          insert: vi.fn().mockReturnThis(),
          select: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({
            data: { id: 'c1', name: 'Test University', domain: 'test.edu', status: 'active', student_count: 0, logo_url: null, created_at: new Date().toISOString() },
            error: null,
          }),
        } as never;
      }
      if (table === 'verification_codes') {
        return {
          insert: vi.fn().mockResolvedValue({ data: null, error: null }),
        } as never;
      }
      return {
        select: vi.fn().mockResolvedValue({ data: null, error: null }),
      } as never;
    });

    const result = await requestVerification('student@test.edu');
    expect(result.success).toBe(true);
    expect(result.message).toContain('Verification code sent');
  });

  it('rejects non-academic email', async () => {
    const { requestVerification } = await import('../services/college.js');
    const result = await requestVerification('user@gmail.com');
    expect(result.success).toBe(false);
    expect(result.message).toContain('.edu');
  });

  it('rejects invalid email format', async () => {
    const { requestVerification } = await import('../services/college.js');
    const result = await requestVerification('notanemail');
    expect(result.success).toBe(false);
  });

  it('confirms OTP and marks user as verified', async () => {
    const { confirmVerification } = await import('../services/college.js');
    await mockConfirmFlow();

    const result = await confirmVerification('student@test.edu', '123456', 'u1');
    expect(result.success).toBe(true);
    expect(result.message).toContain('verified');
  });

  it('rejects wrong OTP code', async () => {
    const { confirmVerification } = await import('../services/college.js');
    await mockConfirmFlow({ row: otpRow({ attempts: 1 }), attempt: 2 });

    const result = await confirmVerification('student@test.edu', '999999', 'u1');
    expect(result.success).toBe(false);
    expect(result.message).toContain('attempt');
  });

  // The comparison is constant-time, which means hashing both sides before
  // comparing. A submitted code of the wrong length must still be a plain
  // rejection — `timingSafeEqual` throws on mismatched buffer lengths, and an
  // exception here would surface as a 500 instead of a failed attempt.
  const wrongCodes: [string, string][] = [
    ['a near miss', '123457'],
    ['a shared prefix', '123400'],
    ['a shorter code', '12345'],
    ['a longer code', '1234567'],
    ['an empty code', ''],
    ['a non-numeric code', 'abcdef'],
  ];

  it.each(wrongCodes)('rejects %s (%s) without throwing', async (_label, submitted) => {
    const { confirmVerification } = await import('../services/college.js');
    await mockConfirmFlow();

    const result = await confirmVerification('student@test.edu', submitted, 'u1');
    expect(result.success).toBe(false);
  });

  // ─── Attempt accounting ─────────────────────────────────────
  //
  // The counter belongs to the database. Incrementing it from here meant
  // reading, comparing, then writing `attempts + 1`, and concurrent requests
  // all read the same value — the cap counted rounds of guessing rather than
  // guesses, which puts a six-digit code within reach of a parallel guesser.

  it('spends an attempt through the database instead of writing the count itself', async () => {
    const { confirmVerification } = await import('../services/college.js');
    const { updates, rpc } = await mockConfirmFlow();

    await confirmVerification('student@test.edu', '999999', 'u1');

    expect(rpc).toHaveBeenCalledWith('consume_otp_attempt', { p_code_id: 'vc1' });
    expect(updates.some((u) => 'attempts' in u)).toBe(false);
  });

  it('counts down from the attempt number the database returned', async () => {
    const { confirmVerification } = await import('../services/college.js');
    // Five attempts allowed; this is the third to be spent.
    await mockConfirmFlow({ attempt: 3 });

    const result = await confirmVerification('student@test.edu', '999999', 'u1');
    expect(result.message).toContain('2 attempt(s) remaining');
  });

  it('refuses once the database reports the cap is spent', async () => {
    const { confirmVerification } = await import('../services/college.js');
    await mockConfirmFlow({ attempt: 6 });

    // The correct code must not get through on an attempt past the cap.
    const result = await confirmVerification('student@test.edu', '123456', 'u1');
    expect(result.success).toBe(false);
    expect(result.message).toContain('Too many incorrect attempts');
  });

  it('treats a code with nothing left to spend as already used', async () => {
    const { confirmVerification } = await import('../services/college.js');
    // The RPC returns no row when it finds the code already verified.
    await mockConfirmFlow({ attempt: null });

    const result = await confirmVerification('student@test.edu', '123456', 'u1');
    expect(result.success).toBe(false);
    expect(result.message).toContain('already been used');
  });

  it('fails closed when the attempt cannot be recorded', async () => {
    const { confirmVerification } = await import('../services/college.js');
    await mockConfirmFlow({ attemptError: 'function consume_otp_attempt does not exist' });

    // An unrecorded attempt is a free guess, so the request has to fail rather
    // than fall through to the comparison.
    const result = await confirmVerification('student@test.edu', '123456', 'u1');
    expect(result.success).toBe(false);
    expect(result.message).toContain('Verification failed');
  });

  it('gives every concurrent guess its own attempt number', async () => {
    const { confirmVerification } = await import('../services/college.js');
    const { supabase } = await import('../services/supabase.js');

    // Every request reads the same row, and it says zero attempts spent — which
    // is exactly why the count cannot be derived from it.
    vi.mocked(supabase.from).mockImplementation(() =>
      buildChain({ data: otpRow(), error: null }) as never);

    // Stands in for the row lock the real UPDATE takes: one caller at a time,
    // each leaving with a number nobody else got.
    let spent = 0;
    vi.mocked(supabase.rpc).mockImplementation(
      () => Promise.resolve({ data: ++spent, error: null }) as never);

    const guesses = await Promise.all(
      Array.from({ length: 5 }, () => confirmVerification('student@test.edu', '999999', 'u1')),
    );

    expect(spent).toBe(5);
    // Five distinct countdowns. The old read-compare-write produced five copies
    // of "4 attempt(s) remaining" and left the row at 1.
    expect(new Set(guesses.map((g) => g.message))).toEqual(new Set([
      'Incorrect code. 4 attempt(s) remaining.',
      'Incorrect code. 3 attempt(s) remaining.',
      'Incorrect code. 2 attempt(s) remaining.',
      'Incorrect code. 1 attempt(s) remaining.',
      'Too many incorrect attempts. Please request a new code.',
    ]));
  });

  it('rejects a correct code whose row was claimed concurrently', async () => {
    const { confirmVerification } = await import('../services/college.js');
    await mockConfirmFlow({ claimed: false });

    // Two requests can both pass the comparison; only the one that wins the
    // guarded update gets to verify the account.
    const result = await confirmVerification('student@test.edu', '123456', 'u1');
    expect(result.success).toBe(false);
    expect(result.message).toContain('already been used');
  });

  it('marks the code verified only while it is still unclaimed', async () => {
    const { confirmVerification } = await import('../services/college.js');
    const { chains } = await mockConfirmFlow();

    await confirmVerification('student@test.edu', '123456', 'u1');

    const claim = chains.find((chain) =>
      chain.update.mock.calls.some((call) => call[0] && 'verified_at' in call[0]));
    expect(claim?.is).toHaveBeenCalledWith('verified_at', null);
  });

  it('returns verification status for verified user', async () => {
    const { getVerificationStatus } = await import('../services/college.js');
    const { supabase } = await import('../services/supabase.js');

    let callCount = 0;
    (vi.mocked(supabase.from)).mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // users query
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: { college_verified_at: new Date().toISOString() }, error: null }),
        } as never;
      }
      // college_members query
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            college_id: 'c1',
            verified_at: new Date().toISOString(),
            colleges: { id: 'c1', name: 'Test University', domain: 'test.edu', status: 'active', student_count: 0, logo_url: null, created_at: new Date().toISOString() },
          },
          error: null,
        }),
      } as never;
    });

    const status = await getVerificationStatus('u1');
    expect(status.isVerified).toBe(true);
    expect(status.college?.name).toBe('Test University');
  });
});
