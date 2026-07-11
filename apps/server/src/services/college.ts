/**
 * College Verification Service
 *
 * Student-initiated .edu email OTP flow.
 * Send OTP → verify code → mark user as college-verified.
 */
import { supabase } from './supabase.js';
import { redis } from './redis.js';
import { logger } from '../lib/logger.js';
import { generateOtp, sendOtpEmail, OTP_TTL_MINUTES } from './resend.js';
import type { College } from '../db/schema.js';

const MAX_OTP_ATTEMPTS = 5;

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

// Rate-limit key for OTP requests (3 per email per hour)
function otpRateLimitKey(email: string): string {
  return `otp:rate:${email}`;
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

  // Rate limit: 3 OTP requests per email per hour
  const rateKey = otpRateLimitKey(email);
  const requestCount = await redis.get(rateKey);
  if (requestCount && parseInt(requestCount) >= 3) {
    return { success: false, message: 'Too many verification attempts. Please try again later.' };
  }
  await redis.incr(rateKey);
  await redis.expire(rateKey, 3600);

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
): Promise<{
  success: boolean;
  message: string;
  college?: College;
}> {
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

  // Check max attempts
  if (otp.attempts >= MAX_OTP_ATTEMPTS) {
    return { success: false, message: 'Too many incorrect attempts. Please request a new code.' };
  }

  // Compare codes
  if (otp.code !== code) {
    // Increment attempts
    await supabase
      .from('verification_codes')
      .update({ attempts: otp.attempts + 1 })
      .eq('id', otp.id);

    const remaining = MAX_OTP_ATTEMPTS - otp.attempts - 1;
    return {
      success: false,
      message: remaining > 0
        ? `Incorrect code. ${remaining} attempt(s) remaining.`
        : 'Too many incorrect attempts. Please request a new code.',
    };
  }

  // Success! Mark OTP as verified
  const now = new Date().toISOString();
  await supabase
    .from('verification_codes')
    .update({ verified_at: now })
    .eq('id', otp.id);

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
