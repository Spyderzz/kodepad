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

/**
 * Read a boolean flag. Only the explicit negatives turn a default-on flag off, so
 * a typo leaves the safer value in place rather than silently disabling a feature.
 */
function optionalBool(key: string, fallback: boolean): boolean {
  const raw = process.env[key]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'false' || raw === '0' || raw === 'no' || raw === 'off') return false;
  if (raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on') return true;
  return fallback;
}

const supabaseUrl = required('SUPABASE_URL');

export const config: ServerConfig = {
  port: optionalInt('PORT', 3001),
  node_env: optional('NODE_ENV', 'development'),
  client_origin: optional('CLIENT_ORIGIN', 'http://localhost:5173'),

  // Behind nginx on the Droplet this is 1. Left at 0 in development where the
  // server is reached directly. Set it too high and clients can spoof their own
  // IP via X-Forwarded-For, defeating IP-keyed rate limits.
  // BUG-039 fix: clamp to 0-2 to prevent misconfiguration.
  trust_proxy: Math.min(2, Math.max(0, optionalInt('TRUST_PROXY', 0))),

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
    url: supabaseUrl,
    anon_key: required('SUPABASE_ANON_KEY'),
    service_role_key: required('SUPABASE_SERVICE_ROLE_KEY'),
    // Unset means "same endpoint as writes", which is the behaviour every
    // deployment had before read routing existed.
    read_url: optional('SUPABASE_READ_URL', '') || supabaseUrl,
  },

  database: {
    // Transaction-mode pooler for the direct-SQL surface. Empty by default:
    // PostgREST carries the application's queries, so nothing needs a socket.
    pool_url: optional('DATABASE_POOL_URL', ''),
    // A pooler exists to keep server connections scarce. Ten per process against
    // a 6-connection-per-client PgBouncer pool is already generous.
    pool_max: optionalInt('DATABASE_POOL_MAX', 10),
    pool_idle_ms: optionalInt('DATABASE_POOL_IDLE_MS', 10_000),
    query_timeout_ms: optionalInt('DATABASE_QUERY_TIMEOUT_MS', 8_000),
    connect_timeout_ms: optionalInt('DATABASE_POOL_CONNECT_TIMEOUT_MS', 5_000),
  },

  redis: {
    url: optional('REDIS_URL', 'redis://localhost:6379'),
  },

  sentry: {
    dsn: optional('SENTRY_DSN', ''),
    traces_sample_rate: optionalInt('SENTRY_TRACES_SAMPLE_RATE', 20) / 100,
  },

  // The New Relic agent reads NEW_RELIC_LICENSE_KEY from the environment itself;
  // this entry exists only to drive the startup warning below.
  newrelic: {
    license_key: optional('NEW_RELIC_LICENSE_KEY', ''),
  },

  judge0: {
    url: optional('JUDGE0_URL', 'http://localhost:2358'),
    auth_token: optional('JUDGE0_AUTH_TOKEN', ''), // optional — validated at runtime when /execute endpoints are used
    rate_limit_per_min: optionalInt('JUDGE0_RATE_LIMIT', 10),
    timeout: optionalInt('JUDGE0_TIMEOUT', 30000),
  },

  groq: {
    // Optional: the Groq client is only used for ghost-text completions. When the
    // key is absent, requests fail gracefully at call time (the AI route already
    // catches and returns an empty completion) rather than blocking server start.
    api_key: optional('GROQ_API_KEY', ''),
    model: optional('GROQ_MODEL', 'llama3-70b-8192'),
    rate_limit_per_min: optionalInt('GROQ_RATE_LIMIT', 20),
  },

  resend: {
    // Optional: Resend is only used for college verification emails. Absent key
    // means OTP sends no-op (logged, returns false) — local dev shouldn't require
    // a Resend account just to boot the server.
    api_key: optional('RESEND_API_KEY', ''),
    from_email: optional('RESEND_FROM_EMAIL', 'kodepad@ar07xd.com'),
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

  openrouter: {
    api_key: optional('OPENROUTER_API_KEY', ''),
    assist_model: optional('OPENROUTER_ASSIST_MODEL', 'nvidia/llama-3.1-nemotron-70b-instruct:free'),
    complete_model: optional('OPENROUTER_COMPLETE_MODEL', 'meta-llama/llama-3.3-70b-instruct:free'),
    rate_limit_per_min: optionalInt('OPENROUTER_RATE_LIMIT', 30),
  },

  ai_keys_master_key: optional('AI_KEYS_MASTER_KEY', '0000000000000000000000000000000000000000000000000000000000000000'),

  admin: {
    clerk_ids: optional('ADMIN_CLERK_IDS', '').split(',').map((s) => s.trim()).filter(Boolean),
  },

  spaces: {
    region: optional('SPACES_REGION', 'nyc3'),
    bucket: optional('SPACES_BUCKET', 'kodepad-recordings'),
    access_key: optional('SPACES_ACCESS_KEY', ''),
    secret_key: optional('SPACES_SECRET_KEY', ''),
    // CDN edge in front of the Space. Public recording playback is served from
    // here; a trailing slash is stripped so the key can be appended directly.
    cdn_url: optional('SPACES_CDN_URL', '').trim().replace(/[/]+$/, ''),
  },

  mcp: {
    enabled: optionalBool('MCP_ENABLED', true),
    github_enabled: optionalBool('MCP_GITHUB_ENABLED', false),
    context7_enabled: optionalBool('MCP_CONTEXT7_ENABLED', false),
    context7_url: optional('MCP_CONTEXT7_URL', 'https://mcp.context7.com/mcp'),
    connect_timeout_ms: optionalInt('MCP_CONNECT_TIMEOUT_MS', 8_000),
    max_context_tokens: optionalInt('MCP_MAX_CONTEXT_TOKENS', 32_000),
    max_tool_rounds: optionalInt('MCP_MAX_TOOL_ROUNDS', 5),
    tool_call_timeout_ms: optionalInt('MCP_TOOL_CALL_TIMEOUT_MS', 10_000),
    tool_budget_ms: optionalInt('MCP_TOOL_BUDGET_MS', 25_000),
    max_tool_response_tokens: optionalInt('MCP_MAX_TOOL_RESPONSE_TOKENS', 4_000),
    health_check_interval_ms: optionalInt('MCP_HEALTH_CHECK_INTERVAL_MS', 60_000),
    user_tool_rate_limit: optionalInt('MCP_USER_TOOL_RATE_LIMIT', 50),
    allow_user_servers: optionalBool('MCP_ALLOW_USER_SERVERS', false),
    max_user_servers: optionalInt('MCP_MAX_USER_SERVERS', 3),
    allowed_hosts: optional('MCP_ALLOWED_HOSTS', '').split(',').filter(Boolean),
  },
};

/**
 * Does this URI look like it points at a pooler running in transaction mode?
 *
 * Supabase exposes transaction mode on 6543 and session mode on 5432 of the same
 * pooler host; PgBouncer's convention is 6432, and drivers that need to disable
 * prepared statements pass `pgbouncer=true`. None of these is authoritative — the
 * pool mode lives in the pooler's own config — so this only decides whether to
 * warn, never whether to connect.
 */
function looksLikeTransactionPooler(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.port === '6543' || parsed.port === '6432') return true;
    if (parsed.searchParams.get('pgbouncer') === 'true') return true;
    return parsed.searchParams.get('pool_mode') === 'transaction';
  } catch {
    return false;
  }
}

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
    // BUG-037 fix: RESEND_API_KEY is optional() so the warning is now active —
    // surface it when the key is genuinely missing in production.
    if (!config.resend.api_key) {
      warnings.push('RESEND_API_KEY is not set — college verification emails will fail to send.');
    }
    if (!config.groq.api_key) {
      warnings.push('GROQ_API_KEY is not set — AI ghost-text completions will be unavailable.');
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
    if (!config.spaces.cdn_url) {
      warnings.push('SPACES_CDN_URL is not set — public recording playback will be served from the Spaces origin, with no edge caching.');
    }
    if (!config.sentry.dsn) {
      warnings.push('SENTRY_DSN is not set — production error tracking and request tracing are disabled.');
    }
    if (!config.newrelic.license_key) {
      warnings.push('NEW_RELIC_LICENSE_KEY is not set — the New Relic APM agent will idle and infrastructure/APM monitoring will be disabled.');
    }
    // The all-zeros key is the development default. In production it provides zero
    // encryption for any BYO API keys stored, so it must never be used live.
    if (config.ai_keys_master_key === '0000000000000000000000000000000000000000000000000000000000000000') {
      warnings.push('AI_KEYS_MASTER_KEY is set to the insecure development default — BYO API keys are stored unencrypted. Set a random 64-char hex key in production.');
    }
    // A direct or session-mode URI here would defeat the point: one server
    // connection is held per pooled client and the pool stops being a pool.
    if (config.database.pool_url && !looksLikeTransactionPooler(config.database.pool_url)) {
      warnings.push('DATABASE_POOL_URL does not look like a transaction-mode pooler (expected port 6543/6432 or pgbouncer=true) — verify it is not the direct connection string.');
    }
  }

  if (config.database.pool_url && config.database.pool_max > 20) {
    warnings.push(`DATABASE_POOL_MAX is ${config.database.pool_max} — a transaction pooler multiplexes, so a high per-process ceiling only moves the queue.`);
  }

  // MCP: the two ways to enable a tool server that then does nothing.
  if (config.mcp.github_enabled && !config.github.token) {
    warnings.push('MCP_GITHUB_ENABLED is set without GITHUB_TOKEN — the GitHub tool server will connect unauthenticated and hit the 60 requests/hour anonymous limit almost immediately.');
  }
  if (!config.mcp.enabled && (config.mcp.github_enabled || config.mcp.context7_enabled)) {
    warnings.push('MCP_ENABLED is false while a tool server is enabled — the master switch wins and no tools will be offered.');
  }
  if (config.mcp.max_tool_rounds > 8) {
    warnings.push(`MCP_MAX_TOOL_ROUNDS is ${config.mcp.max_tool_rounds} — each round is a full model turn over the whole transcript so far.`);
  }
  if (config.mcp.tool_budget_ms < config.mcp.tool_call_timeout_ms) {
    warnings.push(`MCP_TOOL_BUDGET_MS (${config.mcp.tool_budget_ms}) is below MCP_TOOL_CALL_TIMEOUT_MS (${config.mcp.tool_call_timeout_ms}) — one slow tool would exhaust the whole request's budget.`);
  }

  return warnings;
}
