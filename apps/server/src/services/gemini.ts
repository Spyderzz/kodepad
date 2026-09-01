/**
 * Gemini AI Service — Code assistance via Google Gemini Flash
 *
 * Features:
 * - explainCode: Explain selected code in natural language
 * - suggestFix: Suggest fix for an error message + code
 * - generateTests: Generate unit tests for selected function
 *
 * All methods support SSE streaming via express Response.
 */
import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { estimateTokens } from './aiUsage.js';
import { redis } from './redis.js';

// ─── Lazy Gemini Client ─────────────────────────────────────────

let genAI: GoogleGenAI | null = null;

export function getClient(): GoogleGenAI {
  if (!genAI) {
    if (!config.gemini.api_key) {
      throw new Error('Gemini API key not configured. Set GEMINI_API_KEY in your environment.');
    }
    genAI = new GoogleGenAI({ apiKey: config.gemini.api_key });
  }
  return genAI;
}

// ─── System Prompts ──────────────────────────────────────────────

const EXPLAIN_SYSTEM = `You are a senior developer teaching a peer. Explain the provided code clearly and concisely.

Rules:
- Focus on what the code does, why it works that way, and any notable patterns
- Use bullet points for clarity
- Keep explanations under 300 words
- Mention language-specific idioms when relevant
- If the code has bugs or issues, point them out politely`;

const FIX_SYSTEM = `You are a debugging expert. Given an error message and the surrounding code, suggest a specific fix.

Rules:
- Identify the root cause of the error
- Provide the corrected code snippet
- Explain why the fix works in 1-2 sentences
- Only show the changed lines, not the entire file
- If the error message doesn't match the code, say so`;

const TEST_SYSTEM = `You are a testing expert. Generate comprehensive unit tests for the provided code.

Rules:
- Use the testing framework appropriate for the language (jest for JS/TS, pytest for Python, etc.)
- Cover: happy path, edge cases, error conditions
- Include meaningful test descriptions
- Keep tests readable and well-structured
- Return ONLY the test code, no explanation`;

// ─── Rate limiting ──────────────────────────────────────────────

const activeRequests = new Map<string, AbortController>();

// ─── Helper: stream tokens from Gemini to SSE response ──────────

function buildPrompt(systemPrompt: string, userPrompt: string): string {
  return `${systemPrompt}\n\n${userPrompt}`;
}

/**
 * A finished Gemini stream: the text the client received, and what it cost.
 *
 * `tokens` prefers Gemini's own `usageMetadata.totalTokenCount` and falls back to
 * a chars/4 estimate over prompt plus response. Callers write it straight into
 * `ai_usage_logs`, which recorded a hardcoded `1` for every explain, fix, and
 * test call — understating a ~1,000-token exchange by three orders of magnitude
 * and leaving the academic-integrity reports built on that column meaningless.
 */
export interface AIStreamResult {
  text: string;
  tokens: number;
}

/** An empty result, for the paths that answer without calling Gemini at all. */
const NO_USAGE: AIStreamResult = { text: '', tokens: 0 };

// ─── Response cache ───────────────────────────────────

/**
 * The prompts worth caching.
 *
 * `explain`, `fix` and `test` are read-only questions about a snippet: the same
 * code asked the same question has the same answer, so a room working through one
 * exercise paid Gemini once per participant for identical text. `implement` is
 * deliberately absent — it writes into the caller's buffer, where serving a
 * day-old answer to a prompt that merely looks the same is a wrong answer.
 */
export type AiCacheKind = 'explain' | 'fix' | 'test';

/** 24 hours — long enough to cover a class working through the same material. */
const AI_CACHE_TTL = 86_400;

/**
 * Replay a cached answer in slices rather than as one enormous frame, so the
 * client appends it exactly the way it appends a live stream.
 */
const REPLAY_CHUNK = 256;

/**
 * Key a cached answer by the exact prompt that produced it.
 *
 * The hash covers the system prompt as well as the caller's code, so editing a
 * system prompt invalidates every answer written under the old rules instead of
 * serving them for another day. `kind` is redundant with the hash — the system
 * prompts already differ — but it keeps the keyspace legible to `SCAN`.
 */
export function aiCacheKey(kind: AiCacheKind, prompt: string): string {
  return `cache:ai:${kind}:${createHash('sha256').update(prompt, 'utf8').digest('hex')}`;
}

/** A cached answer, or `null` when there is none — or when Redis is unreachable. */
export async function readCachedAnswer(key: string): Promise<string | null> {
  try {
    return await redis.get(key);
  } catch (err) {
    // A cache that is down costs money, not correctness: fall through to Gemini.
    logger.warn('AI cache read failed', { error: (err as Error).message });
    return null;
  }
}

/** Store an answer for later. A cache failure must never fail the request. */
export async function writeCachedAnswer(key: string, text: string): Promise<void> {
  try {
    await redis.set(key, text, 'EX', AI_CACHE_TTL);
  } catch (err) {
    logger.warn('AI cache write failed', { error: (err as Error).message });
  }
}

/** Emit a cached answer as the same SSE frame sequence a live stream produces. */
export function replayCachedAnswer(text: string, res: import('express').Response): void {
  for (let i = 0; i < text.length; i += REPLAY_CHUNK) {
    const token = text.slice(i, i + REPLAY_CHUNK);
    res.write(`data: ${JSON.stringify({ token, done: false })}\n\n`);
  }
  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  res.end();
}

/**
 * Stream a Gemini response to an SSE response.
 * Returns the full text and the token usage, for caching and usage logging.
 *
 * Given a `cacheKind`, a prompt already answered within the last day is replayed
 * from Redis without Gemini being called at all, and reported as zero tokens:
 * the exchange cost nothing upstream, so the usage log must not claim it did.
 */
async function streamToResponse(
  prompt: string,
  res: import('express').Response,
  abortSignal?: AbortSignal,
  cacheKind?: AiCacheKind,
): Promise<AIStreamResult> {
  const cacheKey = cacheKind ? aiCacheKey(cacheKind, prompt) : null;

  if (cacheKey) {
    const cached = await readCachedAnswer(cacheKey);
    if (cached) {
      replayCachedAnswer(cached, res);
      return { text: cached, tokens: 0 };
    }
  }

  try {
    const client = getClient();
    const result = await client.models.generateContentStream({
      model: config.gemini.free_model,
      contents: prompt,
      config: {
        maxOutputTokens: 2048,
        temperature: 0.3,
      },
    });

    let fullText = '';
    let reportedTokens = 0;

    for await (const chunk of result) {
      if (abortSignal?.aborted) {
        res.end();
        return NO_USAGE;
      }

      // Usage rides along with the stream; the last chunk to carry it holds the
      // total for the whole exchange, so the newest value wins.
      const total = chunk.usageMetadata?.totalTokenCount;
      if (typeof total === 'number' && total > 0) reportedTokens = total;

      const token = chunk.text ?? '';
      if (token) {
        fullText += token;
        res.write(`data: ${JSON.stringify({ token, done: false })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();

    // Only a stream that ran to completion is cacheable. Storing a truncated
    // answer would serve it as the real one for the next 24 hours.
    if (cacheKey && fullText) await writeCachedAnswer(cacheKey, fullText);

    return {
      text: fullText,
      tokens: reportedTokens > 0 ? reportedTokens : estimateTokens(prompt + fullText),
    };
  } catch (err: unknown) {
    const error = err as Error;
    logger.error('Gemini streaming error', { error: error.message });

    // Check if aborted
    if (abortSignal?.aborted) {
      res.end();
      return NO_USAGE;
    }

    res.write(`data: ${JSON.stringify({ error: 'AI service unavailable', done: true })}\n\n`);
    res.end();
    throw err;
  }
}

// ─── Public API ──────────────────────────────────────────────────

export interface AIRequest {
  code: string;
  language: string;
  errorMessage?: string;
}

/**
 * Explain selected code via Gemini Flash.
 * Streams explanation tokens to the SSE response.
 */
export async function explainCode(
  request: AIRequest,
  res: import('express').Response,
  userId?: string,
): Promise<AIStreamResult> {
  const { code, language } = request;

  if (!code || code.trim().length === 0) {
    res.write(`data: ${JSON.stringify({ token: 'No code selected to explain.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return NO_USAGE;
  }

  const userPrompt = `Explain the following ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``;
  const fullPrompt = buildPrompt(EXPLAIN_SYSTEM, userPrompt);

  // Cancel existing request for this user
  let controller: AbortController | undefined;
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    controller = new AbortController();
    activeRequests.set(userId, controller);
  }

  try {
    return await streamToResponse(
      fullPrompt,
      res,
      controller?.signal,
      'explain',
    );
  } finally {
    if (userId && controller && activeRequests.get(userId) === controller) {
      activeRequests.delete(userId);
    }
  }
}

/**
 * Suggest a fix for code with an error message via Gemini Flash.
 * Streams fix tokens to the SSE response.
 */
export async function suggestFix(
  request: AIRequest,
  res: import('express').Response,
  userId?: string,
): Promise<AIStreamResult> {
  const { code, language, errorMessage } = request;

  if (!code || code.trim().length === 0) {
    res.write(`data: ${JSON.stringify({ token: 'No code provided.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return NO_USAGE;
  }

  const errorSection = errorMessage
    ? `\nError message:\n\`\`\`\n${errorMessage}\n\`\`\``
    : '';
  const userPrompt = `Suggest a fix for this ${language} code:${errorSection}\n\n\`\`\`${language}\n${code}\n\`\`\``;
  const fullPrompt = buildPrompt(FIX_SYSTEM, userPrompt);

  let controller: AbortController | undefined;
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    controller = new AbortController();
    activeRequests.set(userId, controller);
  }

  try {
    return await streamToResponse(
      fullPrompt,
      res,
      controller?.signal,
      'fix',
    );
  } finally {
    if (userId && controller && activeRequests.get(userId) === controller) {
      activeRequests.delete(userId);
    }
  }
}

/**
 * Generate unit tests using a Gemini Flash.
 * Streams test code tokens to the SSE response.
 * Returns the generated text and its token usage for usage logging.
 */
export async function generateTests(
  request: AIRequest,
  res: import('express').Response,
  userId?: string,
): Promise<AIStreamResult> {
  const { code, language } = request;

  if (!code || code.trim().length === 0) {
    res.write(`data: ${JSON.stringify({ token: 'No code selected to generate tests for.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return NO_USAGE;
  }

  const userPrompt = `Generate unit tests for the following ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``;
  const fullPrompt = buildPrompt(TEST_SYSTEM, userPrompt);

  let controller: AbortController | undefined;
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    controller = new AbortController();
    activeRequests.set(userId, controller);
  }

  try {
    return await streamToResponse(
      fullPrompt,
      res,
      controller?.signal,
      'test',
    );
  } finally {
    if (userId && controller && activeRequests.get(userId) === controller) {
      activeRequests.delete(userId);
    }
  }
}

/**
 * Generate implementation code from a comment (AI-09, Pro tier).
 * Streams code tokens to the SSE response.
 * Returns the generated text and its token usage for usage logging.
 */
const IMPLEMENT_SYSTEM = `You are a code implementation assistant. Given a comment describing what to implement and the surrounding code context, generate the implementation code.

Rules:
- Return ONLY the implementation code — no explanations, no surrounding commentary
- Match the language and style of the provided code
- Implement exactly what the comment describes
- Use the surrounding code's conventions (naming, formatting)
- If the comment is ambiguous, make a reasonable interpretation and note it in a code comment`;

export interface ImplementRequest {
  comment: string;
  code: string;
  language: string;
}

/**
 * Generate implementation code from a comment via Gemini Flash.
 * Streams responses to the SSE response.
 */
export async function generateFromComment(
  request: ImplementRequest,
  res: import('express').Response,
  userId?: string,
): Promise<AIStreamResult> {
  const { comment, code, language } = request;

  if (!comment || !code) {
    res.write(`data: ${JSON.stringify({ token: 'Missing comment or code.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return NO_USAGE;
  }

  const userPrompt = `Comment: ${comment}\n\nSurrounding ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\`\n\nImplement the code described by the comment.`;
  const fullPrompt = buildPrompt(IMPLEMENT_SYSTEM, userPrompt);

  let controller: AbortController | undefined;
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    controller = new AbortController();
    activeRequests.set(userId, controller);
  }

  try {
    return await streamToResponse(fullPrompt, res, controller?.signal);
  } finally {
    if (userId && controller && activeRequests.get(userId) === controller) {
      activeRequests.delete(userId);
    }
  }
}
