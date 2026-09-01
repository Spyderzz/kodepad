/**
 * Global setup — runs once before the test suite starts.
 *
 * Sets env vars that config.ts requires at import time, before any test file
 * or module under test is loaded by vitest.
 */
export default function setup() {
  process.env.SUPABASE_URL ??= 'https://test.supabase.co';
  process.env.SUPABASE_ANON_KEY ??= 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test-service-key';
  process.env.CLERK_SECRET_KEY ??= 'test-clerk-key';
  process.env.CLERK_PUBLISHABLE_KEY ??= 'test-clerk-pub-key';
  process.env.CLERK_WEBHOOK_SECRET ??= 'test-clerk-webhook';
  process.env.GROQ_API_KEY ??= 'test-groq-key';
  process.env.RESEND_API_KEY ??= 'test-resend-key';
  process.env.GEMINI_API_KEY ??= 'test-gemini-key';
  process.env.GITHUB_TOKEN ??= 'test-github-token';
}
