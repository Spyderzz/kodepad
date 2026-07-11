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
    env: {
      // Required env vars for testing
      REDIS_URL: 'redis://default@redis-14013.crce292.ap-south-1-2.ec2.cloud.redislabs.com:14013',
      CLERK_SECRET_KEY: 'sk_test_mock_secret_key_for_testing',
      CLERK_PUBLISHABLE_KEY: 'pk_test_mock_publishable_key_for_testing',
      CLERK_WEBHOOK_SECRET: 'whsec_mock_webhook_secret_for_testing',
      SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_ANON_KEY: 'mock-anon-key-for-testing',
      SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key-for-testing',
      JUDGE0_AUTH_TOKEN: 'mock-judge0-auth-token-for-testing',
      GROQ_API_KEY: 'gsk_mock_groq_key_for_testing',
      RESEND_API_KEY: 're_mock_resend_key_for_testing',
      GITHUB_TOKEN: 'ghp_mock_github_token_for_testing',
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
      NODE_ENV: 'test',
    },
  },
});
