/**
 * College Verification Service
 *
 * Student-initiated .edu email OTP flow.
 * Send OTP → verify code → mark user as college-verified.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { supabase } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';
import { generateOtp, sendOtpEmail, OTP_TTL_MINUTES } from './resend.js';
import type { College } from '../db/schema.js';

const MAX_OTP_ATTEMPTS = 5;

// Per-user OTP request limit (5 per hour) — prevents using one account to
// spray OTP emails at arbitrary addresses.
const MAX_OTP_PER_USER_PER_HOUR = 5;

/**
 * Compare a submitted code against the stored one without leaking it through
 * response time.
 *
 * String `!==` short-circuits at the first differing byte, so how long the
 * comparison takes correlates with how many leading digits were right. Hashing
 * both sides first gives `timingSafeEqual` two fixed-width buffers — it throws
 * on a length mismatch, and the length of the submitted code is itself
 * something we would rather not confirm.
 */
function codesMatch(stored: string, submitted: string): boolean {
  const a = createHash('sha256').update(stored, 'utf8').digest();
  const b = createHash('sha256').update(submitted, 'utf8').digest();
  return timingSafeEqual(a, b);
}

/**
 * Extract the domain from an email address.
 */
function extractDomain(email: string): string | null {
  const match = email.match(/@([\w.-]+\.[a-z]{2,})$/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Check if an email domain is a valid .edu or academic domain.
 */
function isAcademicDomain(domain: string): boolean {
  return domain.endsWith('.edu') ||
    domain.endsWith('.ac.in') ||
    domain.endsWith('.ac.uk') ||
    domain.endsWith('.edu.au') ||
    domain.endsWith('.ac.jp') ||
    domain.endsWith('.edu.cn');
}

// Atomic rate limiter script for OTP requests: increments the counter and sets TTL on first hit.
// Returns 1 if within limit, 0 if exceeded.
const OTP_RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
if current > tonumber(ARGV[2]) then
  return 0
else
  return 1
end
`;

// Rate-limit key for OTP requests (3 per email per hour)
function otpRateLimitKey(email: string): string {
  return `otp:rate:${email}`;
}

// Rate-limit key for OTP requests per user (5 per hour)
function otpUserRateLimitKey(userId: string): string {
  return `otp:rate:user:${userId}`;
}

/**
 * Check + increment the per-user OTP request limit atomically.
 * Returns false if the user has exceeded the hourly cap.
 */
export async function checkUserOtpLimit(userId: string): Promise<boolean> {
  try {
    const res = await redis.eval(
      OTP_RATE_LIMIT_LUA,
      1,
      otpUserRateLimitKey(userId),
      3600,
      MAX_OTP_PER_USER_PER_HOUR,
    );
    return res === 1;
  } catch (err) {
    logger.warn('OTP user rate limit check failed (failing open)', { error: (err as Error).message });
    return true;
  }
}

/**
 * Request a verification OTP for a .edu email.
 * Creates or finds the college by domain, then sends OTP.
 */
export async function requestVerification(email: string): Promise<{
  success: boolean;
  message: string;
  college_name?: string;
}> {
  // Validate email
  if (!email || !email.includes('@')) {
    return { success: false, message: 'Invalid email address' };
  }

  const domain = extractDomain(email);
  if (!domain) {
    return { success: false, message: 'Could not extract domain from email' };
  }

  if (!isAcademicDomain(domain)) {
    return { success: false, message: 'Please use a .edu or academic email address' };
  }

  // Rate limit: 3 OTP requests per email per hour (atomic Lua token check)
  const rateKey = otpRateLimitKey(email);
  try {
    const allowed = await redis.eval(OTP_RATE_LIMIT_LUA, 1, rateKey, 3600, 3);
    if (allowed !== 1) {
      return { success: false, message: 'Too many verification attempts. Please try again later.' };
    }
  } catch (err) {
    logger.warn('OTP email rate limit check failed (failing open)', { error: (err as Error).message });
  }

  // Find or create the college by domain
  const { data: existingCollege } = await supabase
    .from('colleges')
    .select('id, name, status')
    .eq('domain', domain)
    .maybeSingle();

  let collegeId: string;
  let collegeName: string;

  if (existingCollege) {
    collegeId = existingCollege.id;
    collegeName = existingCollege.name;

    if (existingCollege.status === 'rejected') {
      return { success: false, message: 'This institution is not currently supported' };
    }
  } else {
    // Create a new pending college entry
    // Name derived from domain
    collegeName = domain
      .replace(/\.edu\..*$|\.ac\..*$|\.edu$/, '')
      .split('.')
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(' ');

    const { data: newCollege, error } = await supabase
      .from('colleges')
      .insert({ name: collegeName, domain, status: 'active' })
      .select()
      .single();

    if (error || !newCollege) {
      logger.error('Failed to create college', { error: error?.message, domain });
      return { success: false, message: 'Registration error. Please try again.' };
    }

    collegeId = newCollege.id;
    collegeName = newCollege.name;
  }

  // Generate and store OTP
  const code = generateOtp();
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  const { error: otpError } = await supabase
    .from('verification_codes')
    .insert({
      email,
      code,
      college_id: collegeId,
      expires_at: expiresAt.toISOString(),
      attempts: 0,
    });

  if (otpError) {
    logger.error('Failed to store OTP', { error: otpError.message });
    return { success: false, message: 'Failed to generate verification code' };
  }

  // Send OTP email
  const sent = await sendOtpEmail(email, code);
  if (!sent) {
    return { success: false, message: 'Failed to send verification email. Please try again.' };
  }

  return {
    success: true,
    message: `Verification code sent to ${email}`,
    college_name: collegeName,
  };
}

/**
 * Confirm a verification OTP code.
 * On success, marks the user as college-verified.
 */
export async function confirmVerification(
  email: string,
  code: string,
  userId: string,
  callerEmail?: string,
): Promise<{
  success: boolean;
  message: string;
  college?: College;
}> {
  // Defense in depth: the email being confirmed must match the authenticated
  // caller's Clerk email. The REST route already enforces this, but the service
  // is also reachable from other callers, and an OTP is single-factor on the
  // email itself — never let a code mint college membership for a different user.
  if (callerEmail && callerEmail.toLowerCase() !== email.toLowerCase()) {
    return { success: false, message: 'You can only confirm verification for your own email address' };
  }

  // Find the latest unverified OTP for this email
  const { data: otp, error: findError } = await supabase
    .from('verification_codes')
    .select('*')
    .eq('email', email)
    .is('verified_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (findError || !otp) {
    return { success: false, message: 'No verification code found. Please request a new one.' };
  }

  // Check expiry
  if (new Date(otp.expires_at) < new Date()) {
    return { success: false, message: 'Verification code has expired. Please request a new one.' };
  }

  // Spend an attempt before looking at the code. Reading `attempts`, comparing,
  // then writing `attempts + 1` let concurrent requests all read the same value
  // and all write the same increment, so the cap counted rounds of guessing
  // instead of guesses. The RPC does the arithmetic under a row lock, so every
  // caller gets a distinct attempt number no matter how they arrive.
  const { data: attemptNumber, error: attemptError } = await supabase
    .rpc('consume_otp_attempt', { p_code_id: otp.id });

  if (attemptError) {
    logger.error('Failed to record OTP attempt', { error: attemptError.message });
    return { success: false, message: 'Verification failed. Please try again.' };
  }

  // NULL means the row was verified between the read and the increment.
  if (attemptNumber === null) {
    return { success: false, message: 'This code has already been used. Please request a new one.' };
  }

  const attempts = Number(attemptNumber);
  if (attempts > MAX_OTP_ATTEMPTS) {
    return { success: false, message: 'Too many incorrect attempts. Please request a new code.' };
  }

  // Compare codes
  if (!codesMatch(otp.code, code)) {
    const remaining = MAX_OTP_ATTEMPTS - attempts;
    return {
      success: false,
      message: remaining > 0
        ? `Incorrect code. ${remaining} attempt(s) remaining.`
        : 'Too many incorrect attempts. Please request a new code.',
    };
  }

  // Success! Mark OTP as verified. The `verified_at IS NULL` guard makes this
  // single-use: a replayed request finds nothing to update.
  const now = new Date().toISOString();
  const { data: claimed } = await supabase
    .from('verification_codes')
    .update({ verified_at: now })
    .eq('id', otp.id)
    .is('verified_at', null)
    .select('id')
    .maybeSingle();

  if (!claimed) {
    return { success: false, message: 'This code has already been used. Please request a new one.' };
  }

  // Add user to college_members
  const { error: memberError } = await supabase
    .from('college_members')
    .upsert({
      college_id: otp.college_id,
      user_id: userId,
      verified_at: now,
    }, { onConflict: 'college_id,user_id' });

  if (memberError) {
    logger.error('Failed to add college member', { error: memberError.message });
  }

  // Update user's college_verified_at
  const { error: userError } = await supabase
    .from('users')
    .update({ college_verified_at: now })
    .eq('id', userId);

  if (userError) {
    logger.error('Failed to update user college_verified_at', { error: userError.message });
  }

  // Increment college student count using raw SQL via the Postgres channel
  // Fallback: student_count is computed from college_members COUNT at query time

  // Fetch college info
  const { data: college } = await supabase
    .from('colleges')
    .select('*')
    .eq('id', otp.college_id)
    .single();

  return {
    success: true,
    message: 'College verified successfully!',
    college: college ?? undefined,
  };
}

/**
 * Register an institution via DNS TXT record verification.
 * Admin sets a DNS TXT record on their domain, we verify it exists.
 */
export async function registerInstitution(
  domain: string,
  institutionName: string,
  adminEmail: string,
): Promise<{
  success: boolean;
  message: string;
  college?: College;
}> {
  const cleanDomain = domain.toLowerCase().trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const verificationToken = `kodepad-verify=${cleanDomain.replace(/\./g, '-')}`;

  try {
    // Use DNS resolution via Node's dns module
    const dns = await import('node:dns');
    const records = await new Promise<string[]>((resolve, reject) => {
      dns.resolveTxt(cleanDomain, (err, addresses) => {
        if (err) reject(err);
        else resolve(addresses.flat());
      });
    });

    const hasToken = records.some((r) => r.includes(verificationToken));
    if (!hasToken) {
      return {
        success: false,
        message: `DNS TXT record not found. Please add the following TXT record to your domain:\n\nName: @\nValue: ${verificationToken}\n\nThen try again.`,
      };
    }
  } catch {
    return {
      success: false,
      message: `Could not verify DNS records for ${cleanDomain}. Ensure the domain exists and has DNS configured.`,
    };
  }

  // Check if domain already registered
  const { data: existing } = await supabase
    .from('colleges')
    .select('id, status')
    .eq('domain', cleanDomain)
    .maybeSingle();

  if (existing) {
    if (existing.status === 'active') {
      return { success: false, message: 'This institution is already registered.' };
    }
    if (existing.status === 'pending') {
      return { success: false, message: 'Registration for this domain is already pending review.' };
    }
    // Rejected — re-register
  }

  // Create college with 'pending' status (admin must approve)
  const { data: college, error } = await supabase
    .from('colleges')
    .upsert({
      name: institutionName,
      domain: cleanDomain,
      status: 'pending',
    }, { onConflict: 'domain' })
    .select()
    .single();

  if (error || !college) {
    return { success: false, message: 'Failed to register institution. Please try again.' };
  }

  return {
    success: true,
    message: `Institution registered successfully! Your registration is pending admin approval. You will be notified at ${adminEmail} once approved.`,
    college,
  };
}

/**
 * Get all colleges with pending status (admin only).
 */
export async function getPendingColleges(): Promise<College[]> {
  const { data } = await supabase
    .from('colleges')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  return data ?? [];
}

/**
 * Approve a college registration (admin only).
 */
export async function approveCollege(
  collegeId: string,
): Promise<{ success: boolean; message: string; college?: College }> {
  const { data: college, error: fetchError } = await supabase
    .from('colleges')
    .select('*')
    .eq('id', collegeId)
    .single();

  if (fetchError || !college) {
    return { success: false, message: 'College not found.' };
  }

  if (college.status === 'active') {
    return { success: false, message: 'College is already active.' };
  }

  const { data, error } = await supabase
    .from('colleges')
    .update({ status: 'active' })
    .eq('id', collegeId)
    .select()
    .single();

  if (error || !data) {
    return { success: false, message: 'Failed to approve college.' };
  }

  return { success: true, message: 'College approved successfully.', college: data };
}

/**
 * Reject a college registration (admin only).
 */
export async function rejectCollege(
  collegeId: string,
  reason?: string,
): Promise<{ success: boolean; message: string }> {
  const { data: college } = await supabase
    .from('colleges')
    .select('id, status')
    .eq('id', collegeId)
    .single();

  if (!college) {
    return { success: false, message: 'College not found.' };
  }

  if (college.status === 'rejected') {
    return { success: false, message: 'College is already rejected.' };
  }

  // Store rejection reason in metadata if provided
  const { error } = await supabase
    .from('colleges')
    .update({ status: 'rejected' })
    .eq('id', collegeId);

  if (error) {
    return { success: false, message: 'Failed to reject college.' };
  }

  return { success: true, message: reason ? `College rejected: ${reason}` : 'College rejected.' };
}

/**
 * Get verification status for the current user.
 */
export async function getVerificationStatus(userId: string): Promise<{
  isVerified: boolean;
  college?: College;
  verifiedAt?: string;
}> {
  // Check user's college_verified_at
  const { data: user } = await supabase
    .from('users')
    .select('college_verified_at')
    .eq('id', userId)
    .single();

  if (!user?.college_verified_at) {
    return { isVerified: false };
  }

  // Get college membership
  const { data: membership } = await supabase
    .from('college_members')
    .select('college_id, verified_at, colleges!inner(*)')
    .eq('user_id', userId)
    .maybeSingle();

  if (!membership) {
    return { isVerified: false };
  }

  const collegeData = membership.colleges as unknown as College;
  return {
    isVerified: true,
    college: collegeData,
    verifiedAt: membership.verified_at,
  };
}
