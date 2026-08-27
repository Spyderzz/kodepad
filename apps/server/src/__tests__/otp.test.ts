/**
 * OTP Generation Tests
 *
 * The code is the whole authorization check for college verification, so these
 * assert its shape and — more importantly — that it does not come from
 * `Math.random()`, whose state an attacker can recover from observed output.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('resend', () => ({
  Resend: vi.fn().mockImplementation(() => ({ emails: { send: vi.fn() } })),
}));

vi.mock('../lib/config.js', async () => ({
  config: (await import('./fixtures/config.js')).testConfig,
}));

describe('generateOtp', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('always produces six digits', async () => {
    const { generateOtp } = await import('../services/resend.js');

    for (let i = 0; i < 500; i++) {
      expect(generateOtp()).toMatch(/^[1-9]\d{5}$/);
    }
  });

  it('stays inside the 100000–999999 range', async () => {
    const { generateOtp } = await import('../services/resend.js');

    for (let i = 0; i < 500; i++) {
      const n = Number(generateOtp());
      expect(n).toBeGreaterThanOrEqual(100000);
      expect(n).toBeLessThanOrEqual(999999);
    }
  });

  it('does not draw from Math.random', async () => {
    const { generateOtp } = await import('../services/resend.js');

    // Pinning the PRNG would freeze the output of any `Math.random()`-based
    // generator. A CSPRNG-backed one keeps varying.
    vi.spyOn(Math, 'random').mockReturnValue(0.42);

    const codes = new Set(Array.from({ length: 50 }, () => generateOtp()));
    expect(codes.size).toBeGreaterThan(1);
  });

  it('spreads across the range', async () => {
    const { generateOtp } = await import('../services/resend.js');

    // A degenerate generator (constant, or a tiny cycle) fails this; 900k
    // possible values make a collision-heavy sample of 1000 vanishingly rare.
    const codes = new Set(Array.from({ length: 1000 }, () => generateOtp()));
    expect(codes.size).toBeGreaterThan(990);
  });
});
