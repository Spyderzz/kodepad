/**
 * Global test setup — runs before every test file.
 *
 * Sets the env vars that config.ts requires at import time. The vitest.config
 * `env` block should handle this, but some test files that import modules
 * pulling in config at the top level need the vars set here as a safety net.
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL ?? 'https://test.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'test-service-key';
process.env.CLERK_SECRET_KEY = process.env.CLERK_SECRET_KEY ?? 'test-clerk-key';
process.env.CLERK_PUBLISHABLE_KEY = process.env.CLERK_PUBLISHABLE_KEY ?? 'test-clerk-pub-key';
process.env.CLERK_WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET ?? 'test-clerk-webhook';
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY ?? 'test-groq-key';
process.env.RESEND_API_KEY = process.env.RESEND_API_KEY ?? 'test-resend-key';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY ?? 'test-gemini-key';
process.env.GITHUB_TOKEN = process.env.GITHUB_TOKEN ?? 'test-github-token';
