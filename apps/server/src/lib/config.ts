import dotenv from 'dotenv';
import type { ServerConfig } from '@kodepad/shared';

dotenv.config();

function required(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function optionalInt(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  return isNaN(parsed) ? fallback : parsed;
}

export const config: ServerConfig = {
  port: optionalInt('PORT', 3001),
  node_env: optional('NODE_ENV', 'development'),
  client_origin: optional('CLIENT_ORIGIN', 'http://localhost:5173'),

  clerk: {
    secret_key: required('CLERK_SECRET_KEY'),
    publishable_key: required('CLERK_PUBLISHABLE_KEY'),
    webhook_secret: required('CLERK_WEBHOOK_SECRET'),
  },

  supabase: {
    url: required('SUPABASE_URL'),
    anon_key: required('SUPABASE_ANON_KEY'),
    service_role_key: required('SUPABASE_SERVICE_ROLE_KEY'),
  },

  redis: {
    url: optional('REDIS_URL', 'redis://localhost:6379'),
  },

  judge0: {
    url: optional('JUDGE0_URL', 'http://localhost:2358'),
    auth_token: optional('JUDGE0_AUTH_TOKEN', ''), // optional — validated at runtime when /execute endpoints are used
    rate_limit_per_min: optionalInt('JUDGE0_RATE_LIMIT', 10),
    timeout: optionalInt('JUDGE0_TIMEOUT', 30000),
  },

  groq: {
    api_key: required('GROQ_API_KEY'),
    model: optional('GROQ_MODEL', 'llama3-70b-8192'),
    rate_limit_per_min: optionalInt('GROQ_RATE_LIMIT', 20),
  },

  resend: {
    api_key: required('RESEND_API_KEY'),
  },

  github: {
    token: optional('GITHUB_TOKEN', ''),
    client_id: optional('GITHUB_CLIENT_ID', ''),
    client_secret: optional('GITHUB_CLIENT_SECRET', ''),
  },

  gemini: {
    api_key: optional('GEMINI_API_KEY', ''),
    free_model: optional('GEMINI_FREE_MODEL', 'gemini-2.0-flash'),
    pro_model: optional('GEMINI_PRO_MODEL', 'gemini-2.0-pro'),
    rate_limit_per_min: optionalInt('GEMINI_RATE_LIMIT', 30),
  },

  admin: {
    clerk_ids: optional('ADMIN_CLERK_IDS', '').split(',').map((s) => s.trim()).filter(Boolean),
  },

  spaces: {
    region: optional('SPACES_REGION', 'nyc3'),
    bucket: optional('SPACES_BUCKET', 'kodepad-recordings'),
    access_key: optional('SPACES_ACCESS_KEY', ''),
    secret_key: optional('SPACES_SECRET_KEY', ''),
    cdn_url: optional('SPACES_CDN_URL', ''),
  },
};
