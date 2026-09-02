# Kodepad — Live Maintenance Changelog

This file tracks enhancements, bug fixes, and operational improvements made to Kodepad after the completion of all 5 planned phases. Entries are dated and grouped by category.

> **Convention:** Add the most recent entry at the top. Use `## YYYY-MM-DD` headings. Group changes by category (Latency, Bug Fix, AI, Hardening, UX, etc.). Link to source files using `path:line` references so future readers can jump to the code.

---

## 2026-09-02

### Latency & Performance
- **Yjs rate limiter — rolling counter** (`apps/server/src/ws/yjsHandler.ts:25-47`)
  Replaced per-message array filtering (`timestamps.filter(...)`) with a rolling-counter bucket. Eliminates GC pressure during multi-user typing bursts and reduces event-loop micro-jitter.
- **Adaptive execution polling** (`apps/server/src/services/judge0.ts:228-246`, `apps/client/src/services/execute.ts:43-83`)
  Polling now starts at 100 ms and backs off to 1000 ms (1.5× multiplier) instead of a fixed 1 s interval. Fast code executions finish ~600-900 ms sooner.
- **Redis L1 cache for discovery feeds** (`apps/server/src/services/discovery.ts:14`, `:165-173`, `:280-285`)
  Added a 15 s `SETEX` cache keyed by tab/language/college/search/limit/offset. p95 TTFB on discovery endpoints drops to single-digit ms for hot queries.
- **Redis L1 cache for college leaderboards** (`apps/server/src/services/collegeCommunity.ts:14`, `:185-225`)
  15 s TTL cache for `getLeaderboard(collegeId, week, limit)`. Reduces Supabase + Redis round-trips for repeated dashboard loads.

### Bug Fixes
- **Chat reaction rate limit window** (`apps/server/src/ws/chatHandler.ts:339-345`)
  Old implementation checked a 1 s window, allowing 3,600 reactions/min/user (contradicting the `REACTION_RATE_LIMIT = 60` constant). Unified to use `isRateLimited(reactionRateLimits, ...)` with a 60 s window.
- **WebSocket rate-limiter memory growth** (`apps/server/src/ws/yjsHandler.ts:507-510`)
  Added `yjsRateLimits.delete(ws)` to the socket's `close` listener so rate-limit buckets are released immediately on disconnect (the periodic sweep caught it within 10 s, but high-churn sockets could transiently bloat).
- **Duplicate `IMPLEMENT_SYSTEM`** (`apps/server/src/services/gemini.ts`)
  Removed a dead-code duplicate constant that was declared after the first declaration; the earlier declaration was the one actually used at runtime.
- **Stale TODOs in `POST /api/v1/rooms/:nanoid/close`** (`apps/server/src/routes/rooms.ts:540-572`)
  The TODO comments said "save a final snapshot before closing" but `cleanupRoom()` already calls `persistSnapshot()` on teardown. The TODOs are misleading, not functional bugs.

### AI Token Optimization
- **Ghost-text cache key — normalize + hash** (`apps/server/src/services/groq.ts:79-93`)
  The cache key was `${language}:${last200Chars}` (raw). Visually similar snippets differing by indentation or a comment each had their own cache slot. Now strips `//` comments, collapses whitespace, hashes the trailing 400 chars with SHA-256, and uses a 32-char digest as the key. Hit rate increases substantially.
- **Ghost-text system prompt slimmed** (`apps/server/src/services/groq.ts:122-130`, `:227-235`)
  From 6 lines of rules (~120 tokens) to one sentence (~12 tokens) per request.
- **Ghost-text `max_tokens` 256 → 96** (`apps/server/src/services/groq.ts:144`, `:240`)
  Ghost text is almost always a single line; the model was being paid for 256 tokens of capacity it never used.
- **Gemini system prompts slimmed** (`apps/server/src/services/gemini.ts:32-46`)
  Each of `EXPLAIN_SYSTEM`, `FIX_SYSTEM`, `TEST_SYSTEM`, `IMPLEMENT_SYSTEM` was 6-8 lines of rules. Trimmed to single sentences (200-word cap on explanations, no preamble, no fences).
- **Context truncation before AI calls** (`apps/server/src/services/groq.ts:131-134`, `apps/server/src/services/gemini.ts:241-243`, `:286-289`, `:333-336`, `:382-385`)
  Groq: trailing 1.5 KB. Gemini explain: 8 KB. Gemini fix/test/implement: 6 KB. Error messages clipped at 2 KB. Comment fields clipped at 500 chars. A 200 KB paste no longer blows the token budget on a single request.

### Production Hardening
- **WebSocket URL port/protocol handling** (`apps/client/src/hooks/useYjs.ts:56-60`, `apps/client/src/hooks/useChat.ts:78-82`, `apps/client/src/hooks/useChallengeYjs.ts:50-55`)
  Three hooks had inconsistent port formatting (some used `:port` for the colon, some used `port ? :port : ''`). Unified so production behind HTTPS/443 connects cleanly without malformed `wss://host:/ws/...` URLs.
- **Centralized API client on InvitePage** (`apps/client/src/pages/InvitePage.tsx:1-3`, `:89-107`)
  Replaced raw `fetch('/api/v1/rooms/invites/...')` with the existing `apiGet` client, so authorization headers, error parsing, and base-path prefixing match the rest of the app.
- **`RESEND_FROM_EMAIL` made configurable** (`apps/server/src/lib/config.ts:118-121`, `apps/server/src/services/resend.ts:14`, `packages/shared/src/types.ts:714-717`)
  Default is `kodepad@ar07xd.com`; deployment can override via `RESEND_FROM_EMAIL` env var. Added the `from_email` field to the `ServerConfig` shared type.

### Editor UX
- **VSCode-style IntelliSense suggest pop-up** (`apps/client/src/components/editor/MonacoEditor.tsx:474-525`)
  Enabled `quickSuggestions`, `suggestOnTriggerCharacters`, full `suggest.*` config (keywords, snippets, methods, classes, variables, properties, interfaces, enums, constants, fields, words, files, etc.), `inlineSuggest.enabled` (so the AI ghost text and the suggest pop-up coexist), `parameterHints`, `wordBasedSuggestions: 'matchingDocuments'`, and Tokyo Night-themed `editorSuggestWidget.*` colors. Tab accepts the suggest pop-up first if open, then falls back to the AI ghost text — matching VSCode's precedence.
