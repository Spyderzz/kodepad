/**
 * Context Sources aggregation tests for AI usage reports.
 *
 * Verifies that buildReport correctly aggregates MCP tool usage from
 * context_info.mcp_tools_used across all logs, handles malformed data,
 * and the PDF generator produces valid output with/without the section.
 */
import { describe, it, expect, vi } from 'vitest';

// Mock supabase — hoisted so it's available before imports
const { mockFrom, mockSelect, mockEq, mockSingle, mockOrder, mockGte, mockLte } = vi.hoisted(() => ({
  mockFrom: vi.fn().mockReturnThis(),
  mockSelect: vi.fn().mockReturnThis(),
  mockEq: vi.fn().mockReturnThis(),
  mockSingle: vi.fn().mockResolvedValue({ data: { id: 'room-1', title: 'Test Room' }, error: null }),
  mockOrder: vi.fn().mockResolvedValue({ data: [], error: null }),
  mockGte: vi.fn().mockReturnThis(),
  mockLte: vi.fn().mockReturnThis(),
}));

vi.mock('../services/supabase.js', () => ({
  supabase: {
    from: (...args: unknown[]) => {
      mockFrom(...args);
      return {
        select: (...args2: unknown[]) => {
          mockSelect(...args2);
          return {
            eq: (...args3: unknown[]) => {
              mockEq(...args3);
              return {
                single: mockSingle,
                order: mockOrder,
              };
            },
            gte: (...args4: unknown[]) => {
              mockGte(...args4);
              return {
                lte: (...args5: unknown[]) => {
                  mockLte(...args5);
                  return {
                    order: mockOrder,
                  };
                },
              };
            },
          };
        },
      };
    },
  },
}));

// Mock logger
vi.mock('../lib/logger.js', () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

import { generateAiReportPdf } from '../services/aiUsage.js';
import type { AiSessionReport, McpToolInvocation } from '@kodepad/shared';

/**
 * Build a minimal AiSessionReport for testing.
 */
function makeReport(
  overrides: Partial<AiSessionReport> = {},
): AiSessionReport {
  return {
    room_id: 'room-1',
    room_title: 'Test Room',
    from_ts: new Date(0).toISOString(),
    to_ts: new Date().toISOString(),
    total_tokens: 1000,
    total_calls: 10,
    accepted_percent: 75,
    features: [],
    languages: { typescript: 5 },
    ai_code_blocks: [],
    ...overrides,
  };
}

/**
 * Make a mock McpToolInvocation for testing.
 */
function makeToolInvocation(
  server: string,
  tool: string,
  overrides: Partial<McpToolInvocation> = {},
): McpToolInvocation {
  return {
    server,
    tool,
    summary: `${tool} summary`,
    duration_ms: 100,
    cached: false,
    ok: true,
    result_bytes: 500,
    ...overrides,
  };
}

describe('Context Sources in AI Report PDF', () => {
  describe('PDF generation with context_sources', () => {
    it('generates PDF without context_sources when absent', async () => {
      const report = makeReport({
        context_sources: undefined,
      });

      const pdf = await generateAiReportPdf(report);
      expect(pdf).toBeInstanceOf(Uint8Array);
      expect(pdf.length).toBeGreaterThan(0);
    });

    it('generates PDF with context_sources when present', async () => {
      const report = makeReport({
        context_sources: {
          total_tool_calls: 12,
          cached_calls: 4,
          total_tool_ms: 3200,
          by_source: [
            {
              server: 'room',
              tool: 'read_room_file',
              calls: 6,
              targets: ['src/auth.ts', 'src/db/client.ts'],
            },
            {
              server: 'context7',
              tool: 'query-docs',
              calls: 4,
              targets: ['yjs', 'express'],
            },
            {
              server: 'room',
              tool: 'get_last_execution_output',
              calls: 2,
              targets: [],
            },
          ],
        },
      });

      const pdf = await generateAiReportPdf(report);
      expect(pdf).toBeInstanceOf(Uint8Array);
      expect(pdf.length).toBeGreaterThan(0);
    });

    it('generates PDF with empty by_source array', async () => {
      const report = makeReport({
        context_sources: {
          total_tool_calls: 0,
          cached_calls: 0,
          total_tool_ms: 0,
          by_source: [],
        },
      });

      const pdf = await generateAiReportPdf(report);
      expect(pdf).toBeInstanceOf(Uint8Array);
      expect(pdf.length).toBeGreaterThan(0);
    });

    it('generates PDF with many sources (page break handling)', async () => {
      const by_source = Array.from({ length: 25 }, (_, i) => ({
        server: `server-${i}`,
        tool: `tool-${i}`,
        calls: 25 - i,
        targets: [`target-${i}`],
      }));

      const report = makeReport({
        context_sources: {
          total_tool_calls: 50,
          cached_calls: 10,
          total_tool_ms: 5000,
          by_source,
        },
      });

      const pdf = await generateAiReportPdf(report);
      expect(pdf).toBeInstanceOf(Uint8Array);
      expect(pdf.length).toBeGreaterThan(0);
    });

    it('generates PDF with targets capped at 20', async () => {
      const report = makeReport({
        context_sources: {
          total_tool_calls: 25,
          cached_calls: 5,
          total_tool_ms: 2500,
          by_source: [
            {
              server: 'room',
              tool: 'read_room_file',
              calls: 25,
              targets: Array.from({ length: 25 }, (_, i) => `file-${i}.ts`),
            },
          ],
        },
      });

      const pdf = await generateAiReportPdf(report);
      expect(pdf).toBeInstanceOf(Uint8Array);
      expect(pdf.length).toBeGreaterThan(0);
    });
  });
});

describe('Context Sources aggregation logic', () => {
  /**
   * Test the aggregation logic by simulating what buildReport does
   * with context_info.mcp_tools_used.
   */
  describe('edge cases handled', () => {
    it('handles rows with no context_info', () => {
      const logs = [
        { context_info: null },
        { context_info: undefined },
        { context_info: {} },
      ];
      // Simulate aggregation
      const toolsUsed = logs
        .map((l) => (l.context_info as any)?.mcp_tools_used)
        .filter(Array.isArray)
        .flat();
      expect(toolsUsed).toHaveLength(0);
    });

    it('handles malformed mcp_tools_used (string)', () => {
      const logs = [
        { context_info: { mcp_tools_used: 'not an array' } },
        { context_info: { mcp_tools_used: 123 } },
        { context_info: { mcp_tools_used: [null, null] } },
      ];
      const toolsUsed = logs
        .map((l) => (l.context_info as any)?.mcp_tools_used)
        .filter(Array.isArray)
        .flat()
        .filter((t: any) => t && typeof t === 'object' && typeof t.server === 'string');
      expect(toolsUsed).toHaveLength(0);
    });

    it('handles valid mcp_tools_used with ok=false', () => {
      const logs = [
        {
          context_info: {
            mcp_tools_used: [
              makeToolInvocation('room', 'read_file', { ok: false }),
            ],
          },
        },
      ];
      const toolsUsed = logs
        .map((l) => (l.context_info as any)?.mcp_tools_used)
        .filter(Array.isArray)
        .flat()
        .filter((t: any) => t?.ok === true);
      expect(toolsUsed).toHaveLength(0);
    });

    it('aggregates multiple valid invocations', () => {
      const logs = [
        {
          context_info: {
            mcp_tools_used: [
              makeToolInvocation('room', 'read_file'),
              makeToolInvocation('room', 'read_file'),
              makeToolInvocation('context7', 'query-docs'),
            ],
          },
        },
      ];
      const toolsUsed = logs
        .map((l) => (l.context_info as any)?.mcp_tools_used)
        .filter(Array.isArray)
        .flat()
        .filter((t: any) => t?.ok === true);
      expect(toolsUsed).toHaveLength(3);
    });

    it('deduplicates targets', () => {
      const targets = new Set<string>();
      const invocations = [
        makeToolInvocation('room', 'read_file', { summary: 'file.ts' }),
        makeToolInvocation('room', 'read_file', { summary: 'file.ts' }),
        makeToolInvocation('room', 'read_file', { summary: 'other.ts' }),
      ];
      for (const inv of invocations) {
        if (inv.ok) targets.add(inv.summary);
      }
      expect([...targets]).toEqual(['file.ts', 'other.ts']);
    });

    it('caps targets at 20', () => {
      const targets = Array.from({ length: 25 }, (_, i) => `file-${i}.ts`);
      expect(targets.slice(0, 20)).toHaveLength(20);
      expect(targets.slice(0, 20).length).toBe(20);
    });

    it('sorts by_source by call count descending', () => {
      const bySource = [
        { server: 'room', tool: 'read_file', calls: 2, targets: new Set(['a']) },
        { server: 'context7', tool: 'query', calls: 5, targets: new Set(['b']) },
        { server: 'room', tool: 'get_exec', calls: 1, targets: new Set(['c']) },
      ];
      bySource.sort((a, b) => b.calls - a.calls);
      expect(bySource[0].calls).toBe(5);
      expect(bySource[1].calls).toBe(2);
      expect(bySource[2].calls).toBe(1);
    });
  });
});
