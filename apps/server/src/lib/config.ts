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

  // Behind nginx on the Droplet this is 1. Left at 0 in development where the
  // server is reached directly. Set it too high and clients can spoof their own
  // IP via X-Forwarded-For, defeating IP-keyed rate limits.
  trust_proxy: optionalInt('TRUST_PROXY', 0),

  rate_limit: {
    // Broad per-identity ceiling on the whole API. Generous enough for a busy
    // room session; low enough that a single caller cannot flood the server.
    global_per_min: optionalInt('RATE_LIMIT_GLOBAL', 300),
    // Abuse-sensitive flows: OTP requests, OTP confirmation, admin actions.
    sensitive_per_min: optionalInt('RATE_LIMIT_SENSITIVE', 10),
    // Recording/asset proxy — one page view fans out into many range requests.
    proxy_per_min: optionalInt('RATE_LIMIT_PROXY', 120),
    // Clerk webhook deliveries, keyed by source IP. Svix retries on failure, so
    // this only needs to bound a flood, not shape normal traffic.
    webhook_per_min: optionalInt('RATE_LIMIT_WEBHOOK', 120),
  },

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

/**
 * Validate critical config at startup.
 * Throws on missing required values that would fail at runtime,
 * and warns on missing optional values for features that are enabled.
 * Returns a list of warnings (non-fatal) for the caller to log.
 */
export function validateConfig(): string[] {
  const warnings: string[] = [];

  // Required — enforced by `required()`, so these throw automatically.

  // Warn on missing optional-but-expected prod credentials.
  if (config.node_env === 'production') {
    if (!config.github.token) {
      warnings.push('GITHUB_TOKEN is not set — GitHub import will be rate-limited heavily.');
    }
    if (!config.resend.api_key) {
      warnings.push('RESEND_API_KEY is not set — college verification emails will fail.');
    }
    if (!config.gemini.api_key) {
      warnings.push('GEMINI_API_KEY is not set — AI features will be unavailable.');
    }
    if (!config.spaces.access_key || !config.spaces.secret_key) {
      warnings.push('SPACES_ACCESS_KEY/SPACES_SECRET_KEY are not set — session recording uploads will fail.');
    }
    if (!config.judge0.url || config.judge0.url === 'http://localhost:2358') {
      warnings.push('JUDGE0_URL looks like the default localhost — verify it points to the deployed Judge0 instance.');
    }
    if (!config.judge0.auth_token) {
      warnings.push('JUDGE0_AUTH_TOKEN is not set — Judge0 instances secured with auth will reject submissions.');
    }
  }

  return warnings;
}
