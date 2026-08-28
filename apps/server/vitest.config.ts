import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Suites that build an Express app in beforeAll pull the whole route graph
    // through the transform pipeline. Cold collection of that graph can exceed
    // the 10s default when several workers do it at once, which surfaced as
    // spurious 'Hook timed out' failures rather than as real assertion failures.
    hookTimeout: 30_000,
    env: {
      // Required env vars for testing
      REDIS_URL: 'redis://localhost:6379',
      CLERK_SECRET_KEY: 'sk_test_mock_secret_key_for_testing',
      CLERK_PUBLISHABLE_KEY: 'pk_test_mock_publishable_key_for_testing',
      CLERK_WEBHOOK_SECRET: 'whsec_mock_webhook_secret_for_testing',
      SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_ANON_KEY: 'mock-anon-key-for-testing',
      SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key-for-testing',
      JUDGE0_AUTH_TOKEN: 'mock-judge0-auth-token-for-testing',
      GROQ_API_KEY: 'mock-groq-key-for-testing',
      RESEND_API_KEY: 'mock-resend-key-for-testing',
      GITHUB_TOKEN: 'mock-github-token-for-testing',
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
      NODE_ENV: 'test',
    },
  },
});
