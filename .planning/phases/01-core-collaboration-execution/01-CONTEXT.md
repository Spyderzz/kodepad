# Phase 1: Core Collaboration & Execution — Context

**Gathered:** 2026-07-08
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver a working browser-based real-time collaborative coding MVP. Authenticated users can create rooms, edit code together via Yjs CRDT sync, spectate with configurable delay, execute single-file code in 10+ languages, chat with emoji reactions, and receive AI-powered ghost text completions. All core infrastructure runs locally via Docker Compose (PostgreSQL, Redis, Judge0 CE).

**47 v1 requirements** across: Authentication (AUTH-01–10), Room Management (ROOM-01–13), Real-Time CRDT Sync (CRDT-01–12), In-Room Chat (CHAT-01–03), Code Execution (EXEC-01–07), AI Ghost Text (AI-01–03), Infrastructure (INFRA-01–06).

**Tech stack is locked per PROJECT.md:** Node.js/Express monolith, React/Vite + Tailwind 4 + Monaco Editor frontend, Yjs + y-websocket for CRDT sync, Supabase (PostgreSQL) for persistence, Redis for state/caching, Clerk for auth, Judge0 CE for code execution, Groq for ghost text.
</domain>

<decisions>
## Implementation Decisions

### Spectator Delay Architecture
- **D-01:** Server-side FIFO buffer — per-room buffer with a "spectator cursor" that advances at real-time speed minus the configured delay. Delays both document updates AND awareness data (cursors/selections) consistently. No timestamp-based filtering.
- **D-02:** Full state snapshot on spectator join — spectator receives the current YDoc snapshot, then the buffer catches them up to `now - delay`. No replaying buffered updates from history.
- **D-03:** Animated countdown-style indicator showing the spectator's lag vs live. Visual bar or ring, not a static badge.
- **D-04:** Room owner only controls delay value. Set at room creation, adjustable in room settings. Default: 7s, range: 5–60s.

### Editor Workspace Layout
- **D-05:** VS Code-style layout — Monaco Editor as the main/center area, chat in a resizable right sidebar, execution output in a collapsible bottom panel, room info in a thin top bar.
- **D-06:** Phase 1 shows a language selector dropdown + filename display above the editor (replaces the file tree that arrives in Phase 2).
- **D-07:** Execution output panel auto-opens when the user runs code; user can dismiss it. Next run re-opens it.
- **D-08:** Chat lives in the right sidebar panel alongside the editor.
- **D-09:** Spectators see the same layout as collaborators, but the editor is read-only with the delay indicator visible.

### Anonymous Spectator Flow
- **D-10:** Anonymous access is gated by room type set at creation:
  - **Public rooms:** Anonymous users can discover and spectate freely.
  - **Private rooms:** Invite link required, even for spectating.
  - **College/Challenge/Showcase:** TBD per-room configuration when those types are implemented.
- **D-11:** Inside a public room, anonymous users can view the delayed editor, read chat messages (but not send), and see collaborator cursors (with delay). They cannot send messages.
- **D-12:** Sign-up CTA is a persistent subtle badge in the toolbar area — always visible, non-intrusive. No overlays or delayed banners.
- **D-13:** Anonymous users get a session-based UUID (cookie/localStorage) for event tracking. No backend user record created. Survives page refresh.

### Code Execution Output UX
- **D-14:** Output displays in the collapsible bottom panel (stderr, stdout, exit code, execution time).
- **D-15:** Each run replaces the previous output — no run history retention.
- **D-16:** Run button and language selector both live in the editor toolbar (top bar area).
- **D-17:** All room participants (including spectators) can execute code in their own independent sandbox with their own rate limits.

### In-Room Chat
- **D-18:** Chat supports plain text + markdown code blocks with syntax highlighting.
- **D-19:** Emoji reactions via quick-reaction buttons (6–8 commonly used emoji, one-click). No full emoji picker in Phase 1.
- **D-20:** Room join loads the latest 50 messages. Scrolling up loads older messages via infinite scroll.
- **D-21:** Enter sends the message; Shift+Enter inserts a newline.

### AI Ghost Text (Groq)
- **D-22:** Ghost text appears as inline faded text after the cursor (GitHub Copilot-style), not in a separate widget.
- **D-23:** Triggered on typing pause of ~300ms. Not real-time continuous.
- **D-24:** Tab accepts ghost text; continuing to type dismisses it.
- **D-25:** Supports both single-line and multi-line block completions.

### Room Creation Flow
- **D-26:** Single-page form (not a multi-step wizard).
- **D-27:** Required fields: title, room type. Optional: description, language, tags.
- **D-28:** Auto-redirect to the room immediately after creation. Brief copy-invite-link toast/indicator.
- **D-29:** Anonymous users clicking "Create Room" redirect to sign-up, then back to creation after auth.
- **D-30:** Room type selector: visual discretion to the implementer — pick a clean modern button/card style with brief descriptions for each type.
- **D-31:** No pre-filled defaults — blank form with neutral defaults.

### Claude's Discretion
- Specific CSS/design details for room type selector (per D-30).
- Specific Monaco Editor configuration (theme, minimap, font size defaults).
- Specific color choices for the animated delay indicator.
- Rate limit values for Judge0 execution (within free-tier constraints — document for clarity).
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project Foundation
- `.planning/PROJECT.md` — Project vision, core value, business context, key decisions, constraints (stack, timeline, budget, team size)
- `.planning/REQUIREMENTS.md` — Full requirements spec with all 47 v1 Phase 1 requirements (AUTH, ROOM, CRDT, CHAT, EXEC, AI, INFRA v1)
- `.planning/ROADMAP.md` — Phase structure, goals, success criteria, plan outlines for all phases

### Phase 1 Decisions (this document)
- `.planning/phases/01-core-collaboration-execution/01-CONTEXT.md` — Implementation decisions captured in this discussion (above)

No external specs or ADRs exist yet — requirements and decisions above are the canonical source for this phase.
</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **None yet** — Kodepad is greenfield. No existing codebase to reuse.

### Established Patterns
- **None yet** — First implementation phase. Patterns will be established during build.

### Integration Points
- **None yet** — Greenfield project. All integration points are forward-looking:
  - Clerk SDK integration (frontend: `<SignIn/>` components; backend: JWT middleware + webhook handler)
  - Yjs + y-websocket provider (embedded WS server in Express)
  - Supabase client SDK (database operations)
  - Redis client (state, caching, pub-sub, rate limiting)
  - Judge0 CE REST API (proxied through backend)
  - Groq SDK (ghost text completions via SSE)
  - Docker Compose for local services
</code_context>

<specifics>
## Specific Ideas

No specific references or "like X" examples were mentioned during discussion — open to standard approaches for each area.
</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within Phase 1 scope.
</deferred>

---

*Phase: 1-Core Collaboration & Execution*
*Context gathered: 2026-07-08*
