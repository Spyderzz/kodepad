/**
 * Shared test config fixture.
 *
 * Every suite that mocks `../lib/config.js` used to inline its own partial
 * object, so adding a field to ServerConfig broke unrelated suites one by one.
 * Typing this as ServerConfig means a missing field is a compile error here,
 * once, instead of a runtime failure spread across suites.
 *
 * Usage:
 *   vi.mock('../lib/config.js', async () => ({
 *     config: (await import('./fixtures/config.js')).testConfig,
 *   }));
 *
 * Override per suite by spreading:
 *   config: { ...testConfig, github: { ...testConfig.github, token: '' } }
 */
import type { ServerConfig } from '@kodepad/shared';

export const testConfig: ServerConfig = {
  port: 3001,
  node_env: 'test',
  client_origin: 'http://localhost:5173',
  trust_proxy: 0,

  rate_limit: {
    global_per_min: 300,
    sensitive_per_min: 10,
    proxy_per_min: 120,
    webhook_per_min: 120,
  },

  clerk: { secret_key: 'test', publishable_key: 'test', webhook_secret: 'test' },
  supabase: {
    url: 'https://test.supabase.co',
    anon_key: 'test',
    service_role_key: 'test',
    read_url: 'https://test.supabase.co',
  },
  database: {
    pool_url: '',
    pool_max: 10,
    pool_idle_ms: 10_000,
    query_timeout_ms: 8_000,
    connect_timeout_ms: 5_000,
  },
  redis: { url: 'redis://localhost:6379' },
  sentry: { dsn: '', traces_sample_rate: 0.2 },
  newrelic: { license_key: '' },
  judge0: { url: 'http://localhost:2358', auth_token: 'test', rate_limit_per_min: 10, timeout: 30000 },
  groq: { api_key: 'test', model: 'test', rate_limit_per_min: 20 },
  resend: { api_key: 're_test' },
  github: { token: 'ghp_test', client_id: '', client_secret: '' },
  gemini: { api_key: 'test', free_model: 'gemini-2.0-flash', pro_model: 'gemini-2.0-pro', rate_limit_per_min: 30 },
  openrouter: { api_key: 'test', assist_model: 'nvidia/llama-3.1-nemotron-70b-instruct:free', complete_model: 'meta-llama/llama-3.3-70b-instruct:free', rate_limit_per_min: 30 },
  ai_keys_master_key: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  admin: { clerk_ids: [] },
  spaces: { region: 'nyc3', bucket: 'test', access_key: '', secret_key: '', cdn_url: '' },
  mcp: {
    enabled: true,
    github_enabled: false,
    context7_enabled: false,
    context7_url: 'https://mcp.context7.com/mcp',
    connect_timeout_ms: 8000,
    max_context_tokens: 32000,
    max_tool_rounds: 5,
    tool_call_timeout_ms: 10000,
    tool_budget_ms: 25000,
    max_tool_response_tokens: 4000,
    health_check_interval_ms: 60000,
    user_tool_rate_limit: 50,
    allow_user_servers: false,
    max_user_servers: 3,
    allowed_hosts: [],
  },
};
