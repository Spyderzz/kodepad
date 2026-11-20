import { describe, it, expect } from 'vitest';
import { config } from '../lib/config.js';

describe('Config', () => {
  it('loads environment variables with defaults', () => {
    expect(config.port).toBe(3001);
    expect(config.node_env).toBe('test');
    expect(config.client_origin).toContain('http://localhost:5173');
    expect(config.clerk.secret_key).toBe('sk_test_mock_secret_key_for_testing');
    expect(config.supabase.url).toBe('https://test.supabase.co');
    expect(config.redis.url).toBe('redis://localhost:6379');
    expect(config.judge0.url).toBe('http://localhost:2358');
    expect(config.judge0.rate_limit_per_min).toBe(10);
    expect(config.groq.model).toBe('llama3-70b-8192');
    expect(config.groq.rate_limit_per_min).toBe(20);
  });

  describe('read routing', () => {
    it('sends reads to the primary when no read endpoint is set', () => {
      // The default has to be indistinguishable from the deployments that existed
      // before read routing, or turning the feature off would change behaviour.
      expect(config.supabase.read_url).toBe(config.supabase.url);
    });
  });

  describe('direct SQL', () => {
    it('is off until a pooler URL is given', () => {
      // Nothing in a request path opens a Postgres socket, so an unconfigured
      // deployment must not create a pool it will never use.
      expect(config.database.pool_url).toBe('');
    });

    it('keeps the per-process connection ceiling small', () => {
      // The pooler does the multiplexing; a large ceiling here only moves the queue.
      expect(config.database.pool_max).toBe(10);
      expect(config.database.pool_idle_ms).toBe(10_000);
      expect(config.database.connect_timeout_ms).toBe(5_000);
    });

    it('bounds a query on the driver side', () => {
      // `statement_timeout` is a startup parameter a transaction pooler rejects, so
      // the timeout that has to hold everywhere is this one.
      expect(config.database.query_timeout_ms).toBe(8_000);
    });
  });

  describe('CDN base', () => {
    it('is empty when no edge is configured', () => {
      expect(config.spaces.cdn_url).toBe('');
    });
  });
});
