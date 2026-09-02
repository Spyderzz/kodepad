/**
 * MCP Orchestrator Tests
 *
 * Tests the agentic tool-calling loop between Gemini and the MCP manager.
 * Pins critical behaviors:
 * - No tools path falls back to direct Gemini streaming
 * - One round with tool calls completes correctly
 * - Tools go in config.tools, not top-level
 * - Round cap enforced
 * - Budget enforcement
 * - Truncation of large results
 * - Tool failure handling
 * - Abort stops execution
 * - Token accounting across rounds
 * - Cache discipline (no cache for tool-using requests)
 * - Citations recorded only when tools used
 */

// Read at config load time. `getClient()` refuses to build a client without it.
process.env.GEMINI_API_KEY = 'test-gemini-key';
process.env.SUPABASE_URL = 'https://test.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
process.env.CLERK_SECRET_KEY = 'test-clerk-key';
process.env.CLERK_PUBLISHABLE_KEY = 'test-clerk-pub-key';
process.env.CLERK_WEBHOOK_SECRET = 'test-clerk-webhook';
process.env.RESEND_API_KEY = 'test-resend-key';
process.env.GROQ_API_KEY = 'test-groq-key';

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FunctionDeclaration } from '@google/genai';

// ─── Mocks ──────────────────────────────────────────────────────

const { mockRedis, mockMcpManager, mockEstimateTokens, mockGenerate, mockConfig, mockCheckMcpToolRateLimit } = vi.hoisted(() => ({
  mockRedis: {
    get: vi.fn<(key: string) => Promise<string | null>>().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
  },
  mockMcpManager: {
    hasTools: vi.fn().mockReturnValue(true),
    getGeminiFunctionDeclarations: vi.fn().mockReturnValue([
      { name: 'room_context__get_room_file_tree', description: 'List workspace files', parameters: undefined } as FunctionDeclaration,
      { name: 'room_context__read_room_file', description: 'Read a file', parameters: undefined } as FunctionDeclaration,
    ]),
    callTool: vi.fn(),
    resolveQualifiedName: vi.fn().mockImplementation((name: string) => ({
      serverName: 'room_context',
      name,
    })),
    getStatus: vi.fn().mockReturnValue([]),
    listTools: vi.fn().mockReturnValue([]),
  },
  mockEstimateTokens: vi.fn((text: string) => Math.max(1, Math.round((text?.length ?? 0) / 4))),
  mockGenerate: vi.fn(),
  mockConfig: {
    mcp: {
      enabled: true,
      max_tool_rounds: 5,
      tool_budget_ms: 25_000,
      max_tool_response_tokens: 4_000,
      max_context_tokens: 32_000,
    },
    gemini: {
      free_model: 'gemini-2.0-flash',
      api_key: 'test-gemini-key',
    },
  },
  mockCheckMcpToolRateLimit: vi.fn().mockResolvedValue({ allowed: true, remaining: 49 }),
}));

vi.mock('../services/redis.js', () => ({ redis: mockRedis }));
vi.mock('../services/aiUsage.js', () => ({ estimateTokens: mockEstimateTokens }));
vi.mock('../services/mcp/mcpManager.js', () => ({ mcpManager: mockMcpManager }));
vi.mock('../lib/config.js', () => ({ config: mockConfig }));
vi.mock('../services/mcp/rateLimit.js', () => ({ checkMcpToolRateLimit: mockCheckMcpToolRateLimit }));

// Mock gemini.js functions used by the orchestrator
vi.mock('../services/gemini.js', () => ({
  getClient: vi.fn().mockReturnValue({
    models: { generateContentStream: mockGenerate },
  }),
  aiCacheKey: vi.fn().mockReturnValue('test-cache-key'),
  readCachedAnswer: vi.fn().mockResolvedValue(null),
  writeCachedAnswer: vi.fn().mockResolvedValue(undefined),
  replayCachedAnswer: vi.fn(),
  // Also export mockGenerate so dynamic imports inside streamDirectGemini resolve
  generateContentStream: mockGenerate,
}));

// ─── Helpers ────────────────────────────────────────────────────

const FRAME_SEP = '\n\n';

/** A response that records what was written to it. */
function fakeRes() {
  const writes: string[] = [];
  const state = { ended: false };
  return {
    writes,
    state,
    res: {
      write: (chunk: string) => {
        writes.push(chunk);
        return true;
      },
      end: () => {
        state.ended = true;
      },
    } as unknown as import('express').Response,
  };
}

/** The decoded payload of every frame written, in order. */
function frames(writes: string[]): Array<Record<string, unknown>> {
  return writes
    .join('')
    .split(FRAME_SEP)
    .filter((f) => f.startsWith('data: '))
    .map((f) => JSON.parse(f.slice('data: '.length)) as Record<string, unknown>);
}

/** The text a client reading those frames would end up with. */
function replayedText(writes: string[]): string {
  return frames(writes)
    .map((f) => (typeof f.token === 'string' ? f.token : ''))
    .join('');
}

/** A Gemini stream: one chunk per string, usage riding on the last of them. */
function geminiStream(chunks: string[], totalTokenCount?: number) {
  return {
    async *[Symbol.asyncIterator]() {
      for (let i = 0; i < chunks.length; i += 1) {
        const last = i === chunks.length - 1;
        yield {
          text: chunks[i],
          usageMetadata: last && totalTokenCount ? { totalTokenCount } : undefined,
        };
      }
    },
  } as AsyncIterable<{
    text?: string;
    functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
    usageMetadata?: { totalTokenCount?: number };
  }>;
}

/** A stream that carries function calls in the first chunk, then text in the second. */
function geminiStreamWithFunctionCalls(
  functionCalls: Array<{ name: string; args: Record<string, unknown> }>,
  textChunks: string[],
  totalTokenCount?: number,
) {
  return {
    async *[Symbol.asyncIterator]() {
      // First chunk with function calls - provide usageMetadata
      yield {
        functionCalls,
        usageMetadata: totalTokenCount ? { totalTokenCount } : undefined,
      };
      // Subsequent chunks with text
      for (let i = 0; i < textChunks.length; i += 1) {
        const last = i === textChunks.length - 1;
        yield {
          text: textChunks[i],
          usageMetadata: last && totalTokenCount ? { totalTokenCount } : undefined,
        };
      }
    },
  } as AsyncIterable<{
    text?: string;
    functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
    usageMetadata?: { totalTokenCount?: number };
  }>;
}

// ─── Import orchestrator after mocks ────────────────────────────

async function getOrchestrator() {
  return import('../services/mcp/mcpOrchestrator.js');
}

// ─── Tests ──────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  mockRedis.get.mockResolvedValue(null);
  mockMcpManager.hasTools.mockReturnValue(true);
  mockMcpManager.getGeminiFunctionDeclarations.mockReturnValue([
    { name: 'room_context__get_room_file_tree', description: 'List workspace files' } as FunctionDeclaration,
  ]);
  mockMcpManager.callTool.mockResolvedValue({ ok: true, isError: false, text: 'file1.ts\nfile2.ts' });
  mockCheckMcpToolRateLimit.mockResolvedValue({ allowed: true, remaining: 49 });
});

describe('mcpOrchestrator — no tools path', () => {
  it('falls back to direct streaming when MCP is disabled', async () => {
    const orchestrator = await getOrchestrator();
    const { res, writes } = fakeRes();
    mockGenerate.mockResolvedValue(geminiStream(['This is an explanation.'], 50));

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: undefined,
      res,
    }, mockGenerate);

    expect(replayedText(writes)).toBe('This is an explanation.');
    expect(result.tokens).toBe(50);
    expect(result.usedTools).toBe(false);
  });
});

describe('mcpOrchestrator — one round', () => {
  it('completes with tool calls in one round', async () => {
    const orchestrator = await getOrchestrator();
    const { res, writes } = fakeRes();

    // First call: model requests tool
    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__read_room_file', args: { path: 'index.ts' } }],
        [],
      ))
      // Second call: model returns answer
      .mockResolvedValueOnce(geminiStream(['Here is the explanation.'], 80));

    mockMcpManager.callTool.mockResolvedValue({ ok: true, isError: false, text: 'const x = 1;' });

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    expect(result.usedTools).toBe(true);
    expect(result.toolsUsed.length).toBe(1);
    expect(result.rounds).toBe(2);

    // Check frames
    const framePayloads = frames(writes);
    const toolFrames = framePayloads.filter((f) => f.tool);
    expect(toolFrames.length).toBeGreaterThanOrEqual(2); // start + done + context + done
    expect((toolFrames[0] as Record<string, unknown>).tool).toMatchObject({ phase: 'start' });
    expect((toolFrames[1] as Record<string, unknown>).tool).toMatchObject({ phase: 'done' });
  });
});

describe('mcpOrchestrator — config.tools (not top-level)', () => {
  it('passes tools in config.tools[0].functionDeclarations, not top-level tools', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();
    mockGenerate.mockResolvedValue(geminiStream(['Answer'], 10));

    await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    // Verify the mock was called with tools inside config
    const callArgs = mockGenerate.mock.calls[0][0];
    expect(callArgs.config.tools).toBeDefined();
    expect(callArgs.config.tools[0].functionDeclarations).toBeDefined();
    expect(callArgs.tools).toBeUndefined(); // No top-level tools
  });
});

describe('mcpOrchestrator — round cap', () => {
  it('stops after max_tool_rounds', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();

    // Model calls a tool every round
    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__get_room_file_tree', args: {} }],
        [],
      ))
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__get_room_file_tree', args: {} }],
        [],
      ))
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__get_room_file_tree', args: {} }],
        [],
      ))
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__get_room_file_tree', args: {} }],
        [],
      ))
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__get_room_file_tree', args: {} }],
        [],
      ))
      // Final round without tools
      .mockResolvedValueOnce(geminiStream(['Final answer'], 100));

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    expect(result.rounds).toBeLessThanOrEqual(6); // 5 tool rounds + 1 final
  });
});

describe('mcpOrchestrator — budget', () => {
  it('enforces budget exhaustion', async () => {
    const orchestrator = await getOrchestrator();
    const { res, writes } = fakeRes();

    // Set budget to 0 so it's exhausted immediately
    mockConfig.mcp.tool_budget_ms = 0;

    mockGenerate.mockResolvedValue(geminiStream(['Final answer'], 10));

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    expect(result.text).toBe('Final answer');

    // Should have completed with budget exhausted
    const framePayloads = frames(writes);
    const contextFrame = framePayloads.find((f) => f.context) as Record<string, unknown> | undefined;
    expect(contextFrame).toBeDefined();
    expect((contextFrame!.context as Record<string, unknown>).budget_exhausted).toBe(true);

    // Reset budget
    mockConfig.mcp.tool_budget_ms = 25_000;
  });
});

describe('mcpOrchestrator — truncation', () => {
  it('truncates large tool results', async () => {
    const orchestrator = await getOrchestrator();
    const { res, writes } = fakeRes();

    // Set small max for testing
    mockConfig.mcp.max_tool_response_tokens = 100;

    const largeResult = 'x'.repeat(1000); // 4000 tokens - way over 100

    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__read_room_file', args: { path: 'big.ts' } }],
        [],
      ))
      .mockResolvedValueOnce(geminiStream(['Done'], 20));

    mockMcpManager.callTool.mockResolvedValue({ ok: true, isError: false, text: largeResult });

    await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    // Check that truncation occurred
    const contextFrame = frames(writes).find((f) => f.context) as Record<string, unknown> | undefined;
    expect(contextFrame).toBeDefined();
    expect((contextFrame!.context as Record<string, unknown>).truncated).toBe(true);

    // Reset
    mockConfig.mcp.max_tool_response_tokens = 4_000;
  });
});

describe('mcpOrchestrator — tool failure', () => {
  it('handles tool failure gracefully', async () => {
    const orchestrator = await getOrchestrator();
    const { res, writes } = fakeRes();

    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__read_room_file', args: { path: 'nonexistent.ts' } }],
        [],
      ))
      .mockResolvedValueOnce(geminiStream(['Tool failed, but here is the answer'], 30));

    mockMcpManager.callTool.mockResolvedValue({ ok: false, isError: true, text: 'File not found' });

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    expect(result.usedTools).toBe(true);
    expect(result.toolsUsed[0].ok).toBe(false);

    // Check error frame
    const framePayloads = frames(writes);
    const errorFrame = framePayloads.find((f) => (f.tool as Record<string, unknown>)?.phase === 'error');
    expect(errorFrame).toBeDefined();
  });
});

describe('mcpOrchestrator — abort', () => {
  it('stops execution when abort signal fires', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();
    const controller = new AbortController();

    mockGenerate.mockImplementation(async () => {
      // Return a stream that checks abort
      return {
        async *[Symbol.asyncIterator]() {
          // Check abort before yielding
          if (controller.signal.aborted) return;
          yield { text: 'Partial', usageMetadata: { totalTokenCount: 10 } };
          // Check abort after yielding
          if (controller.signal.aborted) return;
          yield { text: ' more', usageMetadata: { totalTokenCount: 15 } };
        },
      };
    });

    // Abort after a short delay
    setTimeout(() => controller.abort(), 5);

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
      abortSignal: controller.signal,
    }, mockGenerate);

    // Should have some text but may not be complete
    expect(result.text).toContain('Partial');
  });
});

describe('mcpOrchestrator — token accounting', () => {
  it('sums tokens across rounds', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();

    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__get_room_file_tree', args: {} }],
        [],
        100,
      ))
      .mockResolvedValueOnce(geminiStream(['Final answer'], 150));

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
    }, mockGenerate);

    // First round has function calls with 100 tokens, second has 150 tokens
    // The total should be 100 + 150 = 250
    expect(result.tokens).toBe(250);
  });
});

describe('mcpOrchestrator — cache discipline', () => {
  it('does not write cache for tool-using requests', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();
    const { writeCachedAnswer } = await import('../services/gemini.js');

    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__read_room_file', args: { path: 'index.ts' } }],
        [],
      ))
      .mockResolvedValueOnce(geminiStream(['Answer with tools'], 50));

    await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      res,
      cacheKind: 'explain',
    }, mockGenerate);

    // Cache should NOT be written for tool-using requests
    expect(vi.mocked(writeCachedAnswer)).not.toHaveBeenCalled();
  });
});

describe('mcpOrchestrator — citations', () => {
  it('records tools_used only when tools were called', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();

    // No tools path
    mockGenerate.mockResolvedValue(geminiStream(['Answer without tools'], 50));

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: undefined, // No room, no tools
      res,
    }, mockGenerate);

    expect(result.usedTools).toBe(false);
    expect(result.toolsUsed.length).toBe(0);
  });
});

describe('mcpOrchestrator — per-user rate limiting', () => {
  it('blocks tool call when rate limit exceeded', async () => {
    const orchestrator = await getOrchestrator();
    const { res, writes } = fakeRes();

    // Rate limit exceeded
    mockCheckMcpToolRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });

    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__read_room_file', args: { path: 'index.ts' } }],
        [],
      ))
      .mockResolvedValueOnce(geminiStream(['Answer from what you have'], 30));

    const result = await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      userId: 'user-1',
      res,
    }, mockGenerate);

    // The model's rate-limited tool call (read_room_file) must NOT reach callTool.
    // The host-initiated file-tree prefetch runs before the loop and is not
    // rate-limited, so callTool is only ever invoked for get_room_file_tree.
    const readFileCalls = mockMcpManager.callTool.mock.calls.filter(
      (c) => c[0] === 'room_context__read_room_file',
    );
    expect(readFileCalls.length).toBe(0);

    // Rate limit check should have been called
    expect(mockCheckMcpToolRateLimit).toHaveBeenCalledWith('user-1');

    // Error frame should have been emitted with the rate-limit label
    const framePayloads = frames(writes);
    const errorFrame = framePayloads.find((f) => (f.tool as Record<string, unknown>)?.phase === 'error');
    expect(errorFrame).toBeDefined();
    expect((errorFrame!.tool as Record<string, unknown>).label).toBe('rate limit exceeded');

    // The loop degrades gracefully — the model produces a final answer despite
    // the blocked tool. A rate-limited call is not recorded as a used tool,
    // matching the budget-exhausted path (both `continue` before recording).
    expect(result.text).toBe('Answer from what you have');
  });

  it('skips rate limit check when no userId provided', async () => {
    const orchestrator = await getOrchestrator();
    const { res } = fakeRes();

    mockGenerate
      .mockResolvedValueOnce(geminiStreamWithFunctionCalls(
        [{ name: 'room_context__read_room_file', args: { path: 'index.ts' } }],
        [],
      ))
      .mockResolvedValueOnce(geminiStream(['Answer'], 30));

    mockMcpManager.callTool.mockResolvedValue({ ok: true, isError: false, text: 'const x = 1;' });

    await orchestrator.runAgenticLoop({
      kind: 'explain',
      systemInstruction: 'Explain code',
      userPrompt: 'Explain this code',
      roomNanoid: 'test-room',
      // No userId
      res,
    }, mockGenerate);

    // Rate limit should NOT have been checked
    expect(mockCheckMcpToolRateLimit).not.toHaveBeenCalled();

    // Tool should have been called normally
    expect(mockMcpManager.callTool).toHaveBeenCalled();
  });
});
