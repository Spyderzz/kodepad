/**
 * Resend Email Service — College Verification OTP
 *
 * Sends .edu email OTP codes for college verification.
 * Uses the Resend API (free tier: 3k emails/month).
 */
import { randomInt } from 'node:crypto';
import { Resend } from 'resend';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export const resend = new Resend(config.resend.api_key);

const FROM_EMAIL = process.env.RESEND_FROM_EMAIL ?? 'noreply@kodepad.dev';
const OTP_TTL_MINUTES = 10;

/**
 * Generate a 6-digit OTP code.
 *
 * This code is the only thing standing between a caller and a college-verified
 * account, so it has to come from a CSPRNG. `Math.random()` is xorshift128+:
 * its internal state is recoverable from a short run of outputs, so an attacker
 * who can harvest codes for addresses they control can predict the codes issued
 * to anyone else. `randomInt` draws from the OS entropy pool and re-samples
 * values that fall outside the range, which also avoids the modulo bias a plain
 * `randomBytes(n) % 900000` would introduce.
 */
export function generateOtp(): string {
  // Upper bound is exclusive: 100000–999999, always six digits, no leading zero
  // to be lost by a client that treats the code as a number.
  return String(randomInt(100000, 1000000));
}

/**
 * Send a verification OTP email to a .edu address.
 */
export async function sendOtpEmail(email: string, code: string): Promise<boolean> {
  try {
    await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject: 'Verify your college email — Kodepad',
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
          <div style="font-size: 24px; font-weight: bold; color: #2f81f7; margin-bottom: 16px;">Kodepad</div>
          <h1 style="font-size: 20px; color: #e6edf3; margin-bottom: 8px;">Verify your .edu email</h1>
          <p style="color: #8b949e; margin-bottom: 20px;">Enter this code in Kodepad to verify your college affiliation:</p>
          <div style="background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 24px; text-align: center; margin-bottom: 20px;">
            <span style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #58a6ff;">${code}</span>
          </div>
          <p style="color: #8b949e; font-size: 12px;">This code expires in ${OTP_TTL_MINUTES} minutes.</p>
          <p style="color: #484f58; font-size: 12px; margin-top: 24px;">If you didn't request this, you can safely ignore this email.</p>
        </div>
      `,
    });

    logger.info('OTP email sent', { email });
    return true;
  } catch (err) {
    logger.error('Failed to send OTP email', { error: (err as Error).message, email });
    return false;
  }
}

export { OTP_TTL_MINUTES, FROM_EMAIL };
