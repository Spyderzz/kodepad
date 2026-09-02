import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRedis = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
}));

const mockSupabase = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('../services/redis.js', () => ({
  redis: mockRedis,
}));

vi.mock('../services/supabase.js', () => ({
  supabase: mockSupabase,
}));

vi.mock('../lib/config.js', () => ({
  config: {
    groq: { api_key: 'groq-key', model: 'llama3-70b-8192' },
    gemini: { api_key: 'gemini-key', free_model: 'gemini-2.0-flash', pro_model: 'gemini-2.0-pro' },
    openrouter: {
      api_key: 'openrouter-key',
      assist_model: 'nvidia/llama-3.1-nemotron-70b-instruct:free',
      complete_model: 'meta-llama/llama-3.3-70b-instruct:free',
    },
    ai_keys_master_key: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    mcp: { enabled: false },
  },
}));

import { resolveAiContext, resolveFallbackContext } from '../services/aiRouter.js';
import { encryptApiKey } from '../lib/crypto.js';

describe('aiRouter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('pooled resolution', () => {
    it('resolves OpenRouter as primary for assist features when configured', async () => {
      mockRedis.get.mockResolvedValueOnce(null);
      mockSupabase.from.mockReturnValueOnce({
        select: vi.fn().mockReturnValueOnce({
          eq: vi.fn().mockReturnValueOnce({
            eq: vi.fn().mockResolvedValueOnce({ data: [], error: null }),
          }),
        }),
      });

      const ctx = await resolveAiContext('user-1', 'explain');
      expect(ctx.provider).toBe('openrouter');
      expect(ctx.model).toBe('nvidia/llama-3.1-nemotron-70b-instruct:free');
      expect(ctx.isByo).toBe(false);
    });

    it('resolves Groq as primary for ghost text', async () => {
      const ctx = await resolveAiContext(undefined, 'ghost_text');
      expect(ctx.provider).toBe('groq');
      expect(ctx.model).toBe('llama3-70b-8192');
      expect(ctx.isByo).toBe(false);
    });
  });

  describe('BYO resolution', () => {
    it('prioritizes user BYO key over server pooled providers', async () => {
      const encrypted = encryptApiKey('sk-ant-api03-user-anthropic-key');
      mockRedis.get.mockResolvedValueOnce(null);
      mockSupabase.from.mockReturnValueOnce({
        select: vi.fn().mockReturnValueOnce({
          eq: vi.fn().mockReturnValueOnce({
            eq: vi.fn().mockResolvedValueOnce({
              data: [
                {
                  provider: 'anthropic',
                  encrypted_key: encrypted.encrypted_key,
                  key_hint: encrypted.key_hint,
                },
              ],
              error: null,
            }),
          }),
        }),
      });

      const ctx = await resolveAiContext('user-1', 'explain');
      expect(ctx.isByo).toBe(true);
      expect(ctx.provider).toBe('anthropic');
      expect(ctx.apiKey).toBe('sk-ant-api03-user-anthropic-key');
      expect(ctx.model).toBe('claude-3-5-haiku-20241022');
    });

    it('uses cached BYO keys from Redis without hitting DB', async () => {
      const encrypted = encryptApiKey('sk-proj-user-openai-key');
      mockRedis.get.mockResolvedValueOnce(
        JSON.stringify([
          {
            provider: 'openai',
            encrypted_key: encrypted.encrypted_key,
            key_hint: encrypted.key_hint,
          },
        ])
      );

      const ctx = await resolveAiContext('user-cached', 'fix');
      expect(ctx.isByo).toBe(true);
      expect(ctx.provider).toBe('openai');
      expect(ctx.apiKey).toBe('sk-proj-user-openai-key');
      expect(mockSupabase.from).not.toHaveBeenCalled();
    });
  });

  describe('fallback resolution', () => {
    it('provides Gemini Flash as fallback when OpenRouter primary fails on assist', () => {
      const primary = {
        provider: 'openrouter' as const,
        apiKey: 'test-key',
        model: 'nvidia/llama-3.1-nemotron-70b-instruct:free',
        isByo: false,
        client: {} as any,
      };

      const fallback = resolveFallbackContext(primary, 'explain');
      expect(fallback).not.toBeNull();
      expect(fallback?.provider).toBe('gemini');
      expect(fallback?.model).toBe('gemini-2.0-flash');
    });

    it('does not fallback to pooled keys when primary was a BYO key', () => {
      const byoCtx = {
        provider: 'anthropic' as const,
        apiKey: 'user-key',
        model: 'claude-3-5-haiku-20241022',
        isByo: true,
        client: {} as any,
      };

      const fallback = resolveFallbackContext(byoCtx, 'explain');
      expect(fallback).toBeNull();
    });
  });
});
