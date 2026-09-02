/**
 * AI Routes — Ghost Text Completions via Groq + Gemini Flash Assistance
 *
 * Groq endpoints:
 *   POST /api/v1/ai/complete  — Get ghost text completion
 *   POST /api/v1/ai/stream    — Stream ghost text via SSE
 *
 * Gemini endpoints:
 *   POST /api/v1/ai/explain   — Explain selected code (SSE)
 *   POST /api/v1/ai/fix       — Suggest fix for error (SSE)
 *   POST /api/v1/ai/test      — Generate unit tests (SSE)
 *   POST /api/v1/ai/implement — Implement code from comment (Pro, SSE)
 */
import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimit } from '../middleware/aiRateLimit.js';
import { config } from '../lib/config.js';
import { getCompletion, streamCompletion } from '../services/groq.js';
import type { AIStreamResult } from '../services/gemini.js';
import { supabase } from '../services/supabase.js';
import { logAiUsage, markAiUsageAccepted } from '../services/aiUsage.js';
import { logger } from '../lib/logger.js';
import { mcpManager } from '../services/mcp/mcpManager.js';
import { runAgenticLoop } from '../services/mcp/mcpOrchestrator.js';
import type { AgenticResult } from '../services/mcp/mcpOrchestrator.js';
import type { GeminiGenerateFunction } from '../services/mcp/mcpOrchestrator.js';
import { resolveAiContext, executeStreamWithFallback, listUserKeys, saveUserKey, deleteUserKey, type ResolvedAiContext } from '../services/aiRouter.js';
import type { ProviderGenerateParams, ProviderStreamChunk } from '../services/providers/index.js';
import type { UserAiKeyDto, SaveAiKeyRequest, ByoProvider, AiFeature } from '@kodepad/shared';

const router = Router();

// ─── Helpers ─────────────────────────────────────────────────────────

/**
 * Create a generate function wrapper for the orchestrator that dispatches
 * to the resolved AI provider (Gemini, OpenRouter, OpenAI, Anthropic).
 */
function createGenerateFunction(resolvedCtx: ResolvedAiContext): GeminiGenerateFunction {
  return async (params) => {
    // Convert Gemini function declarations to normalized tool declarations
    const tools = params.config.tools
      ?.flatMap((t) =>
        t.functionDeclarations
          .filter((fd) => Boolean(fd.name))
          .map((fd) => ({
            name: fd.name as string,
            description: fd.description,
            parameters: fd.parameters as Record<string, unknown>,
          }))
      );

    const generateParams: ProviderGenerateParams = {
      model: params.model || resolvedCtx.model,
      prompt: typeof params.contents === 'string' ? params.contents : JSON.stringify(params.contents),
      systemInstruction: params.config.systemInstruction,
      temperature: params.config.temperature,
      maxOutputTokens: params.config.maxOutputTokens,
      tools: tools && tools.length > 0 ? tools : undefined,
    };

    const stream = resolvedCtx.client.generateStream(generateParams);

    async function* adaptStream(): AsyncIterable<{
      text?: string;
      functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
      usageMetadata?: { totalTokenCount?: number };
    }> {
      for await (const chunk of stream) {
        yield {
          text: chunk.text,
          functionCalls: chunk.functionCalls,
          usageMetadata: chunk.usageMetadata,
        };
      }
    }

    return adaptStream();
  };
}

/**
 * Resolve a room UUID from a room nanoid (or null if not provided/invalid).
 */
async function resolveRoomIdFromNanoid(nanoid?: string): Promise<string | null> {
  if (!nanoid) return null;
  try {
    const { data } = await supabase
      .from('rooms')
      .select('id')
      .eq('nanoid', nanoid)
      .maybeSingle();
    return data?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolve Supabase user id from Clerk sub.
 */
async function resolveDbUserId(clerkId: string): Promise<string | null> {
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('clerk_id', clerkId)
    .single();
  return data?.id ?? null;
}

// --- Ghost text usage logging -----------------------------------------

/**
 * Mint the id of the `ai_usage_logs` row a ghost text completion will be recorded
 * under, or undefined when there is nothing to attribute one to.
 *
 * The id is minted before the completion runs so it can travel out with the
 * response: the client needs it to report an acceptance, and for `/stream` the
 * response is closed before the row is ever written.
 */
function ghostTextLogId(clerkId?: string, roomNanoid?: string): string | undefined {
  return clerkId && roomNanoid ? randomUUID() : undefined;
}

/**
 * Write the ghost text row behind the response rather than in front of it.
 *
 * Ghost text fires on every pause in typing, so the two id lookups plus the insert
 * have to stay off its latency path. Nothing waits on this — the acceptance
 * callback cannot arrive until someone presses Tab, well after the row lands.
 *
 * Cache hits are recorded too, at zero tokens: free upstream, but still a
 * suggestion whose acceptance belongs in the academic integrity report. And
 * `accepted: false` rather than null, because a ghost text suggestion that is
 * never accepted has been dismissed, which is a known outcome, not an unknown one.
 */
function recordGhostText(
  logId: string | undefined,
  clerkId: string | undefined,
  roomNanoid: string | undefined,
  language: string,
  contextBefore: string,
  result: { completion: string; tokens: number },
): void {
  if (!logId || !clerkId || !roomNanoid || !result.completion) return;

  void (async () => {
    const [dbUserId, roomId] = await Promise.all([
      resolveDbUserId(clerkId),
      resolveRoomIdFromNanoid(roomNanoid),
    ]);
    if (!dbUserId || !roomId) return;
    await logAiUsage(
      roomId,
      dbUserId,
      'ghost_text',
      language,
      result.tokens,
      false,
      { char_count: contextBefore.length, code: result.completion },
      logId,
    );
  })().catch((err: unknown) => {
    logger.error('Failed to log ghost text usage', { error: (err as Error).message });
  });
}

async function streamDirectAiResponse(
  stream: AsyncIterable<ProviderStreamChunk>,
  res: Response,
  inputLength: number,
): Promise<{ text: string; tokens: number }> {
  let fullText = '';
  let reportedTokens = 0;

  for await (const chunk of stream) {
    if (chunk.usageMetadata?.totalTokenCount) {
      reportedTokens = chunk.usageMetadata.totalTokenCount;
    }
    if (chunk.text) {
      fullText += chunk.text;
      res.write(`data: ${JSON.stringify({ token: chunk.text, done: false })}\n\n`);
    }
  }

  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  res.end();

  return {
    text: fullText,
    tokens: reportedTokens > 0 ? reportedTokens : Math.max(1, Math.round((inputLength + fullText.length) / 4)),
  };
}

async function logFeatureUsage(
  userId: string | undefined,
  roomNanoid: string | undefined,
  feature: AiFeature,
  language: string,
  usage: AIStreamResult,
  resolvedCtx: ResolvedAiContext | null,
  agenticResult: AgenticResult | null,
  extraContext?: Record<string, unknown>,
  accepted: boolean | null = null,
): Promise<void> {
  if (!userId || !roomNanoid) return;
  try {
    const dbUserId = await resolveDbUserId(userId);
    const roomId = await resolveRoomIdFromNanoid(roomNanoid);
    if (!dbUserId || !roomId) return;

    const contextInfo: Record<string, unknown> = {
      ...extraContext,
      provider: resolvedCtx?.provider ?? 'unknown',
      model: resolvedCtx?.model ?? 'unknown',
      is_byo: resolvedCtx?.isByo ?? false,
    };
    if (agenticResult?.usedTools) {
      contextInfo.mcp_tools_used = agenticResult.toolsUsed;
      contextInfo.mcp_rounds = agenticResult.rounds;
      contextInfo.mcp_tool_ms = agenticResult.toolMs;
    }
    await logAiUsage(roomId, dbUserId, feature, language, usage.tokens, accepted, contextInfo);
  } catch (err) {
    logger.warn('Failed to log AI feature usage', { error: (err as Error).message, feature });
  }
}

// ─── Groq: Ghost Text ──────────────────────────────────────────

/**
 * POST /api/v1/ai/complete
 *
 * Get a ghost text completion for the code context before the cursor.
 * Used by the client when the user pauses typing.
 *
 * Body: { contextBefore: string, contextAfter?: string, language: string }
 * Rate limit: groq.rate_limit_per_min per user
 */
router.post(
  '/complete',
  requireAuth,
  aiRateLimit({ bucket: 'ai:groq', max_requests: config.groq.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { contextBefore, contextAfter, language } = req.body as {
      contextBefore?: string;
      contextAfter?: string;
      language?: string;
    };

    if (!contextBefore || typeof contextBefore !== 'string') {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'contextBefore is required' },
      });
      return;
    }

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;

    const roomNanoid = req.body?.room_nanoid as string | undefined;
    const lang = language ?? 'javascript';
    const logId = ghostTextLogId(userId, roomNanoid);

    try {
      const result = await getCompletion({ contextBefore, contextAfter, language: lang }, userId);

      recordGhostText(logId, userId, roomNanoid, lang, contextBefore, result);

      res.json({ success: true, data: { ...result, log_id: logId ?? null } });
    } catch {
      res.status(502).json({
        success: false,
        error: {
          code: 'COMPLETION_FAILED',
          message: 'Failed to generate completion — AI service unavailable',
        },
      });
    }
  },
);

/**
 * POST /api/v1/ai/stream
 *
 * Stream a ghost text completion via Server-Sent Events.
 * Tokens arrive as SSE data events.
 * The client reads tokens incrementally for inline display.
 */
router.post(
  '/stream',
  requireAuth,
  aiRateLimit({ bucket: 'ai:groq', max_requests: config.groq.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { contextBefore, contextAfter, language } = req.body as {
      contextBefore?: string;
      contextAfter?: string;
      language?: string;
    };

    if (!contextBefore || typeof contextBefore !== 'string') {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'contextBefore is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;

    const roomNanoid = req.body?.room_nanoid as string | undefined;
    const lang = language ?? 'javascript';
    const logId = ghostTextLogId(userId, roomNanoid);

    // BUG-029 fix: wrap stream in try/catch so SSE errors are sent as events
    try {
      const result = await streamCompletion(
        { contextBefore, contextAfter, language: lang },
        res,
        userId,
        logId,
      );

      recordGhostText(logId, userId, roomNanoid, lang, contextBefore, result);
    } catch {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Ghost text generation failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    }
  },
);

// ─── Gemini: Code Assistance ───────────────────────────────────

/**
 * POST /api/v1/ai/explain
 *
 * Explain selected code via Gemini Flash.
 * Streams explanation tokens via SSE.
 *
 * Body: { code: string, language: string }
 */
router.post(
  '/explain',
  requireAuth,
  aiRateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { code, language } = req.body as {
      code?: string;
      language?: string;
    };

    if (!code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'code is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const roomNanoid = req.body?.room_nanoid as string | undefined;

    let usage: AIStreamResult = { text: '', tokens: 0 };
    let agenticResult: AgenticResult | null = null;
    let resolvedCtx: ResolvedAiContext | null = null;

    try {
      const dbUserId = userId ? await resolveDbUserId(userId) : undefined;
      resolvedCtx = await resolveAiContext(dbUserId ?? undefined, 'explain');

      const systemInstruction = `You are a senior developer teaching a peer. Explain the provided code clearly and concisely.

Rules:
- Focus on what the code does, why it works that way, and any notable patterns
- Use bullet points for clarity
- Keep explanations under 300 words
- Mention language-specific idioms when relevant
- If the code has bugs or issues, point them out politely`;

      const userPrompt = `Explain the following ${language ?? 'plaintext'} code:\n\n\`\`\`${language ?? 'plaintext'}\n${code}\n\`\`\``;

      // Use orchestrator if MCP is enabled and room context is available
      if (config.mcp.enabled && mcpManager.hasTools() && roomNanoid) {
        agenticResult = await runAgenticLoop({
          kind: 'explain',
          systemInstruction,
          userPrompt,
          roomNanoid,
          userId,
          res,
          abortSignal: undefined,
          cacheKind: 'explain',
        }, createGenerateFunction(resolvedCtx));

        usage = { text: agenticResult.text, tokens: agenticResult.tokens };
      } else {
        const stream = executeStreamWithFallback(
          resolvedCtx,
          {
            model: resolvedCtx.model,
            systemInstruction,
            prompt: userPrompt,
          },
          'explain',
        );

        usage = await streamDirectAiResponse(stream, res, code.length);
      }
    } catch {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Explain failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      await logFeatureUsage(userId, roomNanoid, 'explain', language ?? 'plaintext', usage, resolvedCtx, agenticResult, { char_count: code.length });
    }
  },
);

/**
 * POST /api/v1/ai/fix
 *
 * Suggest a fix for code with an error message via Gemini Flash.
 * Streams fix tokens via SSE.
 *
 * Body: { code: string, language: string, errorMessage?: string }
 */
router.post(
  '/fix',
  requireAuth,
  aiRateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { code, language, errorMessage } = req.body as {
      code?: string;
      language?: string;
      errorMessage?: string;
    };

    if (!code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'code is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const roomNanoid = req.body?.room_nanoid as string | undefined;

    let usage: AIStreamResult = { text: '', tokens: 0 };
    let agenticResult: AgenticResult | null = null;
    let resolvedCtx: ResolvedAiContext | null = null;

    try {
      const dbUserId = userId ? await resolveDbUserId(userId) : undefined;
      resolvedCtx = await resolveAiContext(dbUserId ?? undefined, 'fix');

      const systemInstruction = `You are a debugging expert. Given an error message and the surrounding code, suggest a specific fix.

Rules:
- Identify the root cause of the error
- Provide the corrected code snippet
- Explain why the fix works in 1-2 sentences
- Only show the changed lines, not the entire file
- If the error message doesn't match the code, say so`;

      const errorSection = errorMessage
        ? `\nError message:\n\`\`\`\n${errorMessage}\n\`\`\``
        : '';
      const userPrompt = `Suggest a fix for this ${language ?? 'plaintext'} code:${errorSection}\n\n\`\`\`${language ?? 'plaintext'}\n${code}\n\`\`\``;

      // Use orchestrator if MCP is enabled and room context is available
      if (config.mcp.enabled && mcpManager.hasTools() && roomNanoid) {
        agenticResult = await runAgenticLoop({
          kind: 'fix',
          systemInstruction,
          userPrompt,
          roomNanoid,
          userId,
          res,
          abortSignal: undefined,
          cacheKind: 'fix',
        }, createGenerateFunction(resolvedCtx));

        usage = { text: agenticResult.text, tokens: agenticResult.tokens };
      } else {
        const stream = executeStreamWithFallback(
          resolvedCtx,
          {
            model: resolvedCtx.model,
            systemInstruction,
            prompt: userPrompt,
          },
          'fix',
        );

        usage = await streamDirectAiResponse(stream, res, code.length);
      }
    } catch {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Fix suggestion failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      await logFeatureUsage(userId, roomNanoid, 'fix', language ?? 'plaintext', usage, resolvedCtx, agenticResult, { char_count: code.length, error_message: errorMessage });
    }
  },
);

/**
 * POST /api/v1/ai/test
 *
 * Generate unit tests for selected code via Gemini Flash.
 * Streams test code via SSE.
 *
 * Body: { code: string, language: string }
 */
router.post(
  '/test',
  requireAuth,
  aiRateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const { code, language } = req.body as {
      code?: string;
      language?: string;
    };

    if (!code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'code is required' },
      });
      return;
    }

    // Set SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const roomNanoid = req.body?.room_nanoid as string | undefined;
    let usage: AIStreamResult = { text: '', tokens: 0 };
    let agenticResult: AgenticResult | null = null;
    let resolvedCtx: ResolvedAiContext | null = null;

    try {
      const dbUserId = userId ? await resolveDbUserId(userId) : undefined;
      resolvedCtx = await resolveAiContext(dbUserId ?? undefined, 'test');

      const systemInstruction = `You are a testing expert. Generate comprehensive unit tests for the provided code.

Rules:
- Use the testing framework appropriate for the language (jest for JS/TS, pytest for Python, etc.)
- Cover: happy path, edge cases, error conditions
- Include meaningful test descriptions
- Keep tests readable and well-structured
- Return ONLY the test code, no explanation`;

      const userPrompt = `Generate unit tests for the following ${language ?? 'plaintext'} code:\n\n\`\`\`${language ?? 'plaintext'}\n${code}\n\`\`\``;

      // Use orchestrator if MCP is enabled and room context is available
      if (config.mcp.enabled && mcpManager.hasTools() && roomNanoid) {
        agenticResult = await runAgenticLoop({
          kind: 'test',
          systemInstruction,
          userPrompt,
          roomNanoid,
          userId,
          res,
          abortSignal: undefined,
          cacheKind: 'test',
        }, createGenerateFunction(resolvedCtx));

        usage = { text: agenticResult.text, tokens: agenticResult.tokens };
      } else {
        const stream = executeStreamWithFallback(
          resolvedCtx,
          {
            model: resolvedCtx.model,
            systemInstruction,
            prompt: userPrompt,
          },
          'test',
        );

        usage = await streamDirectAiResponse(stream, res, code.length);
      }
    } catch {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Test generation failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      await logFeatureUsage(userId, roomNanoid, 'test', language ?? 'plaintext', usage, resolvedCtx, agenticResult, { char_count: code.length, code: usage.text });
    }
  },
);

// ─── AI-09: Implement from comment (Pro tier) ─────────────────────

/**
 * POST /api/v1/ai/implement
 *
 * Generate implementation code from a comment via Gemini Flash.
 * Gated to Pro tier only.
 * Streams code tokens via SSE.
 *
 * Body: { comment: string, code: string, language: string, room_nanoid?: string }
 */
router.post(
  '/implement',
  requireAuth,
  aiRateLimit({ bucket: 'ai:gemini', max_requests: config.gemini.rate_limit_per_min }),
  async (req: Request, res: Response) => {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    if (!userId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    // Pro tier check
    const { data: user } = await supabase
      .from('users')
      .select('id, tier')
      .eq('clerk_id', userId)
      .single();

    if (!user || user.tier !== 'pro') {
      res.status(403).json({
        success: false,
        error: { code: 'PRO_REQUIRED', message: 'Pro tier required for AI code implementation' },
      });
      return;
    }

    const { comment, code, language, room_nanoid } = req.body as {
      comment?: string;
      code?: string;
      language?: string;
      room_nanoid?: string;
    };

    if (!comment || !code) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION', message: 'comment and code are required' },
      });
      return;
    }

    // SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    let usage: AIStreamResult = { text: '', tokens: 0 };
    let agenticResult: AgenticResult | null = null;
    let resolvedCtx: ResolvedAiContext | null = null;

    try {
      resolvedCtx = await resolveAiContext(user.id, 'implement');

      const systemInstruction = `You are a code implementation assistant. Given a comment describing what to implement and the surrounding code context, generate the implementation code.

Rules:
- Return ONLY the implementation code — no explanations, no surrounding commentary
- Match the language and style of the provided code
- Implement exactly what the comment describes
- Use the surrounding code's conventions (naming, formatting)
- If the comment is ambiguous, make a reasonable interpretation and note it in a code comment`;

      const userPrompt = `Comment: ${comment}\n\nSurrounding ${language ?? 'plaintext'} code:\n\n\`\`\`${language ?? 'plaintext'}\n${code}\n\`\`\`\n\nImplement the code described by the comment.`;

      // Use orchestrator if MCP is enabled and room context is available
      if (config.mcp.enabled && mcpManager.hasTools() && room_nanoid) {
        agenticResult = await runAgenticLoop({
          kind: 'implement',
          systemInstruction,
          userPrompt,
          roomNanoid: room_nanoid,
          userId,
          res,
          abortSignal: undefined,
          // No cacheKind for implement — it's deliberately not cached
        }, createGenerateFunction(resolvedCtx));

        usage = { text: agenticResult.text, tokens: agenticResult.tokens };
      } else {
        const stream = executeStreamWithFallback(
          resolvedCtx,
          {
            model: resolvedCtx.model,
            systemInstruction,
            prompt: userPrompt,
          },
          'implement',
        );

        usage = await streamDirectAiResponse(stream, res, code.length);
      }
    } catch {
      try {
        res.write(`data: ${JSON.stringify({ error: 'Implementation failed', done: true })}\n\n`);
        res.end();
      } catch {
        // Response may have already been closed
      }
    } finally {
      await logFeatureUsage(userId, room_nanoid, 'implement', language ?? 'plaintext', usage, resolvedCtx, agenticResult, { char_count: code.length, code: usage.text }, true);
    }
  },
);

// ─── AI usage accepted (client inserts code) ───────────────────────

/**
 * POST /api/v1/ai/:logId/accepted
 *
 * Mark an AI usage log entry as accepted (user inserted the generated code).
 */
router.post('/:logId/accepted', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    const logId = req.params.logId as string;

    if (!userId || !logId) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION', message: 'Invalid request' } });
      return;
    }

    const dbUserId = await resolveDbUserId(userId);
    if (!dbUserId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    const result = await markAiUsageAccepted(logId, dbUserId);
    if (!result.success) {
      res.status(400).json({ success: false, error: { code: 'UPDATE_FAILED', message: result.message } });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

// ─── MCP Context Status ────────────────────────────────────────────

/**
 * GET /api/v1/ai/context-status
 *
 * Returns the current MCP status: enabled state, connected servers,
 * available tools, and configured limits.
 * Read-only, requires auth, returns nothing room-specific.
 */
router.get(
  '/context-status',
  requireAuth,
  async (_req: Request, res: Response) => {
    const servers = mcpManager.getStatus();
    const tools = mcpManager.listTools().map((t) => ({
      name: t.qualifiedName,
      server: t.serverName,
      description: t.description,
    }));

    res.json({
      success: true,
      data: {
        enabled: config.mcp.enabled,
        servers,
        tools,
        limits: {
          max_tool_rounds: config.mcp.max_tool_rounds,
          tool_budget_ms: config.mcp.tool_budget_ms,
          max_tool_response_tokens: config.mcp.max_tool_response_tokens,
        },
      },
    });
  },
);

// ─── BYO API Key Management ────────────────────────────────────────

/**
 * GET /api/v1/ai/keys
 *
 * List all configured BYO API keys for the current user.
 * Returns safe key hints only — never returns plaintext keys.
 */
router.get('/keys', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    if (!userId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(userId);
    if (!dbUserId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    const keys = await listUserKeys(dbUserId);
    res.json({ success: true, data: keys });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/ai/keys
 *
 * Add or update a BYO API key for a provider (openai, anthropic, gemini).
 * Validates the key against the provider API before saving.
 */
router.post('/keys', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    if (!userId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(userId);
    if (!dbUserId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    const { provider, api_key } = req.body as SaveAiKeyRequest;

    if (!provider || !api_key) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'provider and api_key are required' },
      });
      return;
    }

    const validProviders: ByoProvider[] = ['openai', 'anthropic', 'gemini'];
    if (!validProviders.includes(provider)) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: `Invalid provider. Must be one of: ${validProviders.join(', ')}` },
      });
      return;
    }

    const result = await saveUserKey(dbUserId, provider, api_key.trim());

    if (!result.success) {
      res.status(400).json({
        success: false,
        error: { code: 'KEY_VALIDATION_FAILED', message: result.message ?? 'Failed to validate or save key' },
      });
      return;
    }

    res.status(201).json({ success: true, data: result.data });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/v1/ai/keys/:provider
 *
 * Delete a configured BYO API key for a provider.
 */
router.delete('/keys/:provider', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    if (!userId) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
      return;
    }

    const dbUserId = await resolveDbUserId(userId);
    if (!dbUserId) {
      res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
      return;
    }

    const provider = req.params.provider as ByoProvider;
    const validProviders: ByoProvider[] = ['openai', 'anthropic', 'gemini'];
    if (!validProviders.includes(provider)) {
      res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: `Invalid provider. Must be one of: ${validProviders.join(', ')}` },
      });
      return;
    }

    const result = await deleteUserKey(dbUserId, provider);

    if (!result.success) {
      res.status(400).json({
        success: false,
        error: { code: 'DELETE_FAILED', message: result.message },
      });
      return;
    }

    res.json({ success: true, data: { message: result.message } });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/ai/status
 *
 * Overview of configured pooled providers and the user's active BYO keys.
 */
router.get('/status', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = ((req as unknown as Record<string, unknown>).user as { sub?: string })?.sub;
    let byoKeys: UserAiKeyDto[] = [];

    if (userId) {
      const dbUserId = await resolveDbUserId(userId);
      if (dbUserId) {
        byoKeys = await listUserKeys(dbUserId);
      }
    }

    const pooled = [
      { name: 'openrouter' as const, available: Boolean(config.openrouter.api_key), model: config.openrouter.assist_model },
      { name: 'gemini' as const, available: Boolean(config.gemini.api_key), model: config.gemini.free_model },
      { name: 'groq' as const, available: Boolean(config.groq.api_key), model: config.groq.model },
    ];

    res.json({
      success: true,
      data: {
        pooled_providers: pooled,
        byo_keys: byoKeys,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
