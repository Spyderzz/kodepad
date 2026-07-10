import { describe, it, expect } from 'vitest';
import { config } from '../lib/config.js';

describe('Config', () => {
  it('loads environment variables with defaults', () => {
    expect(config.port).toBe(3001);
    expect(config.node_env).toBe('test');
    expect(config.client_origin).toBe('http://localhost:5173');
    expect(config.clerk.secret_key).toBe('sk_test_mock_secret_key_for_testing');
    expect(config.supabase.url).toBe('https://test.supabase.co');
    expect(config.redis.url).toBe('redis://localhost:6379');
    expect(config.judge0.url).toBe('http://localhost:2358');
    expect(config.judge0.rate_limit_per_min).toBe(10);
    expect(config.groq.model).toBe('llama3-70b-8192');
    expect(config.groq.rate_limit_per_min).toBe(20);
  });
});
