/**
 * MCP Agentic Orchestrator
 *
 * The behavioural core: a bounded tool-calling loop between Gemini and the MCP
 * manager, streamed to the client as it runs. This handles:
 * - Single-pass-per-round streaming (no two-pass loop)
 * - Enforced round cap (max_tool_rounds)
 * - Wall-clock budget (tool_budget_ms) across all rounds
 * - Per-result truncation (max_tool_response_tokens)
 * - Accumulated-context cap (max_context_tokens)
 * - Real usageMetadata token accounting across rounds
 * - Response cache preserved only for no-tool answers
 */

import type { FunctionDeclaration } from '@google/genai';
import type { AiToolFrame, AiContextFrame, McpToolInvocation } from '@kodepad/shared';
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import { estimateTokens } from '../aiUsage.js';
import { redis } from '../redis.js';
import { mcpManager } from './mcpManager.js';
import { checkMcpToolRateLimit } from './rateLimit.js';

// ─── Types ──────────────────────────────────────────────────────

export interface AgenticRequest {
  kind: 'explain' | 'fix' | 'test' | 'implement';
  systemInstruction: string;
  userPrompt: string;
  roomNanoid?: string;
  userId?: string;
  res: import('express').Response;
  abortSignal?: AbortSignal;
  /** Response-cache class; omitted for `implement`. */
  cacheKind?: 'explain' | 'fix' | 'test';
}

export interface AgenticResult {
  text: string;
  tokens: number;
  toolsUsed: McpToolInvocation[];
  rounds: number;
  toolMs: number;
  usedTools: boolean;
}

/** The shape the orchestrator expects from a Gemini generate function. */
export type GeminiGenerateFunction = (params: {
  model: string;
  contents: string | Array<{ role: string; parts: unknown[] }>;
  config: {
    systemInstruction: string;
    tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
    maxOutputTokens: number;
    temperature: number;
  };
}) => Promise<AsyncIterable<{
  text?: string;
  functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
  usageMetadata?: { totalTokenCount?: number };
}>>;

// ─── Constants ──────────────────────────────────────────────────

/** Tool use instructions appended when tools are available. */
const TOOL_INSTRUCTIONS = `
You can call tools to inspect this room. The room is already selected — you cannot
choose a different one. Prefer get_room_file_tree before guessing a path. The user's
current file and selection are already in the prompt; use tools for what is missing,
not to re-read what you have. When a tool fails, say what you could not check
rather than guessing.`;

// ─── Helpers ────────────────────────────────────────────────────

/**
 * Format a file tree result into a concise listing.
 */
function formatFileTree(treeText: string): string {
  const lines = treeText.split('\n').filter(Boolean);
  if (lines.length === 0) return '(empty workspace)';
  return lines.slice(0, 50).join('\n') + (lines.length > 50 ? '\n...and more' : '');
}

/**
 * Build a human-readable label for a tool frame.
 * Never exposes raw arguments — they may contain code or private queries.
 */
function formatToolLabel(toolName: string, args: Record<string, unknown>): string {
  if (toolName.includes('get_room_file_tree')) return 'listing workspace files';
  if (toolName.includes('read_room_file') || toolName.includes('read_file')) {
    const path = args.path ?? args.file_path ?? args.filePath;
    if (typeof path === 'string') return `reading ${path}`;
  }
  if (toolName.includes('get_last_execution_output')) return 'reading last execution output';
  if (toolName.includes('query_docs') || toolName.includes('query-docs')) {
    const lib = args.libraryName ?? args.library;
    if (typeof lib === 'string') return `checking ${lib} docs`;
  }
  return `calling ${toolName.replace(/__/g, '.')}`;
}

/**
 * Truncate a tool result to the configured limit.
 */
function truncateResult(text: string, maxTokens: number): { text: string; truncated: boolean } {
  const estimatedTokens = estimateTokens(text);
  if (estimatedTokens <= maxTokens) return { text, truncated: false };

  // Rough approximation: maxTokens * 4 characters
  const maxChars = maxTokens * 4;
  const truncated = text.slice(0, maxChars);
  return {
    text: `${truncated}\n\n...[truncated, ${estimatedTokens} of ~${estimatedTokens} tokens shown]`,
    truncated: true,
  };
}

// ─── Main Orchestrator ──────────────────────────────────────────

/**
 * Run the agentic tool-calling loop.
 *
 * Returns the final answer text, token usage, tools used, and metadata.
 */
export async function runAgenticLoop(
  req: AgenticRequest,
  generateFn: GeminiGenerateFunction,
): Promise<AgenticResult> {
  const { kind, systemInstruction, userPrompt, roomNanoid, userId, res, abortSignal, cacheKind } = req;

  let toolsUsed: McpToolInvocation[] = [];
  let totalToolMs = 0;
  let truncated = false;
  let budgetExhausted = false;

  // Check if MCP is enabled and we have tools
  const declarations = (config.mcp.enabled && roomNanoid)
    ? mcpManager.getGeminiFunctionDeclarations()
    : [];

  // No tools path — fall back to direct Gemini streaming
  if (declarations.length === 0) {
    return streamDirectGemini(systemInstruction, userPrompt, res, abortSignal, cacheKind);
  }

  // ─── Smart context assembly ──────────────────────────────────
  let enrichedSystem = systemInstruction;
  let fileTreeText = '';

  if (roomNanoid) {
    try {
      const fileTreeResult = await mcpManager.callTool(
        'room_context__get_room_file_tree',
        {},
        { roomNanoid },
      );
      if (fileTreeResult.ok && fileTreeResult.text) {
        fileTreeText = fileTreeResult.text;
        enrichedSystem += `\n\nWorkspace files:\n${formatFileTree(fileTreeText)}`;
      }
    } catch (err) {
      logger.warn('Failed to fetch file tree for smart context', { error: (err as Error).message });
    }
  }

  // ─── Error auto-inject for /fix ─────────────────────────────
  let enrichedPrompt = userPrompt;
  let filteredDeclarations = [...declarations];

  if (kind === 'fix' && roomNanoid) {
    try {
      const lastExec = await redis.get(`execution:last:${roomNanoid}`);
      if (lastExec) {
        const parsed = JSON.parse(lastExec) as { stderr?: string; output?: string };
        const stderr = (parsed.stderr ?? parsed.output ?? '').slice(0, 2048);
        if (stderr) {
          enrichedPrompt = `Last execution output:\n\`\`\`\n${stderr}\n\`\`\`\n\n${userPrompt}`;
          // Remove the tool since we've already injected the output
          filteredDeclarations = filteredDeclarations.filter(
            (d) => d.name !== 'room_context__get_last_execution_output',
          );
        }
      }
    } catch (err) {
      logger.warn('Failed to fetch last execution for /fix', { error: (err as Error).message });
    }
  }

  // ─── Loop initialization ─────────────────────────────────────
  const contents: Array<{ role: string; parts: unknown[] }> = [
    { role: 'user', parts: [{ text: enrichedPrompt }] },
  ];
  const deadline = Date.now() + config.mcp.tool_budget_ms;
  let round = 0;
  let contextTokens = 0;
  let answer = '';
  let totalTokens = 0;
  let seq = 0;

  // ─── Tool-calling loop ───────────────────────────────────────
  while (round <= config.mcp.max_tool_rounds) {
    const toolsAvailable = round < config.mcp.max_tool_rounds
      && Date.now() < deadline
      && contextTokens < config.mcp.max_context_tokens;

    const toolsThisRound = toolsAvailable
      ? [{ functionDeclarations: filteredDeclarations }]
      : undefined;

    if (!toolsAvailable) {
      budgetExhausted = true;
    }

    let textPartsThisRound: string[] = [];
    let callPartsThisRound: Array<{ name: string; args: Record<string, unknown> }> = [];
    let lastUsage: { totalTokenCount?: number } | undefined;

    try {
      const stream = await generateFn({
        model: config.gemini.free_model,
        contents,
        config: {
          systemInstruction: enrichedSystem,
          tools: toolsThisRound,
          maxOutputTokens: 2048,
          temperature: 0.3,
        },
      });

      for await (const chunk of stream) {
        if (abortSignal?.aborted) throw new Error('Aborted');

        if (chunk.text) textPartsThisRound.push(chunk.text);
        if (chunk.functionCalls) {
          for (const fc of chunk.functionCalls) {
            if (fc.name) {
              callPartsThisRound.push({ name: fc.name, args: fc.args ?? {} });
            }
          }
        }
        if (chunk.usageMetadata) lastUsage = chunk.usageMetadata;
      }
    } catch (err) {
      if ((err as Error).message === 'Aborted') {
        res.end();
        return { text: answer, tokens: totalTokens, toolsUsed, rounds: round, toolMs: totalToolMs, usedTools: toolsUsed.length > 0 };
      }
      throw err;
    }

    totalTokens += lastUsage?.totalTokenCount ?? estimateTokens(textPartsThisRound.join(''));

    // ─── Handle mixed rounds (text + function calls) ─────────
    if (textPartsThisRound.length > 0 && callPartsThisRound.length > 0) {
      // Model returned both text and function calls — text is reasoning, not answer
      const reasoningText = textPartsThisRound.join('');
      seq++;
      const frame: AiToolFrame = {
        tool: {
          server: 'gemini',
          name: 'reasoning',
          label: 'Model reasoning',
          phase: 'reasoning',
          seq,
        },
      };
      res.write(`data: ${JSON.stringify(frame)}\n\n`);
    } else {
      // Pure text round → stream as answer tokens
      for (const text of textPartsThisRound) {
        res.write(`data: ${JSON.stringify({ token: text, done: false })}\n\n`);
        answer += text;
      }
    }

    // ─── No function calls = final answer ────────────────────
    if (callPartsThisRound.length === 0) {
      // Emit context frame
      const contextFrame: AiContextFrame = {
        context: {
          tools_used: toolsUsed,
          rounds: round + 1,
          tool_ms: totalToolMs,
          truncated,
          budget_exhausted: budgetExhausted,
          context_tokens_used: contextTokens,
        },
      };
      res.write(`data: ${JSON.stringify(contextFrame)}\n\n`);
      break;
    }

    // ─── Execute tool calls sequentially ──────────────────────
    contents.push({ role: 'model', parts: callPartsThisRound });
    const results: Array<{ name: string; response: string }> = [];

    for (const call of callPartsThisRound) {
      const toolStartTime = Date.now();
      seq++;

      // Emit start frame
      const toolFrame: AiToolFrame = {
        tool: {
          server: mcpManager.resolveQualifiedName(call.name)?.serverName ?? 'unknown',
          name: call.name,
          label: formatToolLabel(call.name, call.args),
          phase: 'start',
          seq,
        },
      };
      res.write(`data: ${JSON.stringify(toolFrame)}\n\n`);

      // Check budget before tool call
      if (Date.now() >= deadline) {
        budgetExhausted = true;
        const errorFrame: AiToolFrame = {
          tool: {
            server: mcpManager.resolveQualifiedName(call.name)?.serverName ?? 'unknown',
            name: call.name,
            label: 'budget exhausted',
            phase: 'error',
            seq,
            duration_ms: Date.now() - toolStartTime,
          },
        };
        res.write(`data: ${JSON.stringify(errorFrame)}\n\n`);
        results.push({ name: call.name, response: 'Error: Tool budget exhausted. Answer from what you have.' });
        continue;
      }

      // Per-user rate limit check
      if (userId) {
        const rateLimitResult = await checkMcpToolRateLimit(userId);
        if (!rateLimitResult.allowed) {
          const errorFrame: AiToolFrame = {
            tool: {
              server: mcpManager.resolveQualifiedName(call.name)?.serverName ?? 'unknown',
              name: call.name,
              label: 'rate limit exceeded',
              phase: 'error',
              seq,
              duration_ms: Date.now() - toolStartTime,
            },
          };
          res.write(`data: ${JSON.stringify(errorFrame)}\n\n`);
          results.push({ name: call.name, response: 'Error: Rate limit exceeded. Too many tool calls. Please answer from what you have so far.' });
          continue;
        }
      }

      // Call the tool (never throws — returns { ok: false } on failure)
      const callStart = Date.now();
      const result = await mcpManager.callTool(call.name, call.args, { roomNanoid });
      const callDuration = Date.now() - callStart;
      totalToolMs += callDuration;

      // Truncate result
      const { text: truncatedText, truncated: wasTruncated } = truncateResult(
        result.text,
        config.mcp.max_tool_response_tokens,
      );
      if (wasTruncated) truncated = true;

      // Track context consumption
      contextTokens += estimateTokens(truncatedText);

      // Record for citations
      toolsUsed.push({
        server: mcpManager.resolveQualifiedName(call.name)?.serverName ?? 'unknown',
        tool: call.name,
        summary: formatToolLabel(call.name, call.args),
        duration_ms: callDuration,
        cached: false, // Will be updated if cached
        ok: result.ok,
        result_bytes: truncatedText.length,
      });

      // Emit done/error frame
      const endFrame: AiToolFrame = {
        tool: {
          server: mcpManager.resolveQualifiedName(call.name)?.serverName ?? 'unknown',
          name: call.name,
          label: formatToolLabel(call.name, call.args),
          phase: result.ok ? 'done' : 'error',
          seq,
          duration_ms: callDuration,
        },
      };
      res.write(`data: ${JSON.stringify(endFrame)}\n\n`);

      // Build function response for model
      const responseText = result.ok
        ? truncatedText
        : `Error: ${truncatedText || 'Tool call failed'}`;
      results.push({ name: call.name, response: responseText });
    }

    // ─── Add tool results to context ──────────────────────────
    contents.push({
      role: 'user',
      parts: results.map((r) => ({
        functionResponse: {
          name: r.name,
          response: { result: r.response },
        },
      })),
    });

    round++;
  }

  // Send done frame
  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
  res.end();

  return {
    text: answer,
    tokens: totalTokens,
    toolsUsed,
    rounds: round + 1, // +1 for the final answer round
    toolMs: totalToolMs,
    usedTools: toolsUsed.length > 0,
  };
}

/**
 * Direct Gemini streaming (no tools path).
 * This is the fallback that must stay byte-identical to today's path.
 */
async function streamDirectGemini(
  systemInstruction: string,
  userPrompt: string,
  res: import('express').Response,
  abortSignal?: AbortSignal,
  cacheKind?: 'explain' | 'fix' | 'test',
): Promise<AgenticResult> {
  const { getClient, aiCacheKey, readCachedAnswer, writeCachedAnswer, replayCachedAnswer } = await import('../gemini.js');

  const prompt = `${systemInstruction}\n\n${userPrompt}`;
  const cacheKey = cacheKind ? aiCacheKey(cacheKind, prompt) : null;

  if (cacheKey) {
    const cached = await readCachedAnswer(cacheKey);
    if (cached) {
      replayCachedAnswer(cached, res);
      return { text: cached, tokens: 0, toolsUsed: [], rounds: 1, toolMs: 0, usedTools: false };
    }
  }

  try {
    const client = getClient();
    const result = await client.models.generateContentStream({
      model: config.gemini.free_model,
      contents: prompt,
      config: {
        systemInstruction,
        maxOutputTokens: 2048,
        temperature: 0.3,
      },
    });

    let fullText = '';
    let reportedTokens = 0;

    for await (const chunk of result) {
      if (abortSignal?.aborted) throw new Error('Aborted');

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

    if (cacheKey && fullText) await writeCachedAnswer(cacheKey, fullText);

    return {
      text: fullText,
      tokens: reportedTokens > 0 ? reportedTokens : estimateTokens(prompt + fullText),
      toolsUsed: [],
      rounds: 1,
      toolMs: 0,
      usedTools: false,
    };
  } catch (err: unknown) {
    if (abortSignal?.aborted) {
      res.end();
      return { text: '', tokens: 0, toolsUsed: [], rounds: 1, toolMs: 0, usedTools: false };
    }

    res.write(`data: ${JSON.stringify({ error: 'AI service unavailable', done: true })}\n\n`);
    res.end();
    throw err;
  }
}
