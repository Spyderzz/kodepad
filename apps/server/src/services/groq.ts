/**
 * Groq Service — AI Ghost Text Completions
 *
 * Provides low-latency code completions via Groq's LLama-3 70B model.
 * Features:
 * - Request queuing (one at a time per user)
 * - Response caching (LRU, 1000 entries)
 * - SSE streaming support
 * - Rate limiting via middleware (configured in ai route)
 */
import Groq from 'groq-sdk';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { estimateTokens } from './aiUsage.js';

// ─── Groq Client ───────────────────────────────────────────────

const groqClient = new Groq({
  apiKey: config.groq.api_key,
});

// ─── Simple LRU Cache ─────────────────────────────────────────-

class LRUCache<T> {
  private maxSize: number;
  private cache: Map<string, { value: T; timestamp: number }>;

  constructor(maxSize: number = 1000) {
    this.maxSize = maxSize;
    this.cache = new Map();
  }

  get(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    // Move to end (most recently used)
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      // Delete least recently used (first item)
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) this.cache.delete(firstKey);
    }
    this.cache.set(key, { value, timestamp: Date.now() });
  }

  get size(): number {
    return this.cache.size;
  }
}

// ─── Types ─────────────────────────────────────────────────────

export interface GhostTextRequest {
  contextBefore: string;
  contextAfter?: string;
  language: string;
}

export interface GhostTextResponse {
  completion: string;
  cached: boolean;
  /**
   * Tokens billed for this completion — Groq's own `usage.total_tokens` where the
   * response carries it, a chars/4 estimate otherwise, and 0 for a cache hit,
   * which costs nothing upstream. Ghost text was absent from `ai_usage_logs`
   * entirely, so it contributed nothing to the per-room cost or academic
   * integrity picture despite being the highest-frequency AI feature.
   */
  tokens: number;
}

// ─── Cache (keyed by hash of last 200 chars + language) ────────

const completionCache = new LRUCache<string>(1000);

function hashContext(text: string, language: string): string {
  const lastChars = text.slice(-200);
  return `${language}:${lastChars}`;
}

// ─── Active Request Tracking (one at a time per user) ──────────

const activeRequests = new Map<string, AbortController>();

// ─── Completion Function ───────────────────────────────────────

/**
 * Generate a code completion from Groq.
 * Uses the last portion of context before cursor as prompt.
 */
export async function getCompletion(
  request: GhostTextRequest,
  userId?: string,
): Promise<GhostTextResponse> {
  const { contextBefore, language } = request;

  // Check cache first
  const cacheKey = hashContext(contextBefore, language);
  const cached = completionCache.get(cacheKey);
  if (cached) {
    logger.debug('Ghost text cache hit', { language, cacheSize: completionCache.size });
    return { completion: cached, cached: true, tokens: 0 };
  }

  // Cancel any existing request for this user
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) {
      existing.abort();
    }
    activeRequests.set(userId, new AbortController());
  }

  try {
    // Build prompt for code completion
    // We want the model to generate the next logical code based on context
    const systemPrompt = `You are a code completion engine. Given the code context before the cursor, generate the most likely completion.
Rules:
- Complete the current line or block naturally
- Return ONLY the completion text, no explanation
- Match the indentation and style of the existing code
- Keep completions concise (1-15 lines typical)
- For single-line completions, end with the natural line continuation
- For multi-line completions, include the block structure`;

    const userPrompt = `Complete the following code. Return ONLY the completion text, nothing else.

Language: ${language}

Code context:
\`\`\`${language}
${contextBefore}
\`\`\`

Completion:`;

    const completion = await groqClient.chat.completions.create({
      model: config.groq.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      max_tokens: 256,
      stop: ['```', '\n\n\n'],
    });

    const text = completion.choices[0]?.message?.content ?? '';
    const cleaned = text.trim();

    // Cache the result
    if (cleaned) {
      completionCache.set(cacheKey, cleaned);
    }

    logger.debug('Ghost text completion generated', {
      language,
      completionLength: cleaned.length,
      cacheSize: completionCache.size,
    });

    return {
      completion: cleaned,
      cached: false,
      tokens: completion.usage?.total_tokens ?? estimateTokens(systemPrompt + userPrompt + cleaned),
    };
  } catch (err) {
    // AbortError means a newer request replaced this one — not an error
    if ((err as Error).name === 'AbortError') {
      return { completion: '', cached: false, tokens: 0 };
    }

    logger.error('Groq completion error', { error: (err as Error).message });
    throw err;
  } finally {
    if (userId) {
      activeRequests.delete(userId);
    }
  }
}

/**
 * Stream a code completion via SSE.
 * Writes to the response as tokens arrive.
 *
 * `logId` rides along in the terminal SSE frame so the client can report an
 * acceptance against the `ai_usage_logs` row this completion is recorded under —
 * the stream is finished and the response closed by the time the caller could
 * hand it over any other way. Returns what the completion cost, for that row.
 */
export async function streamCompletion(
  request: GhostTextRequest,
  res: import('express').Response,
  userId?: string,
  logId?: string,
): Promise<GhostTextResponse> {
  const { contextBefore, language } = request;

  // Check cache first
  const cacheKey = hashContext(contextBefore, language);
  const cached = completionCache.get(cacheKey);
  if (cached) {
    res.write(`data: ${JSON.stringify({ token: cached, done: true, log_id: logId })}\n\n`);
    res.end();
    return { completion: cached, cached: true, tokens: 0 };
  }

  // Cancel any existing request for this user
  let controller: AbortController | undefined;
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) {
      existing.abort();
    }
    controller = new AbortController();
    activeRequests.set(userId, controller);
  }

  try {
    const stream = await groqClient.chat.completions.create({
      model: config.groq.model,
      messages: [
        {
          role: 'system',
          content: `You are a code completion engine. Complete the code naturally. Return ONLY the completion, no explanation.`,
        },
        {
          role: 'user',
          content: `Complete this ${language} code. Return ONLY the completion:\n\n${contextBefore}`,
        },
      ],
      temperature: 0.2,
      max_tokens: 256,
      stop: ['```', '\n\n\n'],
      stream: true,
    });

    let fullCompletion = '';
    let reportedTokens = 0;

    for await (const chunk of stream) {
      if (res.writableEnded || res.destroyed) {
        break;
      }

      // Groq attaches usage to the final chunk when it reports it at all.
      const total = chunk.x_groq?.usage?.total_tokens;
      if (typeof total === 'number' && total > 0) reportedTokens = total;

      const token = chunk.choices[0]?.delta?.content ?? '';
      if (token) {
        fullCompletion += token;
        res.write(`data: ${JSON.stringify({ token, done: false })}\n\n`);
      }
    }

    // Cache the result
    if (fullCompletion.trim()) {
      completionCache.set(cacheKey, fullCompletion.trim());
    }

    res.write(`data: ${JSON.stringify({ done: true, log_id: logId })}\n\n`);
    res.end();

    return {
      completion: fullCompletion.trim(),
      cached: false,
      tokens: reportedTokens > 0 ? reportedTokens : estimateTokens(contextBefore + fullCompletion),
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      res.end();
      return { completion: '', cached: false, tokens: 0 };
    }
    logger.error('Groq streaming error', { error: (err as Error).message });
    res.write(`data: ${JSON.stringify({ error: 'Completion failed', done: true })}\n\n`);
    res.end();
    return { completion: '', cached: false, tokens: 0 };
  } finally {
    if (userId && controller && activeRequests.get(userId) === controller) {
      activeRequests.delete(userId);
    }
  }
}
