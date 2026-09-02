/**
 * AI Router & Resolution Service
 *
 * Resolves the appropriate AI provider, model, and credentials per request:
 * 1. If user has an active BYO key (OpenAI / Anthropic / Gemini), routes via their key.
 * 2. Otherwise routes via the pooled server provider chain:
 *    - Assist (explain/fix/test/implement): OpenRouter (free model) -> fallback Gemini Flash on 429
 *    - Ghost text: Groq (llama-3 70B) -> fallback OpenRouter on 429
 */
import type { AiFeature, AiProvider, ByoProvider, UserAiKeyDto } from '@kodepad/shared';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { redis } from './redis.js';
import { supabase } from './supabase.js';
import { decryptApiKey, encryptApiKey } from '../lib/crypto.js';
import { createProviderClient, type AiProviderClient, type ProviderGenerateParams, type ProviderStreamChunk } from './providers/index.js';

export interface ResolvedAiContext {
  provider: AiProvider;
  apiKey: string;
  model: string;
  isByo: boolean;
  client: AiProviderClient;
}

const BYO_CACHE_PREFIX = 'cache:byo_keys:';
const BYO_CACHE_TTL = 300; // 5 minutes

// Default models for BYO providers
const BYO_DEFAULT_MODELS: Record<ByoProvider, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-20241022',
  gemini: 'gemini-2.0-flash',
};

/**
 * Fetch all active BYO keys for a user from Redis or DB.
 */
export async function getActiveUserByoKeys(dbUserId: string): Promise<Array<{ provider: ByoProvider; decryptedKey: string; key_hint: string }>> {
  try {
    const cacheKey = `${BYO_CACHE_PREFIX}${dbUserId}`;
    const cached = await redis.get(cacheKey);

    if (cached) {
      const parsed: Array<{ provider: ByoProvider; encrypted_key: string; key_hint: string }> = JSON.parse(cached);
      return parsed.map((item) => ({
        provider: item.provider,
        decryptedKey: decryptApiKey(item.encrypted_key),
        key_hint: item.key_hint,
      }));
    }

    const { data: rows, error } = await supabase
      .from('user_ai_keys')
      .select('provider, encrypted_key, key_hint')
      .eq('user_id', dbUserId)
      .eq('is_active', true);

    if (error || !rows) {
      return [];
    }

    await redis.set(cacheKey, JSON.stringify(rows), 'EX', BYO_CACHE_TTL);

    return rows.map((row) => ({
      provider: row.provider as ByoProvider,
      decryptedKey: decryptApiKey(row.encrypted_key),
      key_hint: row.key_hint,
    }));
  } catch (err) {
    logger.warn('Failed to fetch user BYO keys', { error: (err as Error).message, dbUserId });
    return [];
  }
}

/**
 * Invalidate cached BYO keys for a user.
 */
export async function invalidateUserByoCache(dbUserId: string): Promise<void> {
  try {
    await redis.del(`${BYO_CACHE_PREFIX}${dbUserId}`);
  } catch (err) {
    logger.warn('Failed to invalidate BYO cache', { error: (err as Error).message });
  }
}

/**
 * Check whether a user has any active BYO key (used for rate-limit bypass check).
 */
export async function hasActiveByoKey(dbUserId: string): Promise<boolean> {
  const keys = await getActiveUserByoKeys(dbUserId);
  return keys.length > 0;
}

/**
 * Resolve the primary AI execution context for a request.
 */
export async function resolveAiContext(
  dbUserId: string | undefined,
  feature: AiFeature,
): Promise<ResolvedAiContext> {
  // 1. Check for user BYO key if user is authenticated
  if (dbUserId) {
    const byoKeys = await getActiveUserByoKeys(dbUserId);
    if (byoKeys.length > 0) {
      // Pick first available BYO key (or priority order: anthropic > openai > gemini)
      const priority: ByoProvider[] = ['anthropic', 'openai', 'gemini'];
      const chosen = byoKeys.sort((a, b) => priority.indexOf(a.provider) - priority.indexOf(b.provider))[0];

      if (chosen) {
        const model = BYO_DEFAULT_MODELS[chosen.provider];
        return {
          provider: chosen.provider,
          apiKey: chosen.decryptedKey,
          model,
          isByo: true,
          client: createProviderClient(chosen.provider, chosen.decryptedKey),
        };
      }
    }
  }

  // 2. Server Pooled Provider Resolution
  if (feature === 'ghost_text') {
    // Primary: Groq; Fallback: OpenRouter
    if (config.groq.api_key) {
      return {
        provider: 'groq',
        apiKey: config.groq.api_key,
        model: config.groq.model,
        isByo: false,
        client: createProviderClient('groq', config.groq.api_key),
      };
    }
    if (config.openrouter.api_key) {
      return {
        provider: 'openrouter',
        apiKey: config.openrouter.api_key,
        model: config.openrouter.complete_model,
        isByo: false,
        client: createProviderClient('openrouter', config.openrouter.api_key),
      };
    }
  } else {
    // Assist features (explain, fix, test, implement):
    // Primary: OpenRouter (free models to protect Gemini limits); Fallback: Gemini Flash
    if (config.openrouter.api_key) {
      return {
        provider: 'openrouter',
        apiKey: config.openrouter.api_key,
        model: config.openrouter.assist_model,
        isByo: false,
        client: createProviderClient('openrouter', config.openrouter.api_key),
      };
    }
    if (config.gemini.api_key) {
      return {
        provider: 'gemini',
        apiKey: config.gemini.api_key,
        model: feature === 'implement' ? config.gemini.pro_model : config.gemini.free_model,
        isByo: false,
        client: createProviderClient('gemini', config.gemini.api_key),
      };
    }
  }

  // Fallback to whichever key is configured
  if (config.gemini.api_key) {
    return {
      provider: 'gemini',
      apiKey: config.gemini.api_key,
      model: config.gemini.free_model,
      isByo: false,
      client: createProviderClient('gemini', config.gemini.api_key),
    };
  }

  throw new Error('No AI provider configured on server. Please configure OPENROUTER_API_KEY, GEMINI_API_KEY, or GROQ_API_KEY.');
}

/**
 * Resolve a fallback AI context if primary fails on 429/quota error.
 */
export function resolveFallbackContext(primary: ResolvedAiContext, feature: AiFeature): ResolvedAiContext | null {
  // If primary was BYO, we don't fallback to pooled keys automatically
  if (primary.isByo) {
    return null;
  }

  if (feature === 'ghost_text') {
    if (primary.provider === 'groq' && config.openrouter.api_key) {
      return {
        provider: 'openrouter',
        apiKey: config.openrouter.api_key,
        model: config.openrouter.complete_model,
        isByo: false,
        client: createProviderClient('openrouter', config.openrouter.api_key),
      };
    }
  } else {
    if (primary.provider === 'openrouter' && config.gemini.api_key) {
      return {
        provider: 'gemini',
        apiKey: config.gemini.api_key,
        model: config.gemini.free_model,
        isByo: false,
        client: createProviderClient('gemini', config.gemini.api_key),
      };
    }
  }

  return null;
}

/**
 * Execute a provider stream with automatic fallback on 429 / connection failure
 * before any tokens have been written to the client.
 */
export async function* executeStreamWithFallback(
  primaryCtx: ResolvedAiContext,
  params: ProviderGenerateParams,
  feature: AiFeature,
): AsyncIterable<ProviderStreamChunk> {
  let yieldedAny = false;
  try {
    const stream = primaryCtx.client.generateStream(params);

    for await (const chunk of stream) {
      yieldedAny = true;
      yield chunk;
    }
  } catch (err: unknown) {
    const error = err as Error & { status?: number };
    const isRateLimitOr5xx = error.status === 429 || (error.status && error.status >= 500) || error.message.includes('429') || error.message.includes('quota');

    const fallbackCtx = resolveFallbackContext(primaryCtx, feature);
    if (!yieldedAny && fallbackCtx && isRateLimitOr5xx) {
      logger.warn('AI primary provider failed, falling back to secondary', {
        primary: primaryCtx.provider,
        fallback: fallbackCtx.provider,
        error: error.message,
      });

      const fallbackParams: ProviderGenerateParams = {
        ...params,
        model: fallbackCtx.model,
      };

      const fallbackStream = fallbackCtx.client.generateStream(fallbackParams);
      for await (const chunk of fallbackStream) {
        yield chunk;
      }
      return;
    }

    throw err;
  }
}

// ─── BYO Key Management Functions ───────────────────────────────────

/**
 * List all BYO keys for a user (returns safe DTOs with hints only).
 */
export async function listUserKeys(dbUserId: string): Promise<UserAiKeyDto[]> {
  const { data, error } = await supabase
    .from('user_ai_keys')
    .select('id, provider, key_hint, is_active, created_at, updated_at')
    .eq('user_id', dbUserId)
    .order('created_at', { ascending: true });

  if (error) {
    logger.error('Failed to list user AI keys', { error: error.message, dbUserId });
    return [];
  }

  return (data ?? []).map((row: any) => ({
    id: row.id,
    provider: row.provider,
    key_hint: row.key_hint,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

/**
 * Save / update a user's BYO API key with validation.
 */
export async function saveUserKey(
  dbUserId: string,
  provider: ByoProvider,
  rawApiKey: string,
): Promise<{ success: boolean; data?: UserAiKeyDto; message?: string }> {
  // 1. Validate key with provider
  const client = createProviderClient(provider, rawApiKey);
  if (client.validateKey) {
    const isValid = await client.validateKey(rawApiKey);
    if (!isValid) {
      return { success: false, message: `Invalid API key for ${provider}. Please verify your key.` };
    }
  }

  // 2. Encrypt key
  const { encrypted_key, key_hint } = encryptApiKey(rawApiKey);

  // 3. Upsert to DB
  const { data, error } = await supabase
    .from('user_ai_keys')
    .upsert({
      user_id: dbUserId,
      provider,
      encrypted_key,
      key_hint,
      is_active: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,provider' })
    .select('id, provider, key_hint, is_active, created_at, updated_at')
    .single();

  if (error || !data) {
    logger.error('Failed to save user AI key', { error: error?.message, dbUserId, provider });
    return { success: false, message: 'Failed to save key in database.' };
  }

  // 4. Invalidate Redis cache
  await invalidateUserByoCache(dbUserId);

  const sanitized: UserAiKeyDto = {
    id: data.id,
    provider: data.provider as ByoProvider,
    key_hint: data.key_hint,
    is_active: data.is_active,
    created_at: data.created_at,
    updated_at: data.updated_at,
  };

  return { success: true, data: sanitized };
}

/**
 * Delete a user's BYO API key.
 */
export async function deleteUserKey(dbUserId: string, provider: ByoProvider): Promise<{ success: boolean; message: string }> {
  const { error } = await supabase
    .from('user_ai_keys')
    .delete()
    .eq('user_id', dbUserId)
    .eq('provider', provider);

  if (error) {
    logger.error('Failed to delete user AI key', { error: error.message, dbUserId, provider });
    return { success: false, message: 'Failed to delete key.' };
  }

  await invalidateUserByoCache(dbUserId);
  return { success: true, message: 'Key removed successfully.' };
}
