# Phase 5: MCP Tool Host — Plan

**Status:** Planning Complete — Ready for implementation
**Duration:** 5–6 weeks
**Estimated total effort:** ~36 days across 8 plans
**Depends on:** Phase 2 (Gemini AI surface, `ai_usage_logs`), Phase 3 (AI transparency reports)
**Does not depend on:** Phase 4 (Premium Features) — Phase 5 can ship before or after it

---

## Goal

Turn Kodepad's AI surface from a single-shot prompt into a tool-using agent. The
model gains the ability to *ask* for what it needs — the room's real file tree, a
file's live CRDT contents, the last execution's stderr, library documentation, a
repository's history — instead of answering from whatever the client happened to
paste into the request body.

The protocol is MCP (Model Context Protocol). The host is the Kodepad server: it
owns the tool registry, the transports, the budget, and the audit trail. The
model never talks to a tool directly and never chooses which room it is looking
at.

**Why this is worth a phase:** every AI answer today is capped by the ~200 lines
of code the editor pasted into the request. A tool-using loop lifts that cap
without lifting the token bill, because the model pulls only the files it
actually needs, and the pulls are cached.

---

## Scope Correction from the Source Design

This phase supersedes `MCP_implementation_plan.md`. That document's direction is
sound and its component breakdown is kept; the specifics below were verified
against the codebase and the vendored SDKs and are wrong as written. Each
correction is carried into the plan file that owns it.

| # | Source design says | Reality | Owner |
|---|--------------------|---------|-------|
| 1 | Read file contents from `file_metadata.content` | `file_metadata` has no `content` column (`002_contributions.sql`). Live content lives in the in-memory `Y.Doc` | 5.1 |
| 2 | `generateContent({ model, contents, tools })` | `tools` belongs on `config`, not at the top level (`@google/genai` `GenerateContentParameters`) | 5.3 |
| 3 | `new StdioClientTransport({ …, shell: true })` | `StdioServerParameters` has no `shell` field; the SDK spawns with `shell: false` deliberately | 5.2 |
| 4 | Pass MCP `inputSchema` straight into `FunctionDeclaration.parameters` | Google's `Schema` is an OpenAPI 3.0 subset and rejects `$schema`/`$defs`/`$ref`/`additionalProperties` | 5.1 |
| 5 | Read `execution:last:${roomNanoid}` from Redis | Nothing ever writes that key | 5.1 |
| 6 | Two-pass loop: run tools, then re-ask the model for the answer | Doubles token spend and latency. Stream every round; the round that returns no function calls *is* the answer | 5.3 |
| 7 | `Promise.race([callTool, timer])` for tool timeouts | Leaks the timer and the in-flight request. `RequestOptions.timeout` exists for this | 5.2 |
| 8 | `env: { ...process.env }` for stdio servers | Hands `SUPABASE_SERVICE_ROLE_KEY`, `CLERK_SECRET_KEY`, `GEMINI_API_KEY` to a third-party subprocess | 5.2 |
| 9 | `tool_budget_ms` / `max_tool_response_tokens` in config | Declared but never read — the two settings that bound worst-case cost | 5.3 |
| 10 | Zustand store for inspector state | `apps/client` has no zustand dependency and no `stores/` directory | 5.4 |
| 11 | Cache key is `mcp:tool:{server}:{tool}:{argHash}` | Omits repo identity, so room A's private-repo results serve room B | 5.2 |
| 12 | Tokens counted with `estimateTokens()` | `usageMetadata.totalTokenCount` is on every chunk and is authoritative | 5.3 |

Two defects in existing code are in scope because this phase touches the same
paths:

- `AIPanel.tsx` sends `{ error }` to `/api/v1/ai/fix` while the route reads
  `errorMessage` — the error text has never reached the server (5.4).
- `execute.ts` records runs to Postgres but publishes the last run nowhere the
  AI can see it (5.1).

---

## Implementation Order

| # | Plan | Dependencies | Effort | Priority |
|---|------|-------------|--------|----------|
| 5.1 | MCP Foundation & In-Process Room Tools | Phase 1 Yjs room state | ~6 days | 🥇 |
| 5.2 | Transports & Two-Tier Tool Cache | **5.1** | ~5 days | 🥇 |
| 5.3 | Agentic Orchestrator & AI Route Wiring | **5.1**, **5.2** | ~7 days | 🥈 |
| 5.4 | Context Inspector UI | **5.3** | ~4 days | 🥉 |
| 5.5 | Tool-Use Citations in Audit Reports | **5.3** | ~2 days | 🥉 |
| 5.6 | Smart Context & Resilience | **5.3** | ~4 days | 🥈 |
| 5.7 | Health Resilience & Connection Recovery | **5.2** | ~3 days | 🥈 |
| 5.8 | Enterprise MCP Server Registry | **5.2**, **5.3** | ~5 days | 🥉 |

**Why this order:**
1. **5.1** is the only plan that can be verified end to end on its own: an
   in-process MCP server over `InMemoryTransport` needs no network, no
   subprocess, and no API key. It establishes the registry, the schema
   converter, and the room-context reader that everything else calls.
2. **5.2** adds the two transports that reach outside the process, plus the
   cache that makes them affordable. Deliberately after 5.1 so the manager's
   contract is already fixed by a working consumer.
3. **5.3** is the behavioural core — the loop, the budget, the streaming, and
   the replacement of four route bodies. Largest plan; needs both prior plans.
4. **5.4** and **5.5** are read-only consumers of what 5.3 records. Either can
   be dropped without affecting the feature, which is why they are last.
5. **5.6** makes the orchestrator smart (error auto-inject, context assembly,
   rate limiting). Depends on 5.3 being stable first.
6. **5.7** adds health resilience for remote servers. Depends on 5.2's
   transport layer.
7. **5.8** adds per-room MCP server registration for enterprise use. Depends
   on both 5.2 (transports) and 5.3 (orchestrator).

---

## Requirements Covered

New requirements introduced by this phase (appended to `REQUIREMENTS.md`):

| # | Requirement | Plan |
|---|-------------|------|
| ✅ | MCP-01: Server hosts an MCP tool registry with in-process, stdio, and HTTP/SSE transports | 5.1, 5.2, 5.8 |
| ✅ | MCP-02: AI can read the room's live file tree and file contents without the client uploading them | 5.1 |
| ✅ | MCP-03: AI can read the room's last execution output (stdout/stderr/exit code) | 5.1, 5.6 |
| ✅ | MCP-04: Remote tool results are cached in Redis with per-class TTLs | 5.2 |
| ✅ | MCP-05: Tool-calling rounds, wall-clock budget, and response size are bounded by config | 5.3, 5.6 |
| ✅ | MCP-06: Tool activity streams to the client as it happens | 5.3, 5.4, 5.6 |
| ✅ | MCP-07: A degraded or absent MCP layer never breaks an AI request | 5.1, 5.3, 5.7 |
| ✅ | MCP-08: Users can inspect exactly what context an AI answer was built from | 5.4, 5.6 |
| ✅ | MCP-09: AI audit reports cite the tools and sources behind each generation | 5.5 |
| ✅ | MCP-10: Third-party tool servers receive no Kodepad credentials | 5.2, 5.8 |

---

## New Dependencies

### New npm Packages
| Package | Plan | Purpose |
|---------|------|---------|
| `@modelcontextprotocol/sdk@1.30.0` | 5.1 | MCP client + server, all four transports |

No other package is added. `zod` arrives with the SDK and is used only inside the
in-process server's tool definitions.

### Infrastructure
| Resource | Plan | Purpose |
|----------|------|---------|
| Redis keyspace `mcp:tool:*` | 5.2 | Tool result cache (separate from `cache:ai:*`) |
| Redis keyspace `execution:last:*` | 5.1 | Last run per room, 1h TTL |
| Redis keyspace `mcp:rate:*` | 5.6 | Per-user MCP tool call rate limit counter |
| `npx` on the host | 5.2 | Optional — only when a stdio server is enabled |

### Supabase Migrations
| Migration | Purpose | Plan |
|-----------|---------|------|
| `009_mcp_overrides.sql` | Adds `mcp_overrides JSONB DEFAULT '[]'` to `rooms` table for per-room MCP server registration | 5.8 |

`ai_usage_logs.context_info` is JSONB and already carries per-call metadata;
tool citations go there. No other migrations are needed.

---

## Config Surface

All new settings are optional and default to off or to safe values, so an
existing deployment upgrades without touching its environment.

| Variable | Default | Meaning | Plan |
|----------|---------|---------|------|
| `MCP_ENABLED` | `true` | Master switch. Off ⇒ AI behaves exactly as it does today | 5.1 |
| `MCP_GITHUB_ENABLED` | `false` | Enable the GitHub tool server (needs `GITHUB_TOKEN`) | 5.2 |
| `MCP_CONTEXT7_ENABLED` | `false` | Enable the docs tool server | 5.2 |
| `MCP_CONTEXT7_URL` | `https://mcp.context7.com/mcp` | Remote endpoint | 5.2 |
| `MCP_MAX_TOOL_ROUNDS` | `5` | Function-call rounds before the loop is cut off | 5.3 |
| `MCP_TOOL_CALL_TIMEOUT_MS` | `10000` | Per-call ceiling | 5.2 |
| `MCP_TOOL_BUDGET_MS` | `25000` | Wall-clock ceiling for all tool work in one request | 5.3 |
| `MCP_MAX_TOOL_RESPONSE_TOKENS` | `4000` | Per-result truncation before the result re-enters the prompt | 5.3 |
| `MCP_MAX_CONTEXT_TOKENS` | `32000` | Ceiling on accumulated tool output per request | 5.3 |
| `MCP_CONNECT_TIMEOUT_MS` | `8000` | Startup handshake ceiling per remote server | 5.2 |
| `MCP_USER_TOOL_RATE_LIMIT` | `50` | Max tool calls per user per minute | 5.6 |
| `MCP_HEALTH_CHECK_INTERVAL_MS` | `60000` | Health check interval for remote servers (0 = disabled) | 5.7 |
| `MCP_ALLOW_USER_SERVERS` | `false` | Allow room owners to register their own MCP servers | 5.8 |
| `MCP_MAX_USER_SERVERS` | `3` | Max user-registered servers per room | 5.8 |
| `MCP_ALLOWED_HOSTS` | `''` | Comma-separated hostnames for user-registered servers | 5.8 |

`validateConfig()` gains warnings for the two combinations that silently do
nothing: `MCP_GITHUB_ENABLED` without `GITHUB_TOKEN`, and a specific server
enabled while `MCP_ENABLED=false`.

---

## Security Guardrails

Requirements, not suggestions; each has a named test in its plan.

| Risk | Guardrail | Plan |
|------|-----------|------|
| Model reads another room | Room identity is resolved server-side from the authenticated request and injected into the tool call. Never a model-supplied argument, and stripped from the schema the model sees | 5.1 |
| Model reads `.env`, keys, `node_modules` | Reuse `isBlocked()`/`BLOCKED_PATTERNS` from `services/github.ts`, plus traversal normalization, on every VFS path | 5.1 |
| Credential leak to subprocess | Explicit env allowlist per registration: `getDefaultEnvironment()` plus only the named passthrough keys | 5.2 |
| Cross-room cache leakage | Cache key includes the resolved repo + branch identity, and only allowlisted tools are cacheable | 5.2 |
| Unbounded cost | Rounds, wall-clock budget, per-result truncation, accumulated-context ceiling — all four enforced, all four surfaced in the SSE stream | 5.3 |
| Secrets in status output | `getStatus()` redacts URLs to origin + path and never returns env or args | 5.2, 5.4 |
| A hung tool server stalls a request | `RequestOptions.timeout` per call; failures degrade to a tool-error message the model can react to, never a 5xx | 5.2 |
| User burns shared API quota | Per-user MCP tool rate limit (50/min default) prevents one power user from starving Context7 for others | 5.6 |
| Remote server goes down after startup | Periodic health checks detect outages within 60s; tool calls degrade gracefully | 5.7 |
| User executes arbitrary commands via stdio | User-registered servers only accept HTTP/SSE transports; stdio rejected at API level | 5.8 |
| User connects to internal network | `MCP_ALLOWED_HOSTS` restricts user-registered servers to explicit hostnames | 5.8 |
| Orphaned user server connections | Tied to room occupancy; disconnected when last occupant leaves | 5.8 |

---

## Non-Goals

- No MCP *server* exposed to the outside world. Kodepad hosts clients; it does
  not publish its rooms as a tool endpoint for external agents.
- No tool that writes. Every tool in this phase is read-only. Write tools (edit
  a file, run code) would need the contribution-approval flow and belong to a
  later phase.
- No change to the ghost-text path. `/complete` and `/stream` stay on Groq with
  their sub-100ms budget; a tool loop has no place there.
- No replacement of the existing `cache:ai:*` response cache — it stays, and
  applies to requests that ended up using no tools.
- No stdio transport for user-registered servers (5.8). HTTP/SSE only — stdio
  would allow arbitrary command execution on the host.
- No per-org MCP server management. 5.8 is per-room; org-level server
  management belongs in a future phase with Clerk org integration.

---

## Execution Guidance

1. Read the plan file plus this document before starting a plan.
2. Add types to `packages/shared/src/types.ts` before referencing them.
3. Every new service is written so `MCP_ENABLED=false` short-circuits it —
   verify that path before verifying the feature path.
4. Tests follow `apps/server/src/__tests__/aiResponseCache.test.ts`: `vi.hoisted`
   mocks, a `fakeRes()` write-capture, async-generator Gemini fakes.
5. `npm run build` at the repo root and `npm run test -w apps/server` must both
   pass before a plan is considered done.

---

*Phase 5 plan created: 2026-08-29*
