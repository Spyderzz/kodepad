/**
 * AI Usage Service — Tracking & PDF report generation.
 *
 * Logs every AI feature usage, aggregates session reports for academic
 * integrity audits, and generates PDF exports via pdf-lib.
 */
import { supabase } from './supabase.js';
import { logger } from '../lib/logger.js';
import type { AiFeature, AiSessionReport, McpToolInvocation } from '@kodepad/shared';

// ─── Logging ─────────────────────────────────────────────────────────

/**
 * Insert an AI usage log row.
 *
 * @param roomId - Room UUID (resolved from room_nanoid by caller)
 * @param dbUserId - Supabase user id (resolved from clerk_id by caller)
 * @param feature - One of ghost_text|explain|fix|test|implement
 * @param language - Code language
 * @param tokens - Estimated tokens used
 * @param accepted - Optional acceptance state (null = unknown)
 * @param context - Optional { char_count?, error_message?, code? }. `code` holds
 *   the generated output and is what feeds `ai_code_blocks` in the session report,
 *   so the `implement` and `test` features must supply it.
 * @param id - Optional row id. Supply one when the caller has to hand the id to a
 *   client before the insert can land — ghost text does, because its acceptance
 *   callback needs a row to point at and its latency budget will not carry two
 *   lookups plus a write. Left out, Postgres mints the id as usual.
 */
export async function logAiUsage(
  roomId: string,
  dbUserId: string,
  feature: AiFeature,
  language: string,
  tokens: number,
  accepted: boolean | null = null,
  context?: Record<string, unknown>,
  id?: string,
): Promise<void> {
  try {
    await supabase.from('ai_usage_logs').insert({
      ...(id ? { id } : {}),
      room_id: roomId,
      user_id: dbUserId,
      feature,
      language,
      tokens_used: tokens,
      accepted,
      context_info: context ?? null,
    });
  } catch (err) {
    logger.error('Failed to log AI usage', { error: (err as Error).message, roomId, feature });
  }
}

/**
 * Mark an AI usage log as accepted (user inserted the generated code).
 */
export async function markAiUsageAccepted(
  logId: string,
  dbUserId: string,
): Promise<{ success: boolean; message: string }> {
  const { data: log } = await supabase
    .from('ai_usage_logs')
    .select('id, user_id')
    .eq('id', logId)
    .maybeSingle();

  if (!log) return { success: false, message: 'Log entry not found' };
  if (log.user_id !== dbUserId) return { success: false, message: 'Not authorized' };

  const { error } = await supabase
    .from('ai_usage_logs')
    .update({ accepted: true })
    .eq('id', logId);

  if (error) return { success: false, message: 'Failed to update' };
  return { success: true, message: 'Marked as accepted' };
}

// ─── Aggregation ──────────────────────────────────────────────────────────

const FEATURES: AiFeature[] = ['ghost_text', 'explain', 'fix', 'test', 'implement'];

/**
 * Aggregate AI usage for a room session between timestamps.
 */
export async function getSessionReport(
  roomId: string,
  fromTs?: number,
  toTs?: number,
): Promise<AiSessionReport | null> {
  // Room info
  const { data: room } = await supabase
    .from('rooms')
    .select('id, title')
    .eq('id', roomId)
    .single();

  if (!room) return null;

  let query = supabase
    .from('ai_usage_logs')
    .select('feature, language, tokens_used, accepted, context_info, created_at')
    .eq('room_id', roomId);

  if (fromTs) query = query.gte('created_at', new Date(fromTs).toISOString());
  if (toTs) query = query.lte('created_at', new Date(toTs).toISOString());

  const { data: logs, error } = await query.order('created_at', { ascending: true });

  if (error) {
    logger.error('Failed to fetch AI usage logs', { error: error.message, roomId });
    return null;
  }

  return buildReport(room.id, room.title, (logs ?? []) as AiLogRow[], fromTs, toTs);
}

interface AiLogRow {
  feature: AiFeature;
  language: string;
  tokens_used: number;
  accepted: boolean | null;
  context_info: Record<string, unknown> | null;
  created_at: string;
}

function buildReport(
  roomId: string,
  roomTitle: string,
  logs: AiLogRow[],
  fromTs?: number,
  toTs?: number,
): AiSessionReport {
  const totalTokens = logs.reduce((sum, l) => sum + (l.tokens_used ?? 0), 0);
  const totalCalls = logs.length;
  const acceptedCalls = logs.filter((l) => l.accepted === true).length;
  const acceptedPercent = totalCalls > 0 ? Math.round((acceptedCalls / totalCalls) * 100) : 0;

  // Per-feature breakdown
  const features = FEATURES.map((name) => {
    const featLogs = logs.filter((l) => l.feature === name);
    const tokens = featLogs.reduce((sum, l) => sum + (l.tokens_used ?? 0), 0);
    const accepted = featLogs.filter((l) => l.accepted === true).length;
    return {
      name,
      count: featLogs.length,
      tokens,
      accepted_percent: featLogs.length > 0 ? Math.round((accepted / featLogs.length) * 100) : 0,
    };
  }).filter((f) => f.count > 0);

  // Language breakdown
  const languages: Record<string, number> = {};
  for (const l of logs) {
    languages[l.language] = (languages[l.language] ?? 0) + 1;
  }

  // AI code blocks — `context_info.code` carries the generated output,
  // populated by the implement/test routes.
  const aiCodeBlocks = logs
    .filter((l) => l.feature === 'implement' || l.feature === 'test')
    .map((l, i) => ({
      start_line: i + 1,
      end_line: i + 1,
      language: l.language,
      code: (l.context_info?.code as string)?.slice(0, 200) ?? '',
      generated_at: l.created_at,
    }));

  return {
    room_id: roomId,
    room_title: roomTitle,
    from_ts: fromTs ? new Date(fromTs).toISOString() : new Date(0).toISOString(),
    to_ts: toTs ? new Date(toTs).toISOString() : new Date().toISOString(),
    total_tokens: totalTokens,
    total_calls: totalCalls,
    accepted_percent: acceptedPercent,
    features,
    languages,
    ai_code_blocks: aiCodeBlocks,
    context_sources: aggregateContextSources(logs),
  };
}

/**
 * Aggregate tool usage from context_info.mcp_tools_used across all logs.
 * Returns undefined when no row contributed (so the field is absent, not zero-valued).
 * Defensive against malformed rows (strings, numbers, arrays of nulls).
 */
function aggregateContextSources(
  logs: AiLogRow[],
): AiSessionReport['context_sources'] {
  let totalToolCalls = 0;
  let cachedCalls = 0;
  let totalToolMs = 0;
  const bySourceMap = new Map<string, {
    server: string;
    tool: string;
    calls: number;
    targets: Set<string>;
  }>();

  for (const log of logs) {
    const ctx = log.context_info;
    if (!ctx || typeof ctx !== 'object') continue;
    const toolsUsed = (ctx as Record<string, unknown>).mcp_tools_used;
    if (!Array.isArray(toolsUsed)) continue;

    for (const raw of toolsUsed) {
      // Defensive: skip malformed entries
      if (!raw || typeof raw !== 'object') continue;
      const inv = raw as Record<string, unknown>;

      // Validate required shape — skip if missing
      if (typeof inv.server !== 'string' || typeof inv.tool !== 'string') continue;

      const server = inv.server as string;
      const tool = inv.tool as string;
      const summary = typeof inv.summary === 'string' ? inv.summary : '';
      const ok = inv.ok === true;
      const cached = inv.cached === true;
      const durationMs = typeof inv.duration_ms === 'number' ? inv.duration_ms : 0;

      if (!ok) continue; // Only count successful calls

      totalToolCalls += 1;
      if (cached) cachedCalls += 1;
      totalToolMs += durationMs;

      const key = `${server}::${tool}`;
      let entry = bySourceMap.get(key);
      if (!entry) {
        entry = { server, tool, calls: 0, targets: new Set() };
        bySourceMap.set(key, entry);
      }
      entry.calls += 1;
      if (summary) entry.targets.add(summary);
    }
  }

  if (totalToolCalls === 0) return undefined;

  // Convert to array and sort by call count descending
  const bySource = [...bySourceMap.values()]
    .sort((a, b) => b.calls - a.calls)
    .map((e) => ({
      server: e.server,
      tool: e.tool,
      calls: e.calls,
      // Cap at 20 distinct targets
      targets: [...e.targets].slice(0, 20),
    }));

  return {
    total_tool_calls: totalToolCalls,
    cached_calls: cachedCalls,
    total_tool_ms: totalToolMs,
    by_source: bySource,
  };
}

/**
 * List rooms the user had AI usage in (for their reports dashboard).
 */
export async function getUserReports(
  dbUserId: string,
): Promise<Array<{ room_id: string; room_title: string; last_activity: string; calls: number }>> {
  const { data: logs, error } = await supabase
    .from('ai_usage_logs')
    .select('room_id, created_at, rooms!inner(id, title)')
    .eq('user_id', dbUserId)
    .order('created_at', { ascending: false });

  if (error) {
    logger.error('Failed to get user AI reports', { error: error.message });
    return [];
  }

  const byRoom = new Map<string, { room_title: string; last_activity: string; calls: number }>();
  for (const l of logs ?? []) {
    const roomArr = l.rooms as unknown as Array<{ id: string; title: string }> | null;
    const room = Array.isArray(roomArr) ? roomArr[0] : undefined;
    const key = String(l.room_id);
    const existing = byRoom.get(key);
    if (existing) {
      existing.calls += 1;
    } else {
      byRoom.set(key, {
        room_title: room?.title ?? 'Untitled',
        last_activity: l.created_at as string,
        calls: 1,
      });
    }
  }

  return [...byRoom.entries()].map(([room_id, r]) => ({
    room_id,
    room_title: r.room_title,
    last_activity: r.last_activity,
    calls: r.calls,
  }));
}

// ─── Token estimation helper ──────────────────────────────────────────────

/**
 * Rough token estimate (chars / 4).
 */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.round((text?.length ?? 0) / 4));
}

// ─── PDF Export ───────────────────────────────────────────────────────────

import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Generate a PDF report from session AI data.
 * Uses pdf-lib (no headless browser needed).
 */
export async function generateAiReportPdf(report: AiSessionReport): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const WIDTH = 612;
  const HEIGHT = 792;
  let page = doc.addPage([WIDTH, HEIGHT]);
  const margin = 50;
  let y = HEIGHT - margin;

  const blank = rgb(0.15, 0.15, 0.15);
  const muted = rgb(0.45, 0.45, 0.45);

  // ── Header ──
  page.drawText('AI Usage Report — Academic Integrity Audit', {
    x: margin, y, size: 18, font: bold, color: blank,
  });
  y -= 22;
  page.drawText(`Room: ${report.room_title}`, { x: margin, y, size: 12, font });
  y -= 16;
  page.drawText(
    `Session: ${new Date(report.from_ts).toLocaleString()} — ${new Date(report.to_ts).toLocaleString()}`,
    { x: margin, y, size: 10, font, color: muted },
  );
  y -= 24;

  // ── Summary ──
  page.drawText('Summary', { x: margin, y, size: 14, font: bold });
  y -= 18;
  const summaryRows = [
    ['Total AI calls', String(report.total_calls)],
    ['Total tokens', String(report.total_tokens)],
    ['Accepted %', `${report.accepted_percent}%`],
  ];
  for (const [k, v] of summaryRows) {
    page.drawText(`${k}:`, { x: margin, y, size: 10, font });
    page.drawText(v, { x: margin + 180, y, size: 10, font, color: muted });
    y -= 14;
  }
  y -= 12;

  // ── Feature breakdown table ──
  page.drawText('Feature Breakdown', { x: margin, y, size: 14, font: bold });
  y -= 20;

  const headers = ['Feature', 'Count', 'Tokens', 'Accepted %'];
  const cols = [margin, margin + 120, margin + 220, margin + 320];
  headers.forEach((h, i) => {
    page.drawText(h, { x: cols[i], y, size: 10, font: bold });
  });
  y -= 14;

  for (const f of report.features) {
    page.drawText(f.name, { x: cols[0], y, size: 10, font });
    page.drawText(String(f.count), { x: cols[1], y, size: 10, font });
    page.drawText(String(f.tokens), { x: cols[2], y, size: 10, font });
    page.drawText(`${f.accepted_percent}%`, { x: cols[3], y, size: 10, font });
    y -= 14;
    if (y < 50) {
      page = doc.addPage([WIDTH, HEIGHT]);
      y = HEIGHT - margin;
    }
  }
  y -= 8;

  // ── Languages ──
  page.drawText('Languages Used', { x: margin, y, size: 14, font: bold });
  y -= 18;
  for (const [lang, count] of Object.entries(report.languages)) {
    page.drawText(`${lang}: ${count}`, { x: margin, y, size: 10, font, color: muted });
    y -= 13;
    if (y < 50) {
      page = doc.addPage([WIDTH, HEIGHT]);
      y = HEIGHT - margin;
    }
  }
  y -= 8;

  // ── AI code blocks ──
  page.drawText('AI-Generated Code Blocks', { x: margin, y, size: 14, font: bold });
  y -= 20;

  if (report.ai_code_blocks.length === 0) {
    page.drawText('No AI code blocks recorded.', { x: margin, y, size: 10, font, color: muted });
  } else {
    for (const block of report.ai_code_blocks) {
      page.drawText(
        `Line ${block.start_line}-${block.end_line} | ${block.language} | ${new Date(block.generated_at).toLocaleString()}`,
        { x: margin, y, size: 9, font },
      );
      y -= 12;
      const snippet = block.code;
      page.drawText(snippet, { x: margin + 10, y, size: 7, font, color: muted, maxWidth: WIDTH - 2 * margin - 10 });
      y -= 20;
      if (y < 50) {
        page = doc.addPage([WIDTH, HEIGHT]);
        y = HEIGHT - margin;
      }
    }
  }
  y -= 8;

  // ── Context sources consulted ──
  if (report.context_sources && report.context_sources.total_tool_calls > 0) {
    page.drawText('Context Sources Consulted', { x: margin, y, size: 14, font: bold });
    y -= 20;

    const cs = report.context_sources;
    const totalSec = (cs.total_tool_ms / 1000).toFixed(1);
    page.drawText(
      `${cs.total_tool_calls} tool calls (${cs.cached_calls} served from cache) · ${totalSec}s total`,
      { x: margin, y, size: 10, font, color: muted },
    );
    y -= 18;

    for (const src of cs.by_source) {
      if (y < 50) {
        page = doc.addPage([WIDTH, HEIGHT]);
        y = HEIGHT - margin;
      }

      page.drawText(
        `${src.server} · ${src.tool}  ${src.calls} calls`,
        { x: margin, y, size: 10, font },
      );
      y -= 13;

      if (src.targets.length > 0) {
        const targetsStr = src.targets.join(', ');
        page.drawText(targetsStr, {
          x: margin + 10,
          y,
          size: 9,
          font,
          color: muted,
          maxWidth: WIDTH - 2 * margin - 10,
        });
        y -= 14;
      }
    }
  }

  return await doc.save();
}