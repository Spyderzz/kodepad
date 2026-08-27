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
import { GoogleGenAI } from '@google/genai';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

// ─── Lazy Gemini Client ─────────────────────────────────────────

let genAI: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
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
 * Stream a Gemini response to an SSE response.
 * Returns the full text so callers can use it for caching etc.
 */
async function streamToResponse(
  prompt: string,
  res: import('express').Response,
  abortSignal?: AbortSignal,
): Promise<string> {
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

    for await (const chunk of result) {
      const token = chunk.text ?? '';
      if (token) {
        fullText += token;
        res.write(`data: ${JSON.stringify({ token, done: false })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();

    return fullText;
  } catch (err: unknown) {
    const error = err as Error;
    logger.error('Gemini streaming error', { error: error.message });

    // Check if aborted
    if (abortSignal?.aborted) {
      res.end();
      return '';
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
): Promise<void> {
  const { code, language } = request;

  if (!code || code.trim().length === 0) {
    res.write(`data: ${JSON.stringify({ token: 'No code selected to explain.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return;
  }

  const userPrompt = `Explain the following ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``;
  const fullPrompt = buildPrompt(EXPLAIN_SYSTEM, userPrompt);

  // Cancel existing request for this user
  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    activeRequests.set(userId, new AbortController());
  }

  try {
    await streamToResponse(fullPrompt, res, activeRequests.get(userId ?? '')?.signal);
  } finally {
    if (userId) activeRequests.delete(userId);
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
): Promise<void> {
  const { code, language, errorMessage } = request;

  if (!code || code.trim().length === 0) {
    res.write(`data: ${JSON.stringify({ token: 'No code provided.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return;
  }

  const errorSection = errorMessage
    ? `\nError message:\n\`\`\`\n${errorMessage}\n\`\`\``
    : '';
  const userPrompt = `Suggest a fix for this ${language} code:${errorSection}\n\n\`\`\`${language}\n${code}\n\`\`\``;
  const fullPrompt = buildPrompt(FIX_SYSTEM, userPrompt);

  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    activeRequests.set(userId, new AbortController());
  }

  try {
    await streamToResponse(fullPrompt, res, activeRequests.get(userId ?? '')?.signal);
  } finally {
    if (userId) activeRequests.delete(userId);
  }
}

/**
 * Generate unit tests using a Gemini Flash.
 * Streams test code tokens to the SSE response.
 * Returns the full generated text for usage logging.
 */
export async function generateTests(
  request: AIRequest,
  res: import('express').Response,
  userId?: string,
): Promise<string> {
  const { code, language } = request;

  if (!code || code.trim().length === 0) {
    res.write(`data: ${JSON.stringify({ token: 'No code selected to generate tests for.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return '';
  }

  const userPrompt = `Generate unit tests for the following ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\``;
  const fullPrompt = buildPrompt(TEST_SYSTEM, userPrompt);

  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    activeRequests.set(userId, new AbortController());
  }

  try {
    return await streamToResponse(fullPrompt, res, activeRequests.get(userId ?? '')?.signal);
  } finally {
    if (userId) activeRequests.delete(userId);
  }
}

/**
 * Generate implementation code from a comment (AI-09, Pro tier).
 * Streams code tokens to the SSE response.
 * Returns the full generated text for usage logging.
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
): Promise<string> {
  const { comment, code, language } = request;

  if (!comment || !code) {
    res.write(`data: ${JSON.stringify({ token: 'Missing comment or code.', done: false })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return '';
  }

  const userPrompt = `Comment: ${comment}\n\nSurrounding ${language} code:\n\n\`\`\`${language}\n${code}\n\`\`\`\n\nImplement the code described by the comment.`;
  const fullPrompt = buildPrompt(IMPLEMENT_SYSTEM, userPrompt);

  if (userId) {
    const existing = activeRequests.get(userId);
    if (existing) existing.abort();
    activeRequests.set(userId, new AbortController());
  }

  try {
    const text = await streamToResponse(fullPrompt, res, activeRequests.get(userId ?? '')?.signal);
    return text;
  } finally {
    if (userId) activeRequests.delete(userId);
  }
}
