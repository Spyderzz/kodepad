# Roadmap: Kodepad

**5 phases** | **47 v1 requirements** | All v1 requirements mapped ✓

## Phase 1: Core Collaboration & Execution
**Goal:** Ship a working browser-based real-time collaborative coding environment where authenticated users can create rooms, edit code together, execute code, spectate with delay, and chat.
**Mode:** mvp
**Requirements:** AUTH-01 through AUTH-10, ROOM-01 through ROOM-13, CRDT-01 through CRDT-12, CHAT-01 through CHAT-03, EXEC-01 through EXEC-07, AI-01 through AI-03, INFRA-01 through INFRA-06
**Duration:** 10–12 weeks
**Success Criteria:**
1. User can sign up/sign in with GitHub OAuth, Google OAuth, or email/password and maintain authenticated sessions
2. User can create a public or private room and share an invite link; others can join as collaborators or spectators
3. Multiple collaborators can edit the same file simultaneously with cursors, selections, and presence visible in real time
4. Spectator can watch a delayed live view (default 7s) with delay indicator shown in the UI
5. User can run single-file code in 10+ languages and see output inline
6. User can send and receive chat messages with emoji reactions within a room
7. Room owner can manage roles, kick/ban users, set line-range locks, and control spectator delay
8. Code survives browser refresh (Yjs document persistence)
9. Ghost text autocomplete appears after pause in typing (sub-100ms, Groq-powered)
10. Local development environment runs with `docker compose up` (PostgreSQL, Redis, Judge0 CE)
11. Judge0 CE runs securely in isolated Docker network (pinned v1.13.1+, non-privileged, authenticated proxy)

### Plans

**Plan 1.1: Project Scaffold & Infrastructure**
- Initialize monorepo structure (apps/client, apps/server, packages/)
- Docker Compose for PostgreSQL 17, Redis 7.4, Judge0 CE 1.13.1+
- Express server with TypeScript, Vite frontend with React 19
- ESLint, Prettier, Husky, Vitest setup
- Environment configuration, logging (winston)
- Shared types package

**Plan 1.2: Authentication**
- Clerk integration (frontend + backend middleware)
- GitHub OAuth, Google OAuth, email/password sign-up
- Clerk webhook handler for `user.created` → Supabase upsert
- JWT middleware (validate Clerk JWTs, attach `req.user`)
- Session token auto-refresh (55-min timer)
- `GET /api/v1/auth/me`, `PATCH /api/v1/profile/me`
- Account deletion (soft-delete) and data export
- Anonymous spectator support (no auth for public room viewing)

**Plan 1.3: Room System**
- Room CRUD routes (POST, GET, PATCH, DELETE, close)
- Room types: public, private, college, challenge, showcase
- Supabase schema for rooms, room_members, room_invites, line_locks
- Join/leave/banned flows
- Role management (owner, collaborator, spectator, banned)
- Invite links with expiry, max_uses, revocation
- Line-range lock CRUD and enforcement in editor

**Plan 1.4: Yjs CRDT Sync**
- Embedded WebSocket server in Express (single port via `http.createServer`)
- y-websocket provider for real-time binary update relay
- Yjs document persistence (y-indexeddb client + Supabase snapshots server)
- Awareness protocol for cursors/selections with perfect-cursors interpolation
- TrackedOrigins per-user for undo scoping
- Spectator delay buffer (5-60s configurable, default 7s)
- Dual broadcast paths (immediate for collaborators, delayed for spectators)
- Automated concurrent editing tests (Playwright, 3+ simultaneous editors)

**Plan 1.5: In-Room Chat**
- WebSocket-based real-time chat within room context
- Emoji reactions on messages
- Chat persistence in Supabase

**Plan 1.6: Code Execution (Judge0 CE)**
- Self-hosted Judge0 CE 1.13.1+ in isolated Docker network
- Authenticated proxy for Judge0 API (never directly exposed)
- Rate limiting with Redis token bucket
- Support 10+ languages (Python, C++, Java, JS/TS, Go, Rust, Ruby, PHP, C#)
- Inline execution output panel in Monaco
- Execution rate limits displayed in UI

**Plan 1.7: AI Ghost Text (Groq)**
- Groq SDK integration
- Ghost text autocomplete on typing pause (>300ms)
- Sub-100ms TTFT requirement
- AI request queuing and caching (stays within free tier limits)
- SSE streaming for AI responses (separate from WebSocket channel)

**Plan 1.8: Frontend UI Shell**
- Tailwind 4 + Vite 6 setup
- Main app shell with navigation and routing
- Room view: Monaco Editor + file tree + collaboration widgets + chat + execution output
- Spectator view with delay indicator
- Responsive layout (desktop-first, readable on tablet)
- Loading, empty, error states for all major views

---

## Phase 2: Contribution Flow, AI & College
**Goal:** Enable Kodepad's signature contribution flow (shadow doc → diff review → approve/reject → merge), add AI code assistance, implement college verification, and build discovery.
**Mode:** mvp
**Requirements:** MULTI-01, MULTI-02, CONTRIB-01 through CONTRIB-06, AI-04 through AI-07, COLLEGE-01 through COLLEGE-05, GITHUB-01, ROOM-14, ROOM-15
**Duration:** 8–10 weeks
**Success Criteria:**
1. Spectator can request to contribute; owner sees a notification with the change preview as a diff
2. Contributor edits in an isolated shadow document that doesn't affect the main code
3. Owner can approve or reject a contribution; approved changes merge into the main document
4. Contributor can be auto-promoted to collaborator after N approved contributions
5. User can ask AI to explain selected code, suggest fixes, and generate tests — results stream via SSE
6. AI-generated code is visually marked with amber gutter icon and tooltip
7. Student can verify college email via OTP and join college-specific rooms
8. Institution admin can register college via domain proof
9. User can import a public GitHub repo → room with lazy-loaded file tree
10. Room discovery feed shows Live Now, Trending, filterable by language/college

### Plans

**Plan 2.1: Multi-File Editor**
- Yjs VFS (YMap for file metadata, per-file YText)
- File tree component (lazy-loaded)
- Open file tabs with dirty indicators
- File CRUD (create, rename, delete within room)

**Plan 2.2: Contribution/Approval Flow**
- Contribution request API (spectator → owner notification)
- Shadow document creation (forked YDoc, deep clone via encodeStateAsUpdate + applyUpdate)
- Diff computation between shadow and main doc (Monaco diff editor)
- Approval/rejection with 30-min request TTL
- Merge shadow doc into main (Y.applyUpdate)
- Spectator-to-collaborator auto-promotion (configurable threshold)
- Lock room to contribution mode vs open collaboration mode

**Plan 2.3: AI Code Assistance**
- Gemini Flash integration via `@google/genai` v1.5.x
- Explain code (selected code → explanation in panel)
- Suggest fix (error message + code → suggested fix)
- Generate tests (selected function → test code)
- Amber gutter icon for AI-generated code with tooltip
- Streaming SSE for all AI responses
- Rate limit management (queuing, caching, per-user limits)

**Plan 2.4: College Verification**
- Student-initiated verification: .edu email OTP via Resend
- Institution-initiated registration: domain ownership proof via DNS TXT record
- Admin dashboard for approving/rejecting registrations
- College-scoped rooms (visibility restricted to verified members)
- Supabase schema for colleges, verification codes

**Plan 2.5: GitHub Import**
- GitHub OAuth for read access to public repos
- Import repo contents via GitHub API
- Populate room VFS with repo file tree + contents
- Diff between current room state and imported state

**Plan 2.6: Room Discovery Feed**
- Trending score calculation (Redis sorted set, 60s refresh)
- Discover endpoint: `GET /api/v1/rooms/discover`
- Filters: language, college, tag, search query
- Live Now, Trending, My College, Tutorials tabs
- Room cards with preview info

---

## Phase 3: Community & Recording
**Goal:** Add session recording with replay, public profiles, college community features (leaderboards, events), challenge rooms, and AI transparency reporting.
**Mode:** mvp
**Requirements:** RECORD-01 through RECORD-04, COLLEGE-06, COLLEGE-07, PROFILE-01 through PROFILE-03, AI-08, AI-09, ROOM-16
**Duration:** 6–8 weeks
**Success Criteria:**
1. All editing sessions are automatically recorded and replayable with timeline scrubbing
2. Recordings stored in DigitalOcean Spaces (not Droplet disk)
3. User can publish a recording as a tutorial (Showcase mode)
4. College weekly leaderboard shows coding activity by verified students
5. College admin can create events (workshops, challenges, hackathons)
6. User has a public profile showing coding stats, linked CP accounts
7. User can export an AI-generation report per session as PDF
8. Challenge rooms with timer and question bank for interview/classroom use

### Plans

**Plan 3.1: Session Recording & Replay**
- Yjs event sourcing: persist all updates as append-only log in Supabase
- Timeline scrubbing: filter updates by timestamp, replay into fresh Y.Doc
- DigitalOcean Spaces integration for recording storage with compression
- Replay player UI (timeline slider, play/pause, speed controls)

**Plan 3.2: Showcase Mode**
- Published recordings as navigable code walkthroughs
- Read-only viewer with step annotations
- Sharable URL for showcase recordings

**Plan 3.3: College Community**
- Weekly leaderboards: scoring based on coding activity within college rooms
- College events CRUD (challenges, workshops, hackathons)
- Event registration and participation tracking

**Plan 3.4: Public Profiles & Portfolios**
- Public profile page with coding stats, skills display
- Link Codeforces/LeetCode/CodeChef handles with verified stats
- Pin up to 5 portfolio items (rooms, repos, external links)

**Plan 3.5: AI Transparency Reports**
- Aggregate AI gutter markers + timestamps per session
- PDF generation for academic integrity audit
- Export endpoint available to room owner/professor

**Plan 3.6: Challenge Rooms**
- Pre-configured room template with timer and question
- Interviewer/owner sees live typing; candidate sees challenge statement
- Execution output tracked for review

---

## Phase 4: Premium Features
**Goal:** Add billing system, Pro tier with advanced AI (Gemini Pro), WebContainers for JS/TS, private repo import, and premium differentiators.
**Mode:** mvp
**Requirements:** EXEC-08, GITHUB-02, AI-10, BILLING-01 through BILLING-04
**Duration:** 4–6 weeks
**Success Criteria:**
1. JS/TS projects execute fully in-browser via WebContainers (Chrome/Edge)
2. Pro users can import private GitHub repos
3. Pro AI features available: code generation from comments, security scanning
4. User can upgrade to Pro via Stripe checkout and see Pro features unlocked
5. Free tier has clearly communicated limits; Pro tier has higher rate limits

### Plans

**Plan 4.1: WebContainers Integration**
- StackBlitz WebContainers 1.6.x integration
- SharedArrayBuffer + COOP/COEP header configuration
- Multi-file project execution in browser
- Feature matrix documentation (Chrome/Edge only)

**Plan 4.2: Pro Tier — Private Repo Import & Advanced AI**
- GitHub private repo import (requires GitHub OAuth with repo scope)
- Gemini Pro integration: code generation from comments, security scanning (OWASP)
- Pro feature gating via `tier` field in user claims

**Plan 4.3: Stripe Billing**
- Stripe Checkout for Pro plan subscription
- Webhook handler for subscription lifecycle
- Pro feature gating (UI lock + API enforcement)
- 3-day payment failure grace period
- Rate limit tiers: Free vs Pro for execution and AI

---

## Phase 5: MCP Tool Host
**Goal:** Turn the AI surface from a single-shot prompt into a bounded, auditable tool-using agent. The model reads the room's live files, its last execution output, and external documentation through MCP instead of answering from whatever the client pasted into the request.
**Mode:** mvp
**Requirements:** MCP-01 through MCP-10
**Duration:** 3–4 weeks
**Independent of Phase 4** — may ship before or after it.
**Success Criteria:**
1. `/explain`, `/fix`, `/test`, `/implement` can call read-only tools and cite what they read
2. AI reads the file being edited from the in-memory Yjs doc, including unsaved keystrokes
3. AI can read the room's last execution stdout/stderr/exit code
4. Optional GitHub and documentation tool servers connect over stdio and Streamable HTTP with SSE fallback
5. Tool rounds, wall-clock budget, per-result size, and accumulated context are all capped by config and all four caps are observable in the response
6. Remote tool results are cached in Redis, scoped so no result crosses between rooms
7. `MCP_ENABLED=false` produces behaviour identical to Phase 3
8. A failed, hung, or absent tool server degrades the answer and never returns a 5xx
9. Users can see which tools ran, which were cache hits, and how long they took
10. AI audit report PDFs cite the sources each generation consulted
11. No Kodepad credential reaches a third-party tool server

### Plans

**Plan 5.1: MCP Foundation & In-Process Room Tools**
- `@modelcontextprotocol/sdk` client + in-process server over linked in-memory transports
- Tool registry with qualified names, injected (non-model-supplied) parameters, redacted status
- JSON Schema → Gemini `Schema` converter (OpenAPI 3.0 subset)
- Room tools: live file tree, live file read from the Yjs VFS, last execution output
- Path guardrails reusing `BLOCKED_PATTERNS`/`isBlocked`
- `execution:last:*` publisher in the execute route
- `ServerConfig.mcp` config block with startup validation

**Plan 5.2: Transports & Two-Tier Tool Cache**
- stdio transport with a strict env allowlist and a read-only tool deny list
- Streamable HTTP transport with one-shot SSE fallback
- Per-call `RequestOptions.timeout`; startup-time connection with per-server health
- Redis tool cache with per-class TTLs and repo-scoped, canonicalized keys
- Repo resolution from `rooms.github_repo_*` for scoping and prompting

**Plan 5.3: Agentic Orchestrator & AI Route Wiring**
- Single-pass-per-round tool loop with streamed tokens and tool progress frames
- Enforced round cap, wall-clock budget, per-result truncation, accumulated-context cap
- Real `usageMetadata` token accounting across rounds
- Response cache preserved and written only for no-tool answers
- Four Gemini routes wired through; `GET /api/v1/ai/context-status`
- Tool citations written to `ai_usage_logs.context_info`

**Plan 5.4: Context Inspector UI**
- `useAiContext` hook (no new state library) fed by the new SSE frames
- Live tool chips in the AI panel; collapsible per-answer inspector
- Truncation and budget-exhaustion warnings surfaced to the user
- Room top-bar tool indicator, hidden when MCP is off
- Fix the `error`/`errorMessage` request-body mismatch on the Fix action

**Plan 5.5: Tool-Use Citations in Audit Reports**
- `context_sources` aggregation in `buildReport`, defensive against older rows
- Consulted-sources section in the AI report PDF
- No new migration; no tool arguments in the report

---

## Phases Overview

| # | Phase | Goal | Requirements | Duration |
|---|-------|------|--------------|----------|
| 1 | Core Collaboration & Execution | Working real-time collaborative coding with execution and spectating | 47 v1 requirements | 10–12 weeks |
| 2 | Contribution Flow, AI & College | Shadow doc contribution flow, AI assistance, college verification, discovery | 20 requirements | 8–10 weeks |
| 3 | Community & Recording | Session replay, profiles, colleges, challenge rooms | 13 requirements | 6–8 weeks |
| 4 | Premium Features | Billing, WebContainers, Pro AI features | 6 requirements | 4–6 weeks |
| 5 | MCP Tool Host | Bounded, auditable tool-using AI over the live room and external docs | 10 requirements | 3–4 weeks |

**Total duration:** 31–40 weeks
**All v1 requirements covered:** 47/47 ✓
