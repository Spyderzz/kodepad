# Product Requirements Document — Kodepad

---

## 1. Document Information

| Field | Value |
|---|---|
| **Product Name** | Kodepad |
| **Document Title** | Product Requirements Document (PRD) |
| **Version** | 1.0 |
| **Status** | Draft |
| **Author** | Derived from `KODEPAD_SPEC_V2.md` (v2.1) |
| **Date** | 2026-07-08 |
| **Source Spec** | `KODEPAD_SPEC_V2.md` — Corrected Project Specification v2.1 |
| **Codebase State** | Greenfield — no implementation files exist yet |

---

## 2. Executive Summary

Kodepad is a browser-based real-time collaborative coding platform that combines live code streaming, contributor workflows with diff-preview approval, and college-verified community rooms. It is designed to be the platform where developers build together — combining the live audience of Twitch, the collaborative editing of VS Code Live Share, and the code review flow of GitHub, without requiring any installation.

**Core value propositions:**
- **Live spectating + code interaction:** Viewers watch code being written in real time and can request to contribute with isolated shadow documents and owner approval
- **Zero install, browser-first:** Monaco Editor + Yjs CRDT sync work entirely in the browser via WebSocket, with WebContainers providing Node.js runtime in-browser for JS/TS projects
- **College verification layer:** Two-track registration (institution-initiated and student-initiated) enables college-scoped rooms, cross-college coding challenges, and weekly leaderboards
- **AI pair programming at zero marginal cost:** Gemini Flash (free tier) and Gemini Pro (paid tier) via an owned Google AI Pro plan, with Groq for latency-critical ghost text autocomplete
- **Built for a solo developer:** Scoped to 4 build phases totaling ~36 weeks, with a single Node.js monolith, Redis for all state/caching/pub-sub, and a $0/month infrastructure cost via Student Pack credits and free tiers

The platform targets students, open-source developers, interviewers, self-learners, and professors, filling a gap no existing tool covers: combining live spectating, CRDT-based real-time editing, permission-gated contribution approval, and college community management.

---

## 3. Problem Statement

### Current Status Quo

| Platform | Collaboration Type | Gaps |
|---|---|---|
| **Replit** | Browser editor + multiplayer | No live spectator / stream concept; no permission-gated contribution system; AI is paid |
| **VS Code Live Share** | Editor extension | Requires VS Code installation; no public discovery; no spectator-only mode |
| **Twitch** | Live stream + chat | Code is read-only; viewers cannot interact with the code; no collaborative editing |
| **GitHub** | PRs + code review | Asynchronous; nothing is real-time |
| **CoderPad** | Interview coding | Proprietary; no community features; expensive |
| **HackMD / Etherpad** | Collaborative text | Limited to text; no code execution; no syntax highlighting or project structure |

### Pain Points

1. **Students** have no platform to code collaboratively with classmates in real time while their professor or peers watch and provide live feedback
2. **Open-source developers** who live-stream their coding have no way to accept viewer code contributions with a proper diff-review-approve flow within the stream
3. **College coding communities** are scattered across Discord servers, WhatsApp groups, and Replit teams — no centralized hub with verification, leaderboards, and events
4. **Self-learners** watching coding videos on YouTube cannot interact with the code being written or ask the coder to make changes in real time
5. **Interviewers** need a simple browser-based shared coding environment without plugin installation

### Why Now

- CRDT technology (Yjs) has matured to production quality with multi-file support and awareness protocol
- WebContainers (StackBlitz) now enables full Node.js execution in-browser via WASM, eliminating the need for server-side execution infrastructure for JS/TS
- Google Gemini AI Pro plan provides zero-marginal-cost access to capable models (Flash and Pro)
- GitHub Student Pack provides $200 DigitalOcean credit + free tiers for all major dependencies, making the project viable at $0/month infrastructure cost

---

## 4. Goals and Non-Goals

### Goals

| # | Goal | Measured By |
|---|---|---|
| G1 | Enable real-time collaborative code editing with < 50ms p95 sync latency for collaborators | Yjs sync latency metrics |
| G2 | Support live spectating with configurable delay (5–60s, default 7s) for up to 500 spectators per room | Spectator count per room, broadcast latency |
| G3 | Provide a contribution flow (request → shadow doc → diff review → approve/reject → merge) with 30-min request TTL | Flow completion rate, time-to-approval |
| G4 | Deliver AI-powered code assistance (explain, fix, optimize, test, ghost text) with streaming SSE | AI request success rate, TTFT < 300ms |
| G5 | Enable college verification through two-track registration and college-scoped room discovery | College verification completion rate |
| G6 | Support in-browser code execution for 10+ languages via self-hosted Judge0 CE | Execution success rate, avg completion < 3s |
| G7 | Run at $0/month infrastructure cost through Student Pack credits, free tiers, and student-optimized stack | Monthly infra bill = $0 |
| G8 | Achieve production MVP (Phase 1) within 12 weeks for a solo developer | Phase 1 milestone completion |

### Non-Goals

| # | Non-Goal | Rationale |
|---|---|---|
| NG1 | Support Safari or Firefox for WebContainers execution | WebContainers requires SharedArrayBuffer; only Chrome/Edge support this. Single-file execution (Judge0) still works in all browsers. |
| NG2 | Build a mobile code editor | Mobile support is read-only spectating; editing requires a desktop browser. Monaco has limited touch support. |
| NG3 | Implement git clone/push/pull from within the platform | Browsers cannot run git. The VFS imports a snapshot via GitHub API, which is sufficient for the MVP use case. |
| NG4 | Support languages other than JS/TS for WebContainers | WebContainers is Node.js/WASM only. All other languages use Judge0. This is intentional. |
| NG5 | Build a native mobile app | The MVP targets web only. A native wrapper could be explored post-launch. |
| NG6 | Implement push notifications or email alerts beyond OTP | In MVP, all notifications are in-app (awareness events + REST polling). Email for OTP only via Resend. |
| NG7 | Horizontal auto-scaling | The single Droplet with PM2 instances manually scaled is sufficient for the first 1,000 active users. Auto-scaling is post-MVP. |

---

## 5. Target Users / Personas

### Persona 1: College Student (Primary)

| Attribute | Value |
|---|---|
| **Name** | Priya Sharma |
| **Role** | 3rd-year Computer Science student at IIT Bombay |
| **Goals** | Study with classmates in real time; showcase projects within her college; participate in cross-college coding battles |
| **Pain Points** | No unified platform to find classmates coding live; switching between Discord for chat and VS Code for editing; no way to see what others are working on |
| **Use Case** | Creates a college room for her OS group assignment; 12 classmates spectate; 2 request to contribute; TA drops in to review code live |
| **Device** | Laptop with Chrome, 8GB RAM, college WiFi (moderate reliability) |

### Persona 2: Open-Source Developer / Streamer

| Attribute | Value |
|---|---|
| **Name** | Arjun Mehta |
| **Role** | Software engineer, streams Rust projects on weekends |
| **Goals** | Live-build open-source projects; let viewers contribute during streams; build a following around his coding |
| **Pain Points** | On Twitch, viewers can only watch and chat; no way to let viewers write actual code; Replit doesn't have a spectator/streamer model |
| **Use Case** | Creates a public Rust room; 150 spectators watching live; one viewer spots a bug and sends a contribution request; Arjun reviews the diff, approves, merges in real time |
| **Device** | Desktop with Chrome, 32GB RAM, wired connection |

### Persona 3: Interviewer

| Attribute | Value |
|---|---|
| **Name** | Deepa Krishnan |
| **Role** | Senior engineer at a startup conducting technical screens |
| **Goals** | Share a coding environment with candidates without requiring software installation; watch the candidate code in real time |
| **Pain Points** | CoderPad is expensive and has limited language support; VS Code Live Share requires the candidate to have VS Code installed; screen-share is awkward |
| **Use Case** | Creates a private room; shares link with candidate; candidate joins as collaborator; Deepa spectates with cursor tracking; runs test cases via Judge0 |
| **Device** | MacBook with Chrome, company VPN |

### Persona 4: Self-Learner

| Attribute | Value |
|---|---|
| **Name** | Rohan Joshi |
| **Role** | Recent graduate learning full-stack development |
| **Goals** | Watch experienced developers build real projects in real time; learn by observing code patterns; ask questions via chat |
| **Pain Points** | YouTube tutorials are pre-recorded and can't be interacted with; Twitch streamers often don't code in a visible/readable way |
| **Use Case** | Browses the discovery feed; joins a public room building a Rust Redis client; watches the code evolve; asks why the author chose `tokio::select!` over manual polling |
| **Device** | Mid-range laptop with Firefox (execution via Judge0, not WebContainers) |

### Persona 5: Professor / TA

| Attribute | Value |
|---|---|
| **Name** | Dr. Suresh Iyer |
| **Role** | Professor teaching OS at IIT Delhi |
| **Goals** | Conduct live coding sessions; have students submit code for review; export AI-generation reports to audit academic integrity |
| **Pain Points** | No platform that combines live coding instruction with student code submissions and AI transparency; manual review of submissions is slow |
| **Use Case** | Creates a college workshop room for "File Systems" lecture; 200 students spectate; creates a timed challenge for the last 30 min; reviews student shadow doc submissions inline |
| **Device** | Desktop with Chrome, projector, 16GB RAM |

---

## 6. User Stories / Use Cases

### Core Collaboration

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-01 | As a developer, I want to create a room (public/private/college) so that I can start a collaborative coding session | P0 | P1 |
| US-02 | As a room owner, I want to invite collaborators via a shareable link so that they can edit the code with me | P0 | P1 |
| US-03 | As a spectator, I want to watch a live coding room in read-only mode so that I can observe without disrupting the flow | P0 | P1 |
| US-04 | As a collaborator, I want to see other users' cursors and presence so that I know who is editing what | P0 | P1 |
| US-05 | As an editor, I want my keystrokes synced to all other editors in real time so that we can code together | P0 | P1 |
| US-06 | As a user, I want to chat with others in a room so that I can discuss the code | P0 | P1 |
| US-07 | As a spectator, I want to send emoji reactions so that I can engage with the coder without typing | P1 | P1 |
| US-08 | As a room owner, I want to control the spectator delay (5–60s) so that I can balance real-time feel with server load | P1 | P1 |
| US-09 | As a spectator, I want to see the spectator delay indicator so that I know the stream is intentionally delayed | P2 | P1 |

### Contribution & Approval

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-10 | As a spectator, I want to request permission to contribute so that I can fix a bug or add a feature | P1 | P2 |
| US-11 | As a room owner, I want to preview a contributor's changes as a diff before accepting so that I can control what enters the codebase | P1 | P2 |
| US-12 | As a contributor, I want to edit in an isolated shadow document so that my changes don't affect the main code until approved | P1 | P2 |
| US-13 | As a room owner, I want to approve or reject a contribution request so that I can manage code quality | P1 | P2 |
| US-14 | As a contributor, I want to be promoted to collaborator after approval so that I can continue editing directly | P2 | P2 |

### Room Management

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-15 | As a room owner, I want to assign roles (owner, collaborator, contributor, spectator, banned) so that I can control access | P0 | P1 |
| US-16 | As a room owner, I want to kick or ban users so that I can maintain a safe environment | P1 | P1 |
| US-17 | As a room owner, I want to set line-range locks so that specific code sections are protected from editing by certain collaborators | P1 | P2 |
| US-18 | As a user, I want to browse the discovery feed (Live Now, Trending, My College, Tutorials) so that I can find interesting rooms | P1 | P3 |
| US-19 | As a user, I want to filter/search rooms by language, tag, or college so that I can find relevant sessions | P2 | P3 |

### Code Execution

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-20 | As a coder, I want to run single-file code (Python, C++, Java, etc.) from the editor and see output so that I can test my code | P0 | P2 |
| US-21 | As a coder, I want to run multi-file JS/TS projects in the browser (WebContainers) so that I can work on full-stack apps without a server | P1 | P4 |
| US-22 | As a user, I want to see execution rate limits clearly so that I don't abuse the system | P2 | P2 |

### AI Features

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-23 | As a coder, I want AI to explain selected code so that I can understand complex logic | P1 | P2 |
| US-24 | As a coder, I want AI to suggest a fix for a bug when I have an error message so that I can resolve issues faster | P1 | P2 |
| US-25 | As a coder, I want ghost text autocomplete (AI suggests completions after I pause typing) so that I can write code faster | P1 | P2 |
| US-26 | As a coder, I want AI to generate unit tests for a selected function so that I can save time on boilerplate | P1 | P2 |
| US-27 | As a Pro user, I want AI to implement code from a comment so that I can generate larger code blocks | P2 | P4 |
| US-28 | As a Pro user, I want AI to perform a security scan on my code so that I can catch OWASP vulnerabilities early | P2 | P4 |
| US-29 | As a user, I want AI-generated code to be visually marked (amber gutter icon + tooltip) so that I know which code came from AI | P1 | P2 |
| US-30 | As a professor, I want to export an AI-generation report per session so that I can audit academic integrity | P2 | P3 |

### College System

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-31 | As a student, I want to verify my college email so that I can join college-specific rooms | P1 | P3 |
| US-32 | As a college admin, I want to register my institution so that students can be verified under our domain | P1 | P3 |
| US-33 | As a verified student, I want to create a college room so that I can code with classmates | P1 | P3 |
| US-34 | As a college admin, I want to manage events (workshops, challenges, hackathons) so that the college community stays engaged | P2 | P3 |
| US-35 | As a student, I want to see the weekly coding leaderboard for my college so that I can compete with peers | P2 | P3 |
| US-36 | As a platform admin, I want to approve/reject pending college registrations so that the registry stays accurate | P2 | P3 |

### Recording & Replay

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-37 | As a user, I want sessions to be automatically recorded so that I can replay them later | P1 | P3 |
| US-38 | As a viewer, I want to scrub through a recorded session timeline so that I can jump to specific moments | P2 | P3 |
| US-39 | As a room owner, I want to publish a recording as a tutorial (Showcase mode) so that others can learn from my session | P2 | P3 |

### GitHub Integration

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-40 | As a developer, I want to import a GitHub repo into a room so that I can work on an existing project | P1 | P4 |
| US-41 | As a developer, I want to see the full file tree of the imported repo (lazy-loaded) so that I can navigate the project | P1 | P4 |
| US-42 | As a Pro user, I want to import private repos so that I can work on proprietary code | P2 | P4 |

### Profile & Portfolio

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-43 | As a user, I want a public profile showing my coding stats, skills, and linked CP accounts so that I can showcase my work | P2 | P3 |
| US-44 | As a user, I want to link my Codeforces/LeetCode/CodeChef handles so that my competitive programming stats appear on my profile | P2 | P3 |
| US-45 | As a user, I want to pin up to 5 portfolio items (rooms, repos, external links) so that I can highlight my best work | P2 | P3 |

### Billing

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-46 | As a user, I want to upgrade to Pro via Stripe checkout so that I can access Pro AI features and private repo import | P2 | P4 |
| US-47 | As a user, I want Pro features to be locked (with upgrade prompt) when I'm on the Free tier so that I know what I'm missing | P2 | P4 |
| US-48 | As a Pro user, I want a 3-day grace period if my payment fails so that I don't lose access immediately | P2 | P4 |

### Auth & Account

| ID | User Story | Priority | Phase |
|---|---|---|---|
| US-49 | As a user, I want to sign in with GitHub or Google OAuth so that I don't need to create yet another password | P0 | P1 |
| US-50 | As a user, I want to delete my account and export my data (GDPR) so that I control my personal information | P1 | P1 |
| US-51 | As an anonymous spectator, I want to watch a public room without signing up so that I can explore the platform before committing | P1 | P1 |

---

## 7. Functional Requirements

Requirements are numbered `FR-{Module}-{NN}`, grouped by module, with acceptance criteria and priority (P0 = must have, P1 = should have, P2 = nice to have).

### 7.1 Authentication Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-AUTH-01 | User can sign in with GitHub OAuth via Clerk | User clicks "Sign in with GitHub" → redirected to GitHub → back to app → authenticated session created | P0 |
| FR-AUTH-02 | User can sign in with Google OAuth via Clerk | Same flow as FR-AUTH-01 but with Google | P0 |
| FR-AUTH-03 | User can sign up / sign in with email and password via Clerk | Clerk-hosted UI handles registration; webhook fires on `user.created` → server upserts row in `users` table | P0 |
| FR-AUTH-04 | Clerk webhook `user.created` triggers upsert into Supabase `users` table | On user creation, `users` row created with `clerk_id`, `email`, `username`, `display_name`; idempotent (handles duplicate webhook delivery) | P0 |
| FR-AUTH-05 | JWT middleware validates Clerk JWTs and attaches user claims to request context | Every authenticated request extracts `sub` from JWT → fetches `tier`, `college_id`, `role` from Redis cache (TTL 5 min) or Supabase on miss → attaches to `req.user` | P0 |
| FR-AUTH-06 | JWT carries only `sub` and `email` claims (no custom claims that can go stale) | Decoded JWT payload contains `{ sub, email, iat, exp }` only; all authz data fetched server-side | P0 |
| FR-AUTH-07 | User can view/update their profile info via `GET /api/v1/auth/me` and `PATCH /api/v1/profile/me` | Authenticated request returns user DB row; PATCH updates specified fields | P1 |
| FR-AUTH-08 | User can delete their account (GDPR) via `DELETE /api/v1/users/me` | Soft-delete: sets `deleted_at`, nullifies ownerships, retains audit logs; user can export data first | P1 |
| FR-AUTH-09 | User can export all personal data via `GET /api/v1/users/me/export` | Returns JSON of all user tables (profile, rooms, messages, notifications, usage) | P1 |
| FR-AUTH-10 | Session token is auto-refreshed before expiry (55-min timer, Clerk tokens expire at 60 min) | Frontend reconnects y-websocket provider with fresh token before expiry; server sends close code 4008 to prompt reconnect | P1 |

### 7.2 Room Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-ROOM-01 | User can create a room with title, description, room_type, language, and tags | `POST /api/v1/rooms` returns room with generated `nanoid`; room_types: `public`, `private`, `college`, `challenge`, `showcase`; validation via Zod schema | P0 |
| FR-ROOM-02 | Room can be retrieved via its nanoid | `GET /api/v1/rooms/:nanoid` returns room metadata including owner info, language, spectator count, is_live status | P0 |
| FR-ROOM-03 | Owner can update room settings (title, description, tags, is_live, room_type) | `PATCH /api/v1/rooms/:nanoid` updates specified fields; only owner can modify | P0 |
| FR-ROOM-04 | Owner can delete/close a room | `DELETE /api/v1/rooms/:nanoid` soft-deletes; `POST /api/v1/rooms/:nanoid/close` ends live session, saves final snapshot | P0 |
| FR-ROOM-05 | User can join a room as spectator | `POST /api/v1/rooms/:nanoid/join` inserts `room_members` row with role `spectator`; anonymous allowed for public rooms | P0 |
| FR-ROOM-06 | User can leave a room | `POST /api/v1/rooms/:nanoid/leave` removes or updates membership | P0 |
| FR-ROOM-07 | Owner can kick/ban members | `POST /api/v1/rooms/:nanoid/kick/:userId` removes member; `POST /api/v1/rooms/:nanoid/ban/:userId` sets role `banned` | P1 |
| FR-ROOM-08 | Owner can assign/change roles per user | `PATCH /api/v1/rooms/:nanoid/roles/:userId` updates role with Zod-enforced valid roles | P1 |
| FR-ROOM-09 | Owner can set line-range locks | `POST /api/v1/rooms/:nanoid/locks` creates lock with `start_line`, `end_line`, `lock_type`, `user_id`; stored in `line_locks` table | P1 |
| FR-ROOM-10 | Owner can remove line-range locks | `DELETE /api/v1/rooms/:nanoid/locks/:lockId` removes specified lock | P1 |
| FR-ROOM-11 | User can generate an invite link for a private room | `POST /api/v1/rooms/:nanoid/invite` creates signed token with 7-day expiry in `room_invites` table; returns URL | P1 |
| FR-ROOM-12 | Invite link validation enforces expiry, max_uses, and revocation | `GET /api/v1/join/:token` validates `expires_at`, `is_revoked`, `use_count < max_uses`; increments `use_count` atomically via RPC | P1 |
| FR-ROOM-13 | Room discovery feed serves public live rooms sorted by trending score | `GET /api/v1/rooms/discover` returns top 20 rooms by score from Redis sorted set (60s refresh); supports `?language=`, `?college_id=`, `?q=` filters | P1 |
| FR-ROOM-14 | Multi-file rooms support VFS with lazy-loaded file tree and per-file YText | `GET /api/v1/rooms/:nanoid/vfs/tree` returns file tree; file contents fetched on-demand when tab is opened; each open file gets a `YText` in the Yjs VFS YMap | P1 |
| FR-ROOM-15 | Spectator count is cached in Redis (INCR/DECR on connect/disconnect) and flushed to DB every 30s | `INCR room:spectators:{roomId}` on connect; `DECR` on disconnect; BullMQ job syncs to `rooms.spectator_count` every 30s | P1 |

### 7.3 Sync Manager (Real-Time Yjs)

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-SYNC-01 | Single WebSocket connection via y-websocket handles Yjs document sync, awareness, and chat | Client connects once to `wss://api.kodepad.dev/ws/room/:nanoid?token=<jwt>`; all real-time communication flows over this connection | P0 |
| FR-SYNC-02 | Collaborators receive Yjs updates immediately (0ms delay) | `sync:update` events broadcast to all collaborators in the room on every keystroke | P0 |
| FR-SYNC-03 | Spectators receive Yjs updates at configurable delay (default 7s) with batch merging | Updates written to Redis Stream `room:buffer:{roomId}`; consumer group reads every 500ms, merges with `Y.mergeUpdates()`, broadcasts to spectator connections | P0 |
| FR-SYNC-04 | Awareness protocol broadcasts cursor positions, user names, colors, and role | `awareness:update` events contain `{ user: { id, name, color, role, avatar }, cursor: { anchor, head } }` | P0 |
| FR-SYNC-05 | Shadow documents are created per contributor (isolated Yjs doc) | When spectator requests to contribute, server creates `yjs:room:{roomId}:shadow:{userId}` as a copy of current main doc state | P1 |
| FR-SYNC-06 | Shadow doc merge applies contributor changes to main doc via `Y.applyUpdate()` | On owner approval, `Y.applyUpdate(mainDoc, Y.encodeStateAsUpdate(shadowDoc))` merges; CRDT guarantees conflict-free merge | P1 |
| FR-SYNC-07 | Yjs snapshots are persisted to Supabase Storage every 60s | BullMQ job calls `Y.encodeStateAsUpdate(ydoc)` and uploads to `yjs-snapshots/{roomId}/{timestamp}.bin`; inserts row in `room_snapshots` | P1 |
| FR-SYNC-08 | Sync Service rejects spectator write attempts at protocol level | In WebSocket message handler, if `role = spectator` and message is `sync:update`, message is silently dropped | P1 |
| FR-SYNC-09 | Yjs document size is capped at 2MB | Server rejects `sync:update` messages that would push doc size beyond 2MB; emits error event to client | P2 |
| FR-SYNC-10 | WebSocket ping/pong detects dead connections (30s ping interval, 10s pong timeout) | `ws` library handles `ping`/`pong`; clients with no pong response within 10s are terminated and cleaned up | P1 |
| FR-SYNC-11 | Anonymous spectator receives ephemeral anonymous ID and read-only access | No JWT → assign `anon_{nanoid(8)}` ID; room type must be `public` or `showcase`; rate-limited to 10 anonymous connections per IP per room | P1 |
| FR-SYNC-12 | Yjs doc state is restored from latest Supabase snapshot on server restart | On `bindState()`, download `yjs-snapshots/{roomId}/latest.bin` and call `Y.applyUpdate(ydoc, buffer)` | P1 |

### 7.4 Execution Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-EXEC-01 | User can submit single-file code for execution in 10 supported languages | `POST /api/v1/execute` with `language_id`, `source_code`, `stdin` → Judge0 evaluates → returns stdout, stderr, time, memory, exit code, status | P0 |
| FR-EXEC-02 | User can poll execution status | `GET /api/v1/execute/:submissionId` returns current Judge0 status (In Queue, Processing, Accepted, Error, etc.) | P0 |
| FR-EXEC-03 | User can list supported languages | `GET /api/v1/execute/languages` returns array of `{ id, name, version }` | P1 |
| FR-EXEC-04 | Execution is rate-limited to 3 submissions per room per 60 seconds | Redis counter `exec:rate:{roomId}` with TTL 60s; 429 response with `Retry-After` header when exceeded | P0 |
| FR-EXEC-05 | Judge0 CE is deployed with auth token enabled on port 2358 (internal) | `AUTHN_TOKEN` set in Judge0 config; nginx proxies `/api/v1/execute` to `localhost:2358`; port 2358 not publicly exposed | P0 |
| FR-EXEC-06 | Judge0 security constraints enforced: 5s CPU, 128MB memory, no network, isolated filesystem | Configured in Judge0 CE defaults; verified via integration test that executes infinite loop (terminates at 5s) | P0 |
| FR-EXEC-07 | Multi-file JS/TS projects delegate to WebContainers (in-browser, no server call) | Frontend detects `is_multi_file && language in ('javascript','typescript')` → boots WebContainer via `@webcontainer/api` → mounts files → runs `npm install` → runs `npm run dev` | P1 |
| FR-EXEC-08 | WebContainers terminal output streamed via xterm.js | `npm install` and `npm run dev` stdout/stderr piped to xterm.js terminal component in the output panel | P1 |

### 7.5 AI Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-AI-01 | User can ask AI to explain selected code; response streamed via SSE | `POST /api/v1/ai/explain` with `code`, `language`, `context` → SSE stream of tokens from Gemini Flash | P1 |
| FR-AI-02 | User can ask AI to fix a bug given code + error; response streamed via SSE | `POST /api/v1/ai/fix` with `code`, `error`, `language` → SSE stream of fix suggestion; NOT marked as AI-generated | P1 |
| FR-AI-03 | User can ask AI to optimize selected code; response streamed via SSE | `POST /api/v1/ai/optimize` with `code`, `language` → SSE stream of optimization suggestions | P1 |
| FR-AI-04 | User can ask AI to generate unit tests for selected function; response streamed via SSE, MARKED as AI-generated | `POST /api/v1/ai/test` → SSE stream of test code; `ai-marker` Yjs attribute applied when inserted; logged to `ai_generation_events` | P1 |
| FR-AI-05 | User can trigger ghost text autocomplete (debounced 2s inactivity) | Client-side debounce: after 2s of no typing, send last 50 lines to `POST /api/v1/ai/complete` → SSE stream of completion shown as ghost text; Tab to accept, Esc to dismiss; MARKED as AI-generated | P1 |
| FR-AI-06 | AI model routing: Groq for ghost text (speed), Gemini Flash for free features, Gemini Pro for Pro features | Groq client initialized with `llama3-70b-8192`; Gemini clients with `gemini-2.0-flash` (free) and `gemini-2.0-pro` (Pro); all model names from environment variables | P0 |
| FR-AI-07 | Free tier rate-limited: 50 req/day/user, 10 req/hour/room | Redis counters reset at midnight UTC; `ai_usage` table logs daily counts; 429 response when exceeded | P0 |
| FR-AI-08 | Ghost text rate-limited: skip if last request < 3s ago | In-memory debounce state per user; no Redis call needed; transparent to user (just doesn't show ghost text) | P1 |
| FR-AI-09 | AI marker stored as Yjs text format attribute on AI-generated code ranges | `ytext.format(startPos, length, { 'ai-marker': { model, feature, userId, timestamp } })` applied after AI text insertion | P1 |
| FR-AI-10 | AI markers are visually indicated: amber gutter icon + subtle line background | Monaco decorations show gutter icon (robot emoji or ⚡) and light amber tint on lines with AI markers; tooltip on hover shows model, timestamp, username | P1 |
| FR-AI-11 | AI markers are logged to `ai_generation_events` table for audit | On marker application, insert row with `room_id`, `user_id`, `model`, `feature`, `char_count`, `was_accepted` | P1 |
| FR-AI-12 | File download includes AI disclosure comment header | When user downloads file, server injects comment header listing AI-generated line ranges and models used | P2 |
| FR-AI-13 | Auto-fallback: Groq 429 → immediate fallback to Gemini Flash; Gemini 429 → 503 to client | Circuit breaker pattern with opossum; client receives Retry-After header on provider-level rate limits | P1 |

### 7.6 Notification Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-NOTIF-01 | Notifications are persisted to Supabase `notifications` table and retrievable via REST | `GET /api/v1/notifications` returns paginated notifications for authenticated user; supports `?is_read=false` filter | P1 |
| FR-NOTIF-02 | Contribute request sends notification to room owner | On request creation, insert notification row with type `notification:contribute_request`; owner gets via next REST poll | P1 |
| FR-NOTIF-03 | Contribution approval/rejection sends notification to contributor | On approval/rejection, insert notification row for target user | P1 |
| FR-NOTIF-04 | Event reminders fire at 24h, 30min, and event start | node-cron scheduled jobs check `college_events.starts_at` and insert notification rows for RSVP'd users | P2 |
| FR-NOTIF-05 | AI usage warning fires at 40/50 daily requests | On each AI request, if `request_count = 40`, insert notification: "You've used 40/50 daily AI requests" | P2 |
| FR-NOTIF-06 | Pro expiry notification fires 3 days before `pro_ends_at` | BullMQ scheduled job checks `users.pro_ends_at` daily; inserts notification for expiring users | P2 |

### 7.7 College Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-COLLEGE-01 | Institution can self-register (Track A) with domain evidence and admin email OTP | `POST /api/v1/colleges/register` creates `colleges` row with `status=pending`; OTP sent to admin email on submitted domain | P1 |
| FR-COLLEGE-02 | Student can request college addition (Track B) and verify via email OTP | `POST /api/v1/colleges/request` creates pending college; OTP sent to student's college email; 5+ students auto-promotes to `community` tier via Postgres trigger | P1 |
| FR-COLLEGE-03 | Platform admin can approve/reject college registration | `POST /api/v1/colleges/:id/approve` and `POST /api/v1/colleges/:id/reject`; rejection includes reason; email sent to submitter | P1 |
| FR-COLLEGE-04 | College admin can issue join codes for students without standard email domains | `POST /api/v1/colleges/:id/issue-code` generates `admin_code` stored in `colleges` table | P2 |
| FR-COLLEGE-05 | Verified student can create college-scoped rooms | If `users.college_verified_at IS NOT NULL`, room creation with `room_type=college` and `college_id` allowed | P1 |
| FR-COLLEGE-06 | College hub page shows live rooms, events, leaderboard, recordings, about | `GET /api/v1/colleges/:id/rooms`, `GET /api/v1/colleges/:id/events`, `GET /api/v1/colleges/:id/leaderboard` feed the hub tabs | P1 |
| FR-COLLEGE-07 | Weekly coding leaderboard tracks coding seconds per user per college | Redis ZSet `leaderboard:{collegeId}:{ISO-week}` incremented via `ZINCRBY` on session end; archived to `leaderboard_history` weekly | P1 |
| FR-COLLEGE-08 | Cross-college challenge rooms can be created with two rooms, one problem, timer | `POST /api/v1/colleges/challenge` creates `college_challenges` row with two linked rooms, start/end times | P2 |
| FR-COLLEGE-09 | College events support RSVP with count sync via Postgres trigger | `event_rsvps` INSERT/DELETE trigger updates `college_events.rsvp_count` atomically | P2 |

### 7.8 GitHub Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-GH-01 | User can authorize GitHub with `public_repo` scope (Free) or `repo` scope (Pro) via separate OAuth flow | Separate OAuth (not Clerk); redirect to GitHub → exchange code for token → encrypt and store in `github_tokens` table | P1 |
| FR-GH-02 | User can list their GitHub repositories | `GET /api/v1/github/repos` returns paginated list from Octokt `repos.listForAuthenticatedUser()` | P1 |
| FR-GH-03 | User can import a repo into a room (fetches file tree, stores metadata) | `POST /api/v1/github/rooms/:nanoid/import` fetches tree via GitHub API, stores `github_repo_url`, `github_repo_branch`, `github_repo_sha` in `rooms` table | P1 |
| FR-GH-04 | File tree is fetched as metadata only; file content is lazy-loaded on tab open | `GET /api/v1/github/repos/:owner/:repo/tree` returns file tree paths and types; `GET /api/v1/github/repos/:owner/:repo/file?path=` fetches content only when requested | P1 |
| FR-GH-05 | Secret/blocked filenames are filtered before syncing to Yjs | Blocklist: `.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa`, `*.p12`, `secrets.*`; matched server-side before VFS population | P0 |
| FR-GH-06 | File tree responses cached in Redis with 5-min TTL to stay within GitHub's 5000 req/hr limit | `cache:github:tree:{owner}:{repo}:{ref}` with TTL 300s; cache miss triggers API call | P1 |
| FR-GH-07 | GitHub tokens stored AES-256 encrypted with key versioning | `encryptToken()` uses `ENCRYPTION_KEY_V{version}`; `key_version` column in `github_tokens` allows rotation; `github_tokens` has no user-level RLS SELECT | P0 |

### 7.9 Recording & Replay

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-REC-01 | Public rooms are automatically recorded (Yjs snapshots + event log) | BullMQ job snapshots `Y.encodeStateAsUpdate(ydoc)` every 60s to Supabase Storage; all Yjs updates logged to `room_events` table with timestamps | P1 |
| FR-REC-02 | User can list recordings for a room | `GET /api/v1/recordings/:roomId` returns snapshot list with timestamps | P2 |
| FR-REC-03 | User can replay a session at any point in time via snapshot + event replay | `GET /api/v1/recordings/:id/replay?t=<timestamp>` returns nearest snapshot URL + events after snapshot up to time T; frontend applies events to reconstruct state | P2 |
| FR-REC-04 | Owner can publish a recording as a tutorial (room becomes `showcase` type) | `POST /api/v1/recordings/:roomId/publish` sets `room_type=showcase` and `room_snapshots.is_published=true` | P2 |
| FR-REC-05 | Reaction spike highlights shown on replay timeline | Post-room-close query: 10-second windows with > 5 reactions → `highlight_timestamps` array stored in `room_snapshots` | P2 |

### 7.10 Billing Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-BILL-01 | User can create a Stripe checkout session for Pro Monthly or Pro Annual | `POST /api/v1/billing/checkout` with `price_id` → returns Stripe Checkout URL; redirect user to Stripe | P2 |
| FR-BILL-02 | User can manage subscription via Stripe Customer Portal | `POST /api/v1/billing/portal` creates portal session URL | P2 |
| FR-BILL-03 | Stripe webhook updates `users.tier` on `checkout.session.completed`, `customer.subscription.deleted`, `invoice.paid` | `POST /api/v1/billing/webhook` (raw body, signature-verified) processes events; idempotency check prevents double-processing | P2 |
| FR-BILL-04 | 3-day grace period on failed payment before downgrade to Free | `customer.subscription.updated` with `past_due` status sets warning; `customer.subscription.deleted` after 3 days triggers downgrade | P2 |
| FR-BILL-05 | User tier cached in Redis (1hr TTL) for quick authz checks | On webhook, invalidate `cache:user:{userId}:tier`; subsequent request fetches from DB and re-caches | P2 |
| FR-BILL-06 | Pro features show lock icon for Free users; click opens upgrade modal | Frontend checks `user.tier` from TanStack Query cache; renders 🔒 overlay on Pro-only UI elements | P2 |

### 7.11 Profile Module

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-PROF-01 | Public profile page shows user info, skills, CP stats, portfolio, Kodepad activity | `GET /api/v1/profile/:username` returns aggregated profile data from `users`, `user_platform_stats`, `portfolio_items`, `user_skills` tables | P2 |
| FR-PROF-02 | User can link CP platform handles (Codeforces, LeetCode, CodeChef, AtCoder) | `POST /api/v1/profile/me/platforms/link` stores handle in `user_platform_stats`; stats fetched via background refresh | P2 |
| FR-PROF-03 | CP platform stats auto-refresh every 24h via BullMQ repeatable job | BullMQ job iterates users with linked handles, fetches from each platform API, updates `user_platform_stats` | P2 |
| FR-PROF-04 | User can manually refresh CP stats (1/hr rate limit) | `POST /api/v1/profile/me/platforms/refresh` checks Redis rate key `refresh:cp:{userId}` (TTL 3600s) before fetching | P2 |
| FR-PROF-05 | User can set up to 5 skills from predefined taxonomy | `PATCH /api/v1/profile/me` with `skills` array; stored in `user_skills` table; capped at 5 | P2 |
| FR-PROF-06 | User can pin up to 5 portfolio items (rooms, GitHub repos, external links) | `POST /api/v1/profile/me/portfolio` creates `portfolio_items` row with `type`, `title`, `url`, `sort_order` | P2 |

### 7.12 Frontend

| ID | Description | Acceptance Criteria | Priority |
|---|---|---|---|
| FR-FE-01 | Monaco Editor mounts in the browser with dynamic import (SSR disabled) | `next/dynamic` with `{ ssr: false }` for `@monaco-editor/react`; loading skeleton shown while hydrating | P0 |
| FR-FE-02 | Yjs binding connects Monaco to Yjs document via y-monaco | `MonacoBinding(ytext, model, [editor], awareness)` on mount | P0 |
| FR-FE-03 | Role-based editor constraints: OWNER/COLLABORATOR can edit; SPECTATOR read-only; CONTRIBUTOR edits shadow doc | Editor `readOnly` property set based on role from room store; shadow doc uses separate Yjs document | P0 |
| FR-FE-04 | Remote user cursors rendered from Yjs awareness data | Awareness change handler updates cursor decorations; each remote cursor shows username label and color | P0 |
| FR-FE-05 | Chat sidebar displays messages in Discord-style compact format | Messages list: `[avatar 24px] username timestamp\n message text`; no bubbles; timestamp on hover; sent via POST + received via awareness | P1 |
| FR-FE-06 | DiffViewer shows side-by-side diff of shadow doc vs main doc | Left panel: main doc; Right panel: shadow doc; green additions, red deletions; APPROVE and REJECT buttons | P1 |
| FR-FE-07 | Ghost text shows AI completion as inline grey text; Tab to accept, Esc to dismiss | Monaco editor inline suggestion widget; debounced 2s after last keystroke triggers AI complete endpoint | P1 |
| FR-FE-08 | Room discovery feed renders room cards with live indicator, spectator count, language, tags | `GET /api/v1/rooms/discover` → RoomCard component per room; tabs for Live Now, Trending, My College, Tutorials, Challenges | P1 |
| FR-FE-09 | Emoji reactions float upward from bottom of screen with CSS animation | ReactionOverlay component; emoji sent via awareness; CSS keyframe animation: translateY(-200px) + fadeOut over 2s | P2 |
| FR-FE-10 | AI-generated code lines show amber gutter icon with hover tooltip | Monaco `deltaDecorations()` applied when Yjs `ai-marker` attribute detected; tooltip via CSS `::after` on gutter element | P1 |
| FR-FE-11 | COOP/COEP headers applied ONLY to `/room/*` routes via middleware (not globally) | Next.js `middleware.ts` checks `pathname.startsWith('/room/')` before adding COOP/COEP; prevents Clerk OAuth popup breakage | P0 |
| FR-FE-12 | WebContainers boot, mount VFS files, run npm install and dev server | `@webcontainer/api` boot sequence: `WebContainer.boot()` → `mount(vfsFiles)` → `spawn('npm', ['install'])` → `spawn('npm', ['run', devScript])` → stream output to xterm.js | P1 |
| FR-FE-13 | Replay player provides timeline scrubber and playback controls | Custom component with range input (timeline), play/pause button, speed selector (0.5x, 1x, 2x); loads snapshot + events from API | P2 |

---

## 8. Non-Functional Requirements

### 8.1 Performance

| ID | Requirement | Target | Priority |
|---|---|---|---|
| NFR-PERF-01 | Yjs sync latency for collaborators | < 50ms p95 | P0 |
| NFR-PERF-02 | AI response TTFT (time to first token) | < 300ms for ghost text, < 1s for AI features | P1 |
| NFR-PERF-03 | Spectator broadcast latency (at 7s configured delay) | Within ±500ms of target delay | P1 |
| NFR-PERF-04 | Judge0 execution time (cold start) | < 5s for first execution after idle period; < 3s average for warm executions | P1 |
| NFR-PERF-05 | Page load Largest Contentful Paint (LCP) | < 1.5s | P1 |
| NFR-PERF-06 | Discovery feed response time | < 200ms (served from Redis cache) | P1 |
| NFR-PERF-07 | Supabase DB query p95 | < 20ms (indexed queries only) | P1 |
| NFR-PERF-08 | Yjs document size cap | 2MB per room (reject updates beyond ceiling) | P2 |
| NFR-PERF-09 | Concurrent WebSocket connections per PM2 instance | 10,000 | P2 |
| NFR-PERF-10 | Monaco editor cold start (from page load to editable) | < 3s on modern hardware | P1 |

### 8.2 Scalability

| ID | Requirement | Target | Priority |
|---|---|---|---|
| NFR-SCALE-01 | Spectators per room | 500 (soft limit, configurable per room) | P1 |
| NFR-SCALE-02 | Concurrent rooms (all instances) | 1,000 | P1 |
| NFR-SCALE-03 | Concurrent collaborators per room | 10 (hard CRDT limit) | P1 |
| NFR-SCALE-04 | Authentication (Clerk free tier) | 10,000 monthly active users | P0 |
| NFR-SCALE-05 | Database (Supabase free tier) | 500MB DB, 1GB storage | P0 |
| NFR-SCALE-06 | Redis memory | 512MB cap on 4GB Droplet; LRU eviction | P1 |
| NFR-SCALE-07 | GitHub API rate limit (authenticated) | 5,000 req/hr | P1 |
| NFR-SCALE-08 | Add PM2 instances to scale horizontally | Any new instance subscribes to Redis pub/sub channels for Yjs sync | P2 |

### 8.3 Security

| ID | Requirement | Target | Priority |
|---|---|---|---|
| NFR-SEC-01 | JWT validated on every WebSocket connection (not per-message) | Clerk JWKS with 15-min in-memory cache | P0 |
| NFR-SEC-02 | Spectator write attempts silently dropped at WebSocket protocol level | Role check before message dispatch; no error emitted (prevents probing) | P0 |
| NFR-SEC-03 | Judge0 instances: no network, 5s CPU, 128MB memory, isolated filesystem | Configured in Judge0 CE defaults | P0 |
| NFR-SEC-04 | VFS path traversal prevention: validate path against regex + imported file tree | `path` param must match `/^[\w\-./]+$/` and not contain `..` and exist in imported tree | P0 |
| NFR-SEC-05 | Chat messages HTML-escaped server-side via Zod transform | `<` → `&lt;`, `>` → `&gt;` in Zod schema transform | P0 |
| NFR-SEC-06 | Stripe webhook signature verified via `stripe.webhooks.constructEvent()` | Route uses `express.raw()` body parser; timestamp + signature validated | P0 |
| FNR-SEC-07 | GitHub tokens encrypted with AES-256 and key versioning; no user-level Supabase RLS SELECT on `github_tokens` | `AES-256-CBC` with random IV per token; `key_version` column allows rotation | P0 |
| NFR-SEC-08 | OTP brute force protection: max 5 attempts per OTP, max 3 requests/email/hr, OTP TTL 10 min | Redis counters with TTL; 429 response on violation | P1 |
| NFR-SEC-09 | Supabase Storage buckets `yjs-snapshots` and `recordings` are private; access via signed URLs (1hr expiry) | Bucket set `public = false`; RLS policy for room members; signed URLs via `createSignedUrl()` | P0 |
| NFR-SEC-10 | Rate limiting at 4 layers: Cloudflare (1000 req/min/IP), nginx (60 req/min/IP), Express-Redis (per user), AI-specific (10 req/min) | Each layer configured independently; Redis store for distributed rate limiting across PM2 instances | P1 |
| NFR-SEC-11 | Audit logging for all sensitive operations (room creation, college verification, billing changes) | `audit_logs` table append-only; no user-level SELECT/UPDATE/DELETE RLS | P1 |

### 8.4 Reliability

| ID | Requirement | Target | Priority |
|---|---|---|---|
| NFR-REL-01 | Yjs document state survives server crash via periodic snapshots to Supabase Storage | 60s snapshot interval; max 60s data loss on crash (acceptable for MVP) | P1 |
| NFR-REL-02 | Spectator buffer survives server restart via Redis Streams durability | Stream consumer group with auto-ack; unprocessed messages survive restart | P1 |
| NFR-REL-03 | WebSocket reconnection with exponential backoff: 1s, 2s, 4s, 8s, 16s, 30s (capped) | Client-side reconnection in y-websocket provider; Yjs auto-resyncs from last state vector on reconnect | P1 |
| NFR-REL-04 | Circuit breakers on all external API calls (Gemini, Groq, GitHub, Judge0, Stripe) | opossum with configurable thresholds: 5 failures in 30s → open circuit; 60s cooldown → half-open → test → close | P1 |
| NFR-REL-05 | Zero-downtime deployment via PM2 graceful reload | PM2 signals SIGINT to old instance → finishes in-flight requests (30s timeout) → starts new instance; nginx routes to living instance during transition | P1 |
| NFR-REL-06 | Supabase free tier keepalive (5-day cron ping) | BullMQ job `supabase-ping` runs every 5 days: `SELECT id FROM colleges LIMIT 1` | P1 |
| NFR-REL-07 | Weekly DB backup (pg_dump) to private GitHub repo | Cron job Sunday 02:00; gzip compressed; committed to private backup repo | P2 |
| NFR-REL-08 | Disk space monitoring + alert at 80% usage | Cron job hourly checks `df /`; alerts via UptimeRobot + Sentry | P1 |

### 8.5 Maintainability

| ID | Requirement | Target | Priority |
|---|---|---|---|
| NFR-MAINT-01 | All API inputs validated via Zod schemas shared between frontend and server via `packages/types` | Zod schemas in `packages/` imported by both `apps/frontend` and `apps/server` | P0 |
| NFR-MAINT-02 | All API responses use standardized error format: `{ error: { code, message, details? }, requestId }` | Error handling middleware enforces format; `requestId` from nginx `X-Request-ID` header | P0 |
| NFR-MAINT-03 | All secrets managed via Doppler; no `.env` files on server | Doppler CLI injects env vars at runtime; `doppler run -- pm2 start ecosystem.config.js` | P1 |
| NFR-MAINT-04 | Supabase migrations numbered and idempotent; seed data in `seed.sql` | `supabase/migrations/001_initial_schema.sql`, `002_...`, etc.; `pnpm db:migrate` runs all | P0 |
| NFR-MAINT-05 | PM2 logs rotated daily with 7-day retention | logrotate config for `/root/.pm2/logs/*.log` | P1 |
| NFR-MAINT-06 | Structured JSON logging via pino with `traceId` for cross-service correlation | Every log line includes `{ level, service, traceId, event }` | P1 |
| NFR-MAINT-07 | AI model names configurable via environment variables (no hardcoded model strings) | `GEMINI_FREE_MODEL`, `GEMINI_PRO_MODEL`, `GROQ_MODEL` env vars | P1 |

### 8.6 Accessibility

| ID | Requirement | Target | Priority |
|---|---|---|---|
| NFR-A11Y-01 | Standard browser focus rings on all interactive elements | Not disabled via CSS; visible focus indication | P1 |
| NFR-A11Y-02 | Semantic HTML structure with proper heading hierarchy and ARIA labels | Heading levels follow document outline; landmarks for nav, main, complementary | P2 |
| NFR-A11Y-03 | Color contrast ratios meet WCAG AA standard (4.5:1 for text, 3:1 for large text) | Color palette specified in spec meets these ratios against `#0d1117` background | P1 |
| NFR-A11Y-04 | Editor works with keyboard navigation (no mouse-dependent operations for core editing) | Monaco editor is keyboard-accessible by default; run code via Cmd/Ctrl+Enter | P1 |

---

## 9. Technical Architecture Overview

### 9.1 System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                     CLIENT (Browser)                          │
│  Next.js 14 | Monaco | Yjs | y-websocket | WebContainers    │
│  Zustand | TanStack Query | shadcn/ui                       │
└──────────────────────────┬──────────────────────────────────┘
                           │ HTTPS / WSS
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              nginx (DigitalOcean Droplet)                     │
│  SSL termination | Rate limiting | Route mapping             │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼ :3000 / :3002
┌─────────────────────────────────────────────────────────────┐
│               KODEPAD SERVER (Node.js monolith)               │
│  Express.js + y-websocket + BullMQ (2× PM2 instances)       │
│                                                               │
│  ┌─────────┐ ┌──────────┐ ┌───────┐ ┌──────┐ ┌──────────┐  │
│  │ Auth    │ │ Rooms    │ │ Sync  │ │ AI   │ │ Execution│  │
│  │ Module  │ │ Module   │ │ Mgr   │ │Mod   │ │ Module   │  │
│  └─────────┘ └──────────┘ └───────┘ └──────┘ └──────────┘  │
│  ┌────────┐ ┌─────────┐ ┌────────┐ ┌────────┐ ┌─────────┐  │
│  │College │ │ GitHub  │ │Billing │ │Profile │ │Notify   │  │
│  │Module  │ │ Module  │ │Module  │ │Module  │ │Module   │  │
│  └────────┘ └─────────┘ └────────┘ └────────┘ └─────────┘  │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │            BullMQ Workers (in-process)                   │  │
│  │  Snapshots | Emails | Cleanup | CP Stats | Notifications│  │
│  └─────────────────────────────────────────────────────────┘  │
└────────────┬────────────────────┬────────────────────┬───────┘
             │                    │                    │
             ▼                    ▼                    ▼
      ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
      │  Supabase    │   │   Redis 7    │   │  Judge0 CE   │
      │  PostgreSQL │   │  pub/sub     │   │  (Docker)    │
      │  Storage     │   │  streams     │   │  :2358       │
      │  Auth        │   │  cache       │   └──────────────┘
      └──────────────┘   │  queues      │
                          └──────┬───────┘
                                 │
                          External APIs:
                          Gemini | Groq | GitHub | Stripe | Resend | CF/LC/CC

```

### 9.2 Tech Stack

**Frontend (hosted on Vercel):**

| Layer | Technology |
|---|---|
| Framework | Next.js 14 (App Router) |
| Language | TypeScript 5.x |
| Styling | Tailwind CSS 3.x |
| UI Components | shadcn/ui (Radix primitives) |
| Icons | Lucide Icons |
| Code Editor | Monaco Editor (`@monaco-editor/react`, dynamic import) |
| Real-Time | y-websocket (Yjs provider) |
| Yjs Bindings | y-monaco, Yjs |
| State (client) | Zustand |
| State (server) | TanStack Query v5 |
| Auth Client | `@clerk/nextjs` |
| Payments Client | `@stripe/react-stripe-js` |
| Terminal | xterm.js (for WebContainers output) |
| Browser Runtime | `@webcontainer/api` |
| Validation | Zod (schemas shared with server via `packages/types`) |
| In-Browser Terminal | xterm.js |
| HTTP | Native `fetch` |

**Backend (hosted on DigitalOcean Droplet):**

| Layer | Technology |
|---|---|
| Runtime | Node.js 20 LTS |
| Language | TypeScript 5.x |
| HTTP Framework | Express.js |
| WebSocket | `ws` library (via y-websocket) |
| Auth Middleware | `jose` (JWKS-based Clerk JWT verification) |
| Job Queue | BullMQ (Redis-backed) |
| Circuit Breaker | opossum |
| Logging | pino (structured JSON) |
| Validation | Zod (shared package) |
| Encryption | Node.js `crypto` (AES-256-CBC) |
| Process Manager | PM2 |

**Data Layer:**

| Component | Technology |
|---|---|
| Primary Database | Supabase (PostgreSQL 15 managed) |
| Database Client | `@supabase/supabase-js` |
| In-Memory Cache | Redis 7 (self-hosted on Droplet via systemd) |
| Redis Client | ioredis (`enableAutoPipelining: true`) |
| Pub/Sub Channels | Redis (room: updates, awareness, events) |
| Streams | Redis Streams (spectator buffer durability) |
| Object Storage | Supabase Storage (Yjs snapshots, recordings, avatars, logos) |
| File Upload Parsing | multer (Express middleware) |

**AI & Execution:**

| Component | Technology |
|---|---|
| AI (free tier) | Google Gemini 2.0 Flash (`@google/generative-ai`) |
| AI (Pro tier) | Google Gemini 2.0 Pro (`@google/generative-ai`) |
| AI (ghost text) | Groq llama3-70b-8192 (`groq-sdk`) |
| Code Execution | Judge0 CE (self-hosted Docker Compose) |
| Browser Execution | WebContainers (`@webcontainer/api`) |

**Infrastructure:**

| Component | Technology |
|---|---|
| Frontend Host | Vercel (free hobby plan) |
| Backend Host | DigitalOcean Droplet (4GB/2vCPU, Bangalore, Ubuntu 24.04) |
| API Gateway | nginx (SSL, rate limiting, upstream load balancing) |
| SSL | Let's Encrypt via Certbot |
| DNS + CDN + DDoS | Cloudflare (free tier, proxied) |
| Email | Resend (free tier: 3k/month) |
| Error Monitoring | Sentry (GitHub Student Pack) |
| Secrets Management | Doppler (GitHub Student Pack) |
| Authentication | Clerk (free tier: 10k MAU) |
| Payments | Stripe (2.9% + 30¢/txn, $1000 fee waiver via Student Pack) |
| CI/CD | GitHub Actions |

### 9.3 Data Model Summary

The schema consists of 40 tables. Core entity groups:

```
Users (+Roles, Skills, Portfolio, PlatformStats) ←→ Rooms (+Members, Locks, Invites)
  ↓                              ↓
Colleges (+Events, RSVPs,      Recordings (+Snapshots, RoomEvents)
  Challenges, Teams)             ↓
                                AI_Usage, AI_Generation_Events
                                Messages, Reactions, Notifications
                                GitHub_Tokens, Audit_Logs, File_Uploads
```

Key design decisions:
- `users.clerk_id` is the only Clerk-specific column; all business logic references `users.id` (UUID)
- `rooms.spectator_count` is a DB cache of Redis `INCR/DECR` value; never written directly (prevents lost updates)
- `room_events` is partitioned by month (`PARTITION BY RANGE (recorded_at)`) for archival and query performance
- `leaderboard_history` snapshot approach avoids recomputing historical rankings
- All notification writes go through a single `notifications` table with `type` discriminator

### 9.4 External Integrations

| Integration | Protocol | Rate Limit | Circuit Breaker |
|---|---|---|---|
| Clerk | REST (JWKS fetch) + Webhook | 10 requests/sec | No (Clerk is reliable) |
| Google Gemini (Flash + Pro) | gRPC via `@google/generative-ai` | Gemini Pro plan quotas | Yes (opossum) |
| Groq (ghost text) | REST via `groq-sdk` | ~14,400 req/day (free tier) | Yes (auto-fallback to Gemini) |
| GitHub REST API | REST via Octokit | 5,000 req/hr (authenticated) | Yes |
| Judge0 CE | Internal REST (port 2358) | No external limit; self-hosted | Yes |
| Stripe | REST + Webhook | Standard API rate limits | Yes |
| Resend | REST API | 3,000 emails/month (free tier) | No (low volume, simple retry) |
| Codeforces | Public REST | Unofficial, generous | No |
| LeetCode | Public GraphQL | Unofficial | No |
| CodeChef | Unofficial REST | Unofficial | No |
| AtCoder | Public JSON | Unofficial | No |

---

## 10. API / Interface Specifications

### 10.1 API Versioning and Base URL

- All API endpoints are prefixed with `/api/v1/`
- Base URL (production): `https://api.kodepad.dev/api/v1/`
- Base URL (development): `http://localhost:3000/api/v1/`
- Deprecation headers added when v2 introduced:
  - `Deprecation: true`
  - `Sunset: Sat, 01 Mar 2026 00:00:00 GMT`
  - `Link: <https://api.kodepad.dev/api/v2/rooms>; rel="successor-version"`

### 10.2 Standard Request/Response Shapes

**Standard Paginated Response:**
```typescript
interface PaginatedResponse<T> {
  data: T[]
  pagination: {
    cursor_next: string | null
    cursor_prev: string | null
    has_more: boolean
  }
}
```

**Standard Error Response:**
```typescript
interface ApiError {
  error: {
    code: string     // machine-readable e.g. "ROOM_NOT_FOUND"
    message: string  // human-readable, safe for UI
    details?: unknown
  }
  requestId: string  // UUID from nginx X-Request-ID
}
```

**HTTP Status → Error Code Mapping:**

| Status | Error Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_INPUT` |
| 401 | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `TOKEN_INVALID` |
| 402 | `PRO_REQUIRED` |
| 403 | `FORBIDDEN`, `INSUFFICIENT_ROLE`, `INSUFFICIENT_SCOPE` |
| 404 | `ROOM_NOT_FOUND`, `USER_NOT_FOUND`, `FILE_NOT_FOUND`, `REPO_NOT_FOUND` |
| 409 | `ROOM_ALREADY_EXISTS`, `DUPLICATE_REQUEST` |
| 422 | `COLLEGE_NOT_VERIFIED`, `SHADOW_DOC_EXPIRED`, `REPO_TOO_LARGE` |
| 429 | `RATE_LIMIT_EXCEEDED`, `AI_DAILY_LIMIT_REACHED`, `EXEC_RATE_LIMIT` |
| 503 | `JUDGE0_UNAVAILABLE`, `UPSTREAM_UNAVAILABLE` |

### 10.3 WebSocket Protocol

- Single WebSocket endpoint: `wss://api.kodepad.dev/ws/room/:roomId?token=<jwt>`
- Binary messages: Yjs sync updates (lib0 encoding)
- JSON messages: awareness (cursor, presence), events (chat, reactions, notifications)
- Underlying library: `y-websocket` using the `ws` package

### 10.4 SSE Streaming

AI endpoints return Server-Sent Events for token-by-token streaming:

```
POST /api/v1/ai/explain
Headers:
  Content-Type: application/json
  Accept: text/event-stream

Response:
  HTTP/1.1 200 OK
  Content-Type: text/event-stream
  Cache-Control: no-cache
  X-Accel-Buffering: no

  data: {"token": "This "}
  data: {"token": "function "}
  data: {"token": "implements "}
  data: {"token": "binary "}
  data: {"token": "search."}
  data: [DONE]
```

### 10.5 Cursor-Based Pagination

**Query parameters:**
- `?limit=20` — items per page (default 20, max 50)
- `?cursor=<token>` — HMAC-signed cursor from previous response
- `?direction=next` — 'next' (default) or 'prev'

**Cursor encoding:** HMAC-SHA256 signed payload prevents tampering.

---

## 11. UX / UI Requirements

### 11.1 Design Principles

- **"The code is the star — the UI is the frame"**
- No gradient backgrounds, glassmorphism, neon effects, or bounce animations
- GitHub Dark-inspired color palette: `#0d1117` background, `#2f81f7` single accent
- All transitions are functional only (150ms sidebar collapse, 200ms toast fade)
- Skeleton loading (pulse once, then stop) instead of animated spinners
- Icons: Lucide Icons (consistent, MIT license)

### 11.2 Layout

**Room Page:**
```
┌──────────────────────────────────────────────────────────┐
│ [Logo] room-title [lang] [●LIVE 47] [Run ▶] [Share]    │ 48px top bar
├────────┬────────────────────────────┬────────────────────┤
│ File   │      Monaco Editor         │ Chat / AI Sidebar  │
│ Tree   │                            │                    │
│ 200px  │       flex: 1              │     280px          │
├────────┴────────────────────────────┤                    │
│ Output / Terminal (collapsible)     │                    │
│ 200px                               │                    │
├─────────────────────────────────────┴────────────────────┤
│ [Python 3.11] [Ln 47, Col 12] [UTF-8] [CRDT ●]         │ 24px status bar
└──────────────────────────────────────────────────────────┘
```

**Mobile (< 768px):** Hide file tree and chat sidebars; access via slide-in drawers; editor full width; output as slide-up drawer

### 11.3 Component Hierarchy

```
RoomPage
├── TopBar (logo, room title, language badge, LIVE indicator, run button, share)
├── MainArea
│   ├── FileTree (collapsible sidebar, 200px)
│   ├── EditorArea (flex: 1)
│   │   ├── TabBar (open file tabs, 10 max LRU)
│   │   └── MonacoEditor (with Yjs binding, role gating, cursor overlays)
│   └── SidePanel (280px, toggles between Chat and AI Assistant)
├── OutputPanel (collapsible bottom, 200px)
│   ├── Terminal (xterm.js for WebContainers)
│   └── Execution Results (stdout, stderr, time, memory)
└── StatusBar (language, cursor position, encoding, Yjs status)
```

### 11.4 Key Interaction Design

| Element | Behavior |
|---|---|
| **Run button** | Green (`#238636`), changes to "Running..." spinner during execution |
| **LIVE badge** | Red dot (`#f85149`) + "LIVE" text; no pulse animation |
| **Spectator delay indicator** | "~7s delay" text below LIVE badge; tooltip on hover |
| **AI gutter icon** | Amber robot/⚡ icon on AI-generated lines; tooltip: model + timestamp + user |
| **Locked lines** | Red gutter indicator; toast "Section locked by room owner" on edit attempt |
| **Ghost text** | Gray italic inline text after cursor; Tab accepts, Esc dismisses |
| **Chat messages** | Discord-style: avatar + username + timestamp on hover; no bubbles |
| **Emoji reactions** | Float upward animation (CSS keyframe); sent via socket event |
| **Contributor request** | Non-intrusive toast in bottom-right: "{name} wants to contribute" |
| **Approval/rejection** | Toast + notification badge in sidebar |
| **Pro feature overlay** | 🔒 lock icon on Pro-only UI for Free users; click → upgrade modal |

### 11.5 Responsive Breakpoints

| Breakpoint | Layout |
|---|---|
| > 1024px (desktop) | Full 3-column: file tree + editor + sidebar |
| 768–1024px (tablet) | 2-column: editor + sidebar (file tree in drawer) |
| < 768px (mobile) | Editor only; everything else in drawers |

---

## 12. Edge Cases & Error Handling

### 12.1 WebSocket / Sync

| Edge Case | Handling | FR Reference |
|---|---|---|
| Client loses internet without CLOSE frame | Server-side ping/pong detects dead connection after 10s; kills goroutine/connection | FR-SYNC-10 |
| JWT expires mid-session (>1hr coding) | Frontend reconnects with fresh token at 55 min; server sends 4008 close code | FR-AUTH-10 |
| Yjs update > 1MB | Rejected at server level; error event emitted to sender | FR-SYNC-09 |
| Spectator attempts to send Yjs update | Silently dropped at protocol level (no error to prevent probing) | FR-SYNC-08 |
| Multiple concurrent updates to same Yjs doc | CRDT handles commutatively; no conflicts possible | ADR-001 |
| Server crash / restart | Yjs doc restored from latest Supabase snapshot; max 60s data loss | FR-SYNC-12 |
| Browser tab closes during contribution | Shadow doc preserved in Redis (30-min TTL); contributor can resume | FR-SYNC-05 |

### 12.2 AI

| Edge Case | Handling | FR Reference |
|---|---|---|
| Groq rate limited (429) | Auto-fallback to Gemini Flash after 1 retry | FR-AI-13 |
| Gemini rate limited (429) | Return 503 with Retry-After header | FR-AI-13 |
| AI stream interrupted mid-response | Client detects SSE `error` event; shows "Response interrupted" message | Error Section |
| User hits 50/day free limit | Return 429 `AI_DAILY_LIMIT_REACHED`; notification at 40/50 | FR-AI-07 |
| Ghost text debounce while response pending | Cancel inflight request if user resumes typing within debounce window | FR-AI-05 |
| AI hallucinates code with security issues | System prompt instructs AI to avoid dangerous patterns; user is responsible for review | FR-AI-09 |

### 12.3 Code Execution

| Edge Case | Handling | FR Reference |
|---|---|---|
| Judge0 cold start (first run) | Accept 5-10s initial delay; show "Compiling..." status | FR-EXEC-04 |
| Infinite loop in user code | 5s CPU timeout enforced by Judge0; returns TLE status | FR-EXEC-06 |
| Memory exhaustion in sandbox | 128MB memory limit enforced by Judge0 | FR-EXEC-06 |
| Network access attempt from sandbox | Disabled at Docker level | FR-EXEC-06 |
| Judge0 service down | Return 503 `JUDGE0_UNAVAILABLE`; circuit breaker opens after 3 failures | FR-EXEC-04 |

### 12.4 Room / Invitations

| Edge Case | Handling | FR Reference |
|---|---|---|
| Nanoid collision on room creation | Retry up to 3 times with different nanoid; detect unique violation (Postgres error 23505) | FR-ROOM-01 |
| Invite link expired | Return 404 with `INVITE_INVALID` error code; show "This invite link has expired" | FR-ROOM-12 |
| Invite link exhausted (max_uses reached) | Return 410 with `INVITE_EXHAUSTED` | FR-ROOM-12 |
| Room at capacity (500 spectators) | Return 429 `ROOM_AT_CAPACITY` | NFR-SCALE-01 |
| Owner closes room while contributors active | Shadow docs preserved; contributors notified; room becomes archived | FR-ROOM-04 |
| Deleted rooms referenced by URL | Row soft-deleted (deleted_at set); return 404 `ROOM_NOT_FOUND` | FR-ROOM-04 |

### 12.5 College Verification

| Edge Case | Handling | FR Reference |
|---|---|---|
| OTP brute force attempt | Max 5 attempts per OTP; after 5 failures, OTP invalidated and 10-min cooldown | NFR-SEC-08 |
| Same email domain submitted by multiple students | Postgres trigger auto-promotes to `community` at 5 verified students | FR-COLLEGE-02 |
| Student changes college | Requires re-verification; previous college stats preserved | — |
| Admin rejects college registration | Row kept with `rejection_reason`; submitter notified; can re-submit with corrections | FR-COLLEGE-03 |

### 12.6 GitHub Integration

| Edge Case | Handling | FR Reference |
|---|---|---|
| GitHub API rate limited (403) | Serve from Redis cache (5-min TTL); if cache miss, return 429 with rate limit reset time | FR-GH-06 |
| Token revoked by user on GitHub | On next API 401 response, invalidate cached token and prompt re-authorization | FR-GH-07 |
| Repo has > 500 files | Tree shows first 500; additional files paginated via GitHub API | FR-GH-03 |
| Binary file selected (image, PDF, .exe) | Show "Binary file — cannot edit" placeholder | FR-GH-04 |
| File > 1MB selected | Show "File too large to edit in browser — view on GitHub ↗" | FR-GH-04 |
| Path traversal attempt: `../../etc/passwd` | Rejected by regex validation and cross-check against imported file tree | FR-GH-05 |

### 12.7 General

| Edge Case | Handling | FR Reference |
|---|---|---|
| Rate limit exceeded on any endpoint | 429 with `Retry-After` header; countdown shown in UI | NFR-SEC-10 |
| Stripe webhook replayed | Signature verification fails after Stripe's 5-min tolerance window; idempotency check prevents double-processing | NFR-SEC-06 |
| User account deleted | Soft-delete with `deleted_at`; rooms re-assigned or orphaned; audit logs preserved | FR-AUTH-08 |
| Database connection pool exhaustion | pgBouncer in transaction mode (port 6543); connections returned to pool after each transaction | Architecture |
| Supabase free tier pause (7 days inactivity) | BullMQ keepalive job pings DB every 5 days | NFR-REL-06 |
| Encryption key rotation | `key_version` column allows dual-key reads during migration; old key kept until all tokens migrated | NFR-SEC-07 |

---

## 13. Dependencies & Constraints

### 13.1 Critical External Dependencies

| Dependency | Version / Plan | Risk | Fallback |
|---|---|---|---|
| Clerk (auth) | Free tier: 10k MAU | Vendor lock-in; free tier exceeded post-MVP | Auth.js (self-hosted) |
| Supabase (DB + Storage) | Free tier: 500MB DB, 1GB storage | Project paused after 7d inactivity; storage limits | Neon (serverless Postgres) + Backblaze B2 |
| Google Gemini AI | Owned Pro plan | API deprecation or pricing changes | Anthropic API or self-hosted model |
| Groq (ghost text) | Free tier: ~14,400 req/day | Rate limits exceeded at scale | Gemini Flash as fallback |
| Stripe (payments) | 2.9% + 30¢/txn | Transaction fees eat into $9/month Pro margin | Lemon Squeezy (flat pricing) |
| DigitalOcean | $200 credit, 8 months | Credit exhausted before monetization | Downsize to $12/mo plan, or move to Hetzner |
| Resend (email) | 3k/month free | Limit exceeded with growing user base | SendGrid free tier (100/day) |
| WebContainers | Free for open-source | Commercial license cost post-MVP | Self-hosted WASI runtime |
| Cloudflare | Free tier | Advanced features (WAF, bot management) limited | No migration needed (free tier sufficient) |

### 13.2 Environmental Constraints

| Constraint | Implication |
|---|---|
| COOP/COEP headers required for WebContainers | Clerk OAuth popup breaks; must use redirect flow; headers applied only to `/room/*` routes |
| SharedArrayBuffer required for WebContainers | Firefox partial support, Safari unsupported; Chrome/Edge required |
| Judge0 requires ~3GB disk for Docker images | Must manage disk space on 80GB Droplet; log rotation essential |
| Single Droplet (4GB RAM) | Prometheus/Grafana excluded from MVP to save ~500MB RAM |
| Supabase 500MB DB limit | `room_events` partitioned by month; old partitions archived/deleted |
| GitHub API 5000 req/hr limit | Aggressive caching (Redis TTL 5min) for file tree and content |
| Self-hosted Judge0 auth token must not be empty | Critical security fix; token generated via `openssl rand -hex 32` |

### 13.3 Build Constraints

| Constraint | Implication |
|---|---|
| Solo developer | Maximum 20–30 hrs/week effective coding; 36-week timeline realistic |
| Phase scoping hard cuts | Phase 2+ features explicitly excluded from Phase 1 to prevent scope creep |
| Greenfield project | No migration concerns; full schema freedom; no backward compatibility before v1 |
| University semester alignment | College features (Phase 3) timed to align with academic calendar |

---

## 14. Success Metrics / KPIs

### 14.1 Launch KPIs (Phase 1 Complete)

| Metric | Target | Measurement |
|---|---|---|
| Rooms created per day | > 10 | `SELECT COUNT(*) FROM rooms WHERE created_at > now() - interval '24h'` |
| Active rooms (concurrent live) | > 3 | Redis pub/sub channel count |
| Users registered | > 100 | `SELECT COUNT(*) FROM users` |
| Spectator connections per day | > 200 | Sum of `room_events` where `event_type = 'user_join'` |
| Yjs 95th-percentile sync latency | < 50ms | Histogram from y-websocket metrics |
| WebSocket connection stability | < 2% drop rate | `disconnects / (connects + reconnects)` |
| Zero-downtime deployment success | 100% | PM2 reload without 5xx spikes |

### 14.2 Growth KPIs (Phase 2 Complete)

| Metric | Target | Measurement |
|---|---|---|
| AI requests per day | > 500 | `SELECT SUM(request_count) FROM ai_usage` |
| Code executions per day | > 200 | `SELECT COUNT(*) FROM room_events WHERE event_type = 'execution'` |
| Contribution requests per week | > 20 | `SELECT COUNT(*) FROM contribute_requests` |
| Contribution approval rate | > 60% | `approved / (approved + rejected)` |
| Ghost text accept rate | > 30% | `accepted_ghost / total_ghost_shown` (frontend event) |

### 14.3 Community KPIs (Phase 3 Complete)

| Metric | Target | Measurement |
|---|---|---|
| Colleges registered | > 5 | `SELECT COUNT(*) FROM colleges WHERE verification_tier IN ('community','verified')` |
| Students verified per college | > 10 average | `SELECT AVG(student_count) FROM colleges` |
| College rooms created | > 50 | `SELECT COUNT(*) FROM rooms WHERE room_type = 'college'` |
| Leaderboard participation | > 30% of verified students | Redis ZSet cardinality / college student count |

### 14.4 Business KPIs (Phase 4 Complete)

| Metric | Target | Measurement |
|---|---|---|
| Pro subscriptions | > 10 | Stripe dashboard |
| Pro conversion rate | > 2% of registered users | Pro subs / total users |
| GitHub repos imported | > 30 | `SELECT COUNT(*) FROM rooms WHERE github_repo_url IS NOT NULL` |
| Monthly recurring revenue | > $90 (10 × $9) | Stripe dashboard |
| Infrastructure cost (monthly) | $0 | Actual billed amounts |

---

## 15. Milestones & Rollout Plan

### 15.1 Phase 1: Core Platform (Weeks 1–12)

**Goal:** Users can create rooms, code collaboratively in real time, spectate, and chat.

| Milestone | Week | Deliverables |
|---|---|---|
| M1.1 | W2 | Monorepo scaffolded: Turborepo + pnpm workspaces + Express + Next.js + shared packages |
| M1.2 | W4 | Auth working: Clerk OAuth (GitHub, Google) + webhook handler + JWT middleware + user table |
| M1.3 | W6 | Room CRUD: create, read, update, delete; room types; membership; roles |
| M1.4 | W8 | Single-file editor: Monaco + Yjs + y-websocket binding; synced editing between collaborators |
| M1.5 | W10 | Multi-file rooms: VFS tree, tab system, per-file YText, lazy loading |
| M1.6 | W11 | Spectator mode: read-only editor, awareness protocol, spectator count, 7s buffer (Redis Streams) |
| M1.7 | W12 | Chat + reactions + UI polish: Chat sidebar, emoji reactions, announcement feed, PresenceBar |

**Gate to Phase 2:** Phase 1 must pass: room creation, collaborative editing (2+ users), spectator view with delayed updates, basic chat, and auth working end-to-end on the Droplet.

### 15.2 Phase 2: AI + Execution + Contribution (Weeks 13–20)

**Goal:** Users can run code, get AI assistance, and accept contributions with diff preview.

| Milestone | Week | Deliverables |
|---|---|---|
| M2.1 | W14 | Judge0 CE deployed on Droplet; execution endpoint working with 10 languages |
| M2.2 | W16 | AI module: explain, fix, optimize endpoints with SSE streaming (Gemini Flash) |
| M2.3 | W17 | Ghost text autocomplete (Groq, debounced, SSE) |
| M2.4 | W18 | Contribution system: shadow docs, DiffViewer, approve/reject, role upgrade |
| M2.5 | W19 | AI marker system: Yjs attributes, amber gutter icons, `ai_generation_events` logging |
| M2.6 | W20 | Test generator + code review mode; rate limiting; circuit breakers |

**Gate to Phase 3:** Phase 2 must pass: code execution works for all 10 languages, AI returns streamed responses, ghost text shows and accepts, contribution flow works end-to-end (request → edit → submit → review → approve → merge).

### 15.3 Phase 3: College + Community (Weeks 21–28)

**Goal:** Students can verify their college, join college rooms, compete in challenges, replay sessions.

| Milestone | Week | Deliverables |
|---|---|---|
| M3.1 | W22 | College registry + Track A/Track B verification flows + OTP via Resend |
| M3.2 | W23 | College hub: rooms page, members, events CRUD + RSVP |
| M3.3 | W24 | Leaderboard: Redis ZSet, ZINCRBY on session end, weekly archive |
| M3.4 | W25 | Cross-college challenges: two-room battle format with timer |
| M3.5 | W26 | Recording + replay: 60s Yjs snapshots, room_events partition, replay player |
| M3.6 | W27 | Discovery feed: trending score, Redis sorted set, filtering, search |
| M3.7 | W28 | Profile pages: public view, CP stats integration, portfolio, skills |

**Gate to Phase 4:** Phase 3 must pass: college verification flow works end-to-end, leaderboard tracks hours, replay can reconstruct any session state.

### 15.4 Phase 4: Pro Features + Scale (Weeks 29–36)

**Goal:** Monetization, GitHub integration, Pro AI, WebContainers, production hardening.

| Milestone | Week | Deliverables |
|---|---|---|
| M4.1 | W30 | Stripe billing: checkout session, webhook handler, tier enforcement, customer portal |
| M4.2 | W32 | GitHub import: separate OAuth flow, repo picker, tree fetch, lazy content load, encrypted token storage |
| M4.3 | W34 | Pro AI features: agentic implement, fix-all, security scan, refactor (Gemini Pro) |
| M4.4 | W35 | WebContainers: in-browser Node.js runtime, npm install, dev server, xterm.js terminal |
| M4.5 | W36 | Performance optimization, load testing, Sentry production tuning, final documentation |

**Launch:** Targeted deployment after Week 36.

---

## 16. Risks & Mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | **DigitalOcean credit runs out before monetization** (8-month window) | Medium | High | Downsize to $12/mo Droplet (2GB/1vCPU still sufficient for low traffic); migrate to Hetzner ($4/mo) |
| R2 | **Clerk free tier exceeded** (>10k MAU without Pro revenue to cover it) | Low (post-MVP) | Medium | Fallback to Auth.js (NextAuth) with self-hosted Supabase auth; migration is contained to auth middleware |
| R3 | **Supabase free tier storage exceeded** (1GB limit) | Medium | Medium | Prune recordings > 30 days; delete old `room_events` partitions; upgrade to Pro at $25/mo if justified |
| R4 | **Supabase project pauses** (7 days inactivity) | Low (keepalive job) | Low | 5-day cron ping prevents pause; if paused, restore from weekly pg_dump backup |
| R5 | **Groq free tier rate limit hit at scale** | Medium | Low | Auto-fallback to Gemini Flash (already built); ghost text degrades gracefully |
| R6 | **GitHub API rate limit blocks repo import** (5000 req/hr per token) | Medium | Medium | Aggressive Redis caching (5-min TTL); single import = ~2 API calls (tree + content on file open) |
| R7 | **WebContainers requires commercial license post-MVP** | Medium | Medium | Review StackBlitz licensing before launch; alternative: WASI-based Node.js runtime (work-in-progress) |
| R8 | **Judge0 Docker images fill 80GB SSD** | Medium | Medium | Log rotation configured; pre-pull only 10 images (~2GB total); monitor disk via cron alert at 80% |
| R9 | **Yjs 2MB document cap reached in active rooms** | Low (single-file rooms) | Low | Enforce cap server-side; large rooms get periodic GC snapshots that compact tombstones |
| R10 | **Solo developer burnout (36-week timeline)** | Medium | High | Phase scoping has hard cuts; each phase delivers independently shippable value; scope can be reduced before burnout |
| R11 | **Browser compatibility issues with WebContainers** (Firefox/Safari) | High | Low | Transparent: show "Open in Chrome/Edge" message; single-file execution (Judge0) works in all browsers |
| R12 | **Gemini model deprecation** (Google renames models regularly) | Medium | Low | All model names via environment variables; update `GEMINI_FREE_MODEL`/`GEMINI_PRO_MODEL` without code change |

---

## 17. Open Questions / Assumptions

The following items are ambiguous, contradictory, or absent from the source spec. They require resolution before or during implementation.

### 17.1 Chat Message Delivery

**Status:** Ambiguous

**Issue:** The spec says chat messages are "sent via POST /api/v1/rooms/:id/messages, received via Yjs awareness broadcast." However, Yjs awareness is ephemeral (not persisted) and designed for cursor/presence state, not persistent message delivery. The awareness protocol broadcasts JSON blobs to all connected clients but has no delivery guarantees and no persistence mechanism.

**Questions:**
1. Are chat messages persisted in the `messages` table and served via REST (polling), or are they purely ephemeral via awareness?
2. If persisted, how does a client joining mid-session retrieve the history? REST endpoint? WebSocket message?
3. The spec lists `chat:message` events in the WebSocket event table — does y-websocket/awareness support arbitrary typed events, or does this need a custom message channel?

**Recommended Resolution:**
- Persist chat via `POST /api/v1/rooms/:id/messages` → Supabase `messages` table
- On new WebSocket connection, server sends recent message history (last 50) as a Yjs awareness event
- New messages broadcast as awareness events to all connected clients in the room
- On reconnect, client fetches `GET /api/v1/rooms/:id/messages?since=<lastMessageId>` to fill gaps

### 17.2 Review Mode Implementation

**Status:** Silent

**Issue:** The spec mentions "Review Mode" (owner freezes editing, all members can comment inline, AI adds its own review) but provides no detail on implementation: how inline comments map to Monaco decorations, how comments are stored, how freeze/unfreeze is enforced, or how AI review is triggered.

**Questions:**
1. Are code review comments stored in a new `code_review_comments` table, or reusing `messages` with thread_id?
2. How does Monaco display inline line-level comments? GitHub-style line annotations? Monaco's built-in comment widget?
3. Does "freezing editing" mean the Yjs document becomes read-only for all roles? How is this enforced — at the Yjs level or the editor level?

**Recommended Resolution:**
- Defer to post-MVP or implement as a simple P2 feature with minimal scope
- Store comments in a `code_review_comments(room_id, file_path, line_number, user_id, body, parent_id, created_at)` table
- "Freeze" = set `rooms.is_review_mode = true` → Sync Manager rejects `sync:update` from non-owner
- AI review = POST to `/api/v1/ai/review` which runs the full file through Gemini and returns line-level suggestions

### 17.3 Anonymous Rate Limiting

**Status:** Silent

**Issue:** The spec limits anonymous spectators to "10 concurrent connections per IP per room" but does not specify how this is tracked (Redis? In-memory?), how it interacts with NAT'd users (all sharing one IP), or what happens when the limit is exceeded.

**Question:** Should anonymous rate limiting use a Redis counter with IP + room as key, and what's the exact response when exceeding (connection close with code 4003)?

**Recommended Resolution:**
- Redis key: `anon:rate:{ip}:{roomId}` with TTL 60s; INCR on anonymous connect
- At 10, close WebSocket with code 4003 "Anonymous spectator limit reached for this room"
- Accept that NAT'd users (e.g., entire college behind one IP) will hit this limit; the behavior is documented

### 17.4 Room Events Table Growth

**Status:** Silent

**Issue:** The spec partitions `room_events` by quarter (2025q1, 2025q2) but doesn't specify a partition retention policy. With every Yjs keystroke being a row, a single active room could produce 50,000+ rows per hour. On 500MB Supabase free tier, this fills fast.

**Questions:**
1. What is the retention policy for raw Yjs events? Delete after 30 days? After recording is published/deleted?
2. Do we need `room_events` at all for the MVP, or is recording purely snapshot-based (with full events being a post-MVP replay enhancement)?
3. What's the approach for bulk-deleting old partitions?

**Recommended Resolution:**
- MVP: Snapshot-only recording. `room_events` is optional for Phase 1–2; enable in Phase 3.
- When enabled: partition by month, retain last 3 months online, archive older partitions to Supabase Storage as compressed JSON before dropping.
- Document that replay fidelity degrades for sessions > 3 months old (only snapshot-level, no per-event scrubbing).

### 17.5 WebContainers Commercial Licensing

**Status:** Silent (flagged but unresolved)

**Issue:** The spec says "WebContainers is free for open-source usage" but does not clarify when Kodepad's commercial use requires a paid license. StackBlitz's licensing for commercial platforms using WebContainers is not explicitly documented.

**Question:** Before Phase 4 (WebContainers integration), review StackBlitz terms. If commercial use requires a paid license, what is the alternative? A WASI-based Node.js runtime (Node.js compiled to WASM) is a potential fallback but adds significant engineering effort.

**Recommended Resolution:**
- Phase 4 does not begin until Week 29; review WebContainers licensing at Week 25
- If commercial license required and costs > $0, flag as a Phase 4 risk; alternative: proxy to a server-side Node.js sandbox (Docker) as a fallback
- The MVP can launch without WebContainers (single-file execution via Judge0 covers Phase 1–3 use cases)

### 17.6 Resend Email Volume

**Status:** Potential constraint

**Issue:** Resend free tier is 3,000 emails/month. Each college verification sends an OTP email (1 per request). With 50+ colleges and multiple verification attempts, this could be exhausted in days.

**Question:** Is this sufficient for the MVP launch (< 50 colleges, < 100 OTPs/month)? What's the migration path to a higher-volume provider?

**Recommended Resolution:**
- Track email volume in Phase 3 testing; 3k/month is sufficient for MVP (100 emails/day = 3k/month)
- Budget: 1 OTP per student verification × 100 students/month = 100 emails; well within limit
- If exceeded: migrate to SendGrid free tier (100/day, 3k/month) or SMTP2GO free tier (1k/month) as drop-in replacement

### 17.7 Line-Lock RelativePosition vs Absolute Line Numbers

**Status:** Potential implementation gap

**Issue:** The spec stores line-range locks using `start_line` and `end_line` as INT in the `line_locks` table, but then describes using Yjs `RelativePosition` to anchor locks to the CRDT structure (which survives edits). These are incompatible — INT line numbers shift when code is inserted/deleted above the locked zone.

**Questions:**
1. Should the `line_locks` table store Yjs `RelativePosition` encoded as bytes (BYTEA), not INT line numbers?
2. OR is the MVP using absolute line numbers with the documented limitation that locks shift on insert/delete?

**Recommended Resolution:**
- MVP: Accept the limitation — use INT line numbers with a visible warning to the owner: "Warning: line-range locks use absolute line numbers. Inserting/deleting lines above a locked zone will shift the lock boundaries."
- Post-MVP: Migrate to Yjs RelativePosition for drift-proof locks; add `relative_start BYTEA` and `relative_end BYTEA` columns to `line_locks`

---

## 18. Appendix

### 18.1 Glossary

| Term | Definition |
|---|---|
| **CRDT** | Conflict-free Replicated Data Type. Data structure where concurrent updates on multiple nodes converge to the same state without a central coordinator. |
| **YATA** | Yet Another Transformation Approach — the specific CRDT algorithm Yjs uses for text editing. |
| **YText** | Yjs CRDT type representing a mutable collaborative string. Bound to Monaco via y-monaco. One per open file. |
| **YMap** | Yjs CRDT type representing a key-value map. Used as the VFS container: `ydoc.getMap('vfs')` maps file paths to YTexts. |
| **Awareness** | Yjs sub-protocol for ephemeral state: cursor positions, user names, colors, online status. Not persisted. |
| **RelativePosition** | Yjs construct anchoring a position to the CRDT structure rather than absolute line numbers. Survives surrounding insertions/deletions. |
| **Shadow Document** | Isolated Yjs document for a pending contributor's edits. Initialized as a copy of main doc. Merged on approval. |
| **VFS** | Virtual File System. In-memory representation of a GitHub repo's files as a Yjs YMap of YTexts. Lazy-loaded. |
| **WebContainers** | Browser-native Node.js runtime by StackBlitz via WASM + Service Workers. Used for JS/TS project execution. |
| **Judge0 CE** | Community Edition of Judge0 — open-source sandboxed code execution. Each submission in an isolated Docker container. |
| **COOP/COEP** | Cross-Origin Opener Policy / Cross-Origin Embedder Policy. Headers enabling `SharedArrayBuffer` in browsers. Required by WebContainers. |
| **AI Marker** | Yjs text format attribute (`ai-marker`) applied to AI-generated code ranges. Visual indicator + audit trail. |
| **Spectator Buffer** | Queue holding Yjs updates for spectators for N seconds (default 7s). Updates batched via `Y.mergeUpdates()`. |
| **Nanoid** | URL-safe unique ID generator. Used for room short URLs. |
| **PM2** | Process Manager 2. Keeps services running on the Droplet with auto-restart and graceful reload. |
| **ADR** | Architectural Decision Record. Documents a technology choice with alternatives and trade-offs. |
| **Tombstone** | In CRDT, a deletion is recorded as a tombstone (marked deleted, not removed). Tombstones accumulate; mitigated by periodic GC snapshots. |
| **pgBouncer** | Connection pooler for PostgreSQL. Supabase uses it on port 6543 in transaction mode. |
| **BullMQ** | Redis-backed message queue for Node.js. Used for async jobs (snapshots, emails, cleanup, CP stats). |
| **opossum** | Circuit breaker library for Node.js. Wraps all external API calls. |

### 18.2 Spec Sections Referenced

| Section | Title | Key Content |
|---|---|---|
| 1 | Project Vision & Name | Product identity, tagline, target users |
| 2 | Architecture Corrections | All v2.0→v2.1 changes with rationale |
| 3 | ADRs | 8 architectural decisions with trade-offs |
| 4 | System Architecture | Architecture diagram, deployable units, pattern |
| 5 | Module Breakdown | All 11 modules with endpoints and dependencies |
| 6 | Frontend Architecture | Directory structure, component specs, design rules |
| 7 | Database Design | All 40 tables, indexes, RLS, Redis structures, seed data |
| 8 | Real-Time System Design | Connection flow, spectator buffer, heartbeat, JWT refresh |
| 9 | CRDT & Sync Engine | Yjs details, shadow doc merge, snapshot strategy, line locks |
| 10 | Permission & Role System | 5-role hierarchy and enforcement points |
| 11 | Room System | Room types, lifecycle, discovery algorithm |
| 12 | GitHub Integration & VFS | Import flow, lazy loading, memory budget, security |
| 13 | Contribution & Approval Flow | 7-step flow, atomic operations, idempotency |
| 14 | College Room System | Two-track verification, tiers, events, leaderboard |
| 15 | AI Pair Programming System | Feature specs, model routing, marker system, rate limits |
| 16 | Code Execution Sandbox | Judge0 setup, language IDs, rate limits, security |
| 17 | Session Recording & Replay | Snapshot strategy, replay architecture, showcase mode |
| 18 | Discovery & Feed System | Trending algorithm, feed query, room cards |
| 19 | Notification System | Event types, delivery methods, highlight detection |
| 20 | User Profile System | Profile structure, CP integration, portfolio |
| 21 | Authentication & Authorization | Clerk setup, JWT structure, middleware, auth flows |
| 22 | API Gateway | nginx config, upstreams, rate limiting, SSL |
| 23 | Full API Reference | All 130+ endpoints, error codes, pagination |
| 24 | Infrastructure & Deployment | Droplet layout, memory budget, deployment script, log rotation |
| 25 | Third-Party Services | All services with free limits and mitigation strategies |
| 26 | Security | 7 security layers, OTP protection, CSP, storage security |
| 27 | Performance & Scalability | Targets, caching strategy, N+1 prevention, JWKS caching |
| 28 | Monitoring & Observability | Metrics, health checks, tools, structured logging |
| 29 | Complete Tech Stack | Full technology list with versions |
| 30 | Build Phases | 4-phase build plan (36 weeks solo) |
| 31 | Known Challenges & Decisions | 8 documented challenges with solutions |
| 32 | Error Handling Strategy | Per-service error handling tables, reconnection |
| 33 | Testing Strategy | Unit, integration, E2E test scope |
| 34 | CI/CD Pipeline | GitHub Actions workflows |
| 35 | Local Dev Setup | Prerequisites, setup steps, docker-compose |
| 36 | Environment Variables Reference | Complete env var lists for all services |
| 37 | Glossary | All defined terms |

---

## Summary for Engineering Kickoff

1. **Single language wins.** This is a TypeScript-first project — Node.js monolith with Express + y-websocket + BullMQ. No Go, no Socket.io, no multi-language build chain. The entire backend shares `packages/types`, `packages/db`, and `packages/utils`.

2. **Start with the database.** All 40 tables are specified with indexes, RLS policies, and triggers in `supabase/migrations/`. Running the migration against Supabase is the first action after monorepo scaffold. The seed data (7 IITs, MIT, Stanford, etc.) boots the college registry immediately.

3. **Phase 1 is non-negotiable scope.** Room CRUD, auth, Monaco + Yjs, spectator mode, chat, and reactions in 12 weeks. Do not start Phase 2 work until Phase 1 is deployed to the Droplet and verified. No AI, no execution, no contributions in Phase 1.

4. **Single WebSocket for everything.** y-websocket on the same Express server. Awareness handles cursors. Chat and notifications ride on awareness events + REST fallback. No Socket.io, no secondary connection. This eliminates an entire class of infrastructure complexity.

5. **Redis is the backbone.** Cache, pub/sub (Yjs sync across PM2 instances), streams (spectator buffer durability), and BullMQ queues all run through one Redis 7 instance on the Droplet. The ioredis `enableAutoPipelining` flag gives 20–30% throughput improvement for free.

6. **Zero marginal AI cost.** The owned Google Gemini AI Pro plan covers both Free tier (Gemini Flash) and Pro tier (Gemini Pro) API costs. Groq free tier handles ghost text. Revenue from Pro subscriptions is pure margin after Stripe fees.

7. **Infrastructure is pre-paid for 8 months.** Single DigitalOcean Droplet ($24/mo, $200 Student Pack) runs everything: nginx, Node.js ×2 PM2 instances, Redis, Judge0 CE (Docker). Vercel hosts the frontend for free. Total monthly bill = $0 or Sentry/Doppler Student Pack inclusions.

8. **Every external call has a circuit breaker.** opossum wraps Gemini, Groq, GitHub API, Judge0, and Stripe calls. Configured with open-threshold of 5 failures in 30s, 60s cooldown, half-open test. Never let an upstream outage cascade into a service crash.
