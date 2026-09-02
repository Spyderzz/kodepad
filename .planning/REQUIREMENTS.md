# Requirements: Kodepad

**Defined:** 2026-07-08
**Core Value:** Developers can build together in real time — watching, editing, reviewing, and learning — without leaving the browser.

## v1 Requirements (Phase 1 — MVP)

### Authentication

- [x] **AUTH-01**: User can sign in with GitHub OAuth via Clerk
- [x] **AUTH-02**: User can sign in with Google OAuth via Clerk
- [x] **AUTH-03**: User can sign up with email and password via Clerk
- [x] **AUTH-04**: Clerk webhook `user.created` triggers upsert into Supabase `users` table
- [x] **AUTH-05**: JWT middleware validates Clerk JWTs and attaches user claims to request context
- [x] **AUTH-06**: JWT carries only `sub` and `email` claims — all authz data fetched server-side
- [x] **AUTH-07**: Anonymous users can spectate public rooms without signing up
- [x] **AUTH-08**: User can view/update profile info via `GET /api/v1/auth/me` and `PATCH /api/v1/profile/me`
- [x] **AUTH-09**: User can delete account (soft-delete) with data export option
- [x] **AUTH-10**: Session token auto-refreshes before expiry (55-min timer for Clerk's 60-min tokens)

### Room Management

- [x] **ROOM-01**: User can create a room with title, description, room_type, language, and tags
- [x] **ROOM-02**: Room types: public, private, college, challenge, showcase
- [x] **ROOM-03**: Room is retrievable via nanoid
- [x] **ROOM-04**: Owner can update room settings (title, description, tags, is_live, room_type)
- [x] **ROOM-05**: Owner can delete/close a room (soft-delete; close saves final snapshot)
- [x] **ROOM-06**: User can join a room as spectator (anonymous allowed for public rooms)
- [x] **ROOM-07**: User can leave a room
- [x] **ROOM-08**: Owner can kick or ban members
- [x] **ROOM-09**: Owner can assign/change roles per user (owner, collaborator, spectator, banned)
- [x] **ROOM-10**: Owner can set line-range locks (start_line, end_line, lock_type, user_id)
- [x] **ROOM-11**: Owner can remove line-range locks
- [x] **ROOM-12**: Owner can generate invite links with 7-day expiry and max_uses
- [x] **ROOM-13**: Invite link validation enforces expiry, max_uses, and revocation

### Real-Time Collaboration (CRDT)

- [x] **CRDT-01**: Browser-based collaborative code editing via Monaco Editor
- [x] **CRDT-02**: Yjs CRDT sync engine with y-websocket provider for real-time editing
- [x] **CRDT-03**: Collaborators' keystrokes sync to all other editors in real time (< 50ms p95 latency)
- [x] **CRDT-04**: Real-time cursor awareness (colored cursors, selection ranges, presence indicators)
- [x] **CRDT-05**: Smooth cursor interpolation using perfect-cursors
- [x] **CRDT-06**: Spectator view with configurable delay (5-60s, default 7s)
- [x] **CRDT-07**: Spectator delay applies to both document state AND awareness data (no side-channel leak)
- [x] **CRDT-08**: Spectator delay indicator shown in UI
- [x] **CRDT-09**: Yjs document persistence — code survives browser close (y-indexeddb + Supabase snapshots)
- [x] **CRDT-10**: Real-time sync uses embedded WebSocket server (Express + ws on single port, not separate process)
- [x] **CRDT-11**: Yjs awareness mechanism uses trackedOrigins scoped per user for undo
- [x] **CRDT-12**: Automated concurrent editing tests prevent silent CRDT corruption (3+ simultaneous editors)

### In-Room Chat

- [x] **CHAT-01**: Chat messages sent and received in real time within a room
- [x] **CHAT-02**: Emoji reactions on chat messages
- [x] **CHAT-03**: Chat persisted in Supabase for history

### Code Execution

- [x] **EXEC-01**: Single-file code execution via Judge0 CE (self-hosted Docker)
- [x] **EXEC-02**: Support 10+ languages: Python, C++, Java, JavaScript, TypeScript, Go, Rust, Ruby, PHP, C#
- [x] **EXEC-03**: Judge0 CE pinned to v1.13.1+ and run in isolated Docker network (non-privileged)
- [x] **EXEC-04**: Judge0 API proxied through Kodepad backend (never directly exposed)
- [x] **EXEC-05**: Rate limits on code execution displayed in UI
- [x] **EXEC-06**: Execution output shown inline in the editor panel
- [x] **EXEC-07**: Docker Compose setup for local Judge0 CE development

### AI Features (Phase 1)

- [x] **AI-01**: Ghost text autocomplete via Groq (ultra-low latency, sub-100ms TTFT)
- [x] **AI-02**: AI request queuing and caching to stay within Gemini free tier limits
- [x] **AI-03**: AI assistance delivered via Server-Sent Events (SSE over HTTP, not WebSocket)

### Infrastructure

- [x] **INFRA-01**: Docker Compose for local dev (PostgreSQL, Redis, Judge0 CE)
- [x] **INFRA-02**: PM2 for production process management on single DigitalOcean Droplet
- [x] **INFRA-03**: Redis for pub-sub, rate limiting, session caching (not Yjs awareness persistence)
- [x] **INFRA-04**: Supabase for all long-term persistence (users, rooms, messages, snapshots)
- [x] **INFRA-05**: Clerk for all auth flows (OAuth, email/password, JWT minting, webhooks)
- [x] **INFRA-06**: Environment configuration via dotenv (.env)

## v2 Requirements (Phase 2 — Contribution & AI)

- **MULTI-01**: Multi-file editor with lazy-loaded file tree
- **MULTI-02**: VFS file tree with Yjs YMap for file metadata and per-file YText
- **CONTRIB-01**: Spectator can request permission to contribute
- **CONTRIB-02**: Contribution request creates isolated shadow document (forked YDoc)
- **CONTRIB-03**: Owner previews contributor's changes as a diff before accepting
- **CONTRIB-04**: Owner can approve or reject a contribution request (30-min TTL)
- **CONTRIB-05**: Approved contributions merge from shadow doc to main doc
- **CONTRIB-06**: Contributor promoted to collaborator after N approved contributions (owner-configurable)
- **AI-04**: AI explain selected code (Gemini Flash, SSE streaming)
- **AI-05**: AI suggest fix for error (Gemini Flash, SSE streaming)
- **AI-06**: AI generate unit tests for selected function (Gemini Flash, SSE streaming)
- **AI-07**: AI-generated code visually marked with amber gutter icon + tooltip
- **COLLEGE-01**: Student-initiated college verification via .edu email (Resend OTP)
- **COLLEGE-02**: Institution-initiated college registration by admin (DNS proof of domain)
- **COLLEGE-03**: Platform admin approves/rejects pending college registrations
- **COLLEGE-04**: College-scoped rooms (only verified students can join)
- **COLLEGE-05**: GitHub import: import public repo contents into a room via GitHub API
- **GITHUB-01**: Lazy-loaded file tree from imported repo
- **ROOM-14**: Room discovery feed (Live Now, Trending, My College, Tutorials)
- **ROOM-15**: Filter/search rooms by language, tag, or college

## v3 Requirements (Phase 3 — Community & Recording)

- **RECORD-01**: Automatic session recording (Yjs event sourcing — append-only update log)
- **RECORD-02**: Timeline scrubbing in session replay (filter updates by timestamp)
- **RECORD-03**: Session recordings stored in object storage (DigitalOcean Spaces, not Droplet disk)
- **RECORD-04**: Showcase mode — publish recording as interactive tutorial
- **COLLEGE-06**: Weekly coding leaderboards per college
- **COLLEGE-07**: College events (workshops, challenges, hackathons)
- **PROFILE-01**: Public profile with coding stats, skills, linked CP accounts
- **PROFILE-02**: Link Codeforces/LeetCode/CodeChef handles — stats appear on profile
- **PROFILE-03**: Pin up to 5 portfolio items (rooms, repos, external links)
- **AI-08**: AI-generation report export per session (PDF for academic integrity)
- **AI-09**: AI implement code from comment (Gemini Pro, Pro tier only)
- **ROOM-16**: Challenge rooms (interview mode with timer, question bank)

## v4 Requirements (Phase 4 — Premium)

- **EXEC-08**: Multi-file JS/TS execution via WebContainers (in-browser Node.js via WASM)
- **GITHUB-02**: Private repo import (Pro tier)
- **AI-10**: Pro AI features via Gemini Pro (code generation, security scanning)
- **BILLING-01**: Pro upgrade via Stripe Checkout
- **BILLING-02**: Pro features locked with upgrade prompt on Free tier
- **BILLING-03**: 3-day grace period on failed payment
- **BILLING-04**: Rate limits differ by tier (Free vs Pro for execution and AI)

## v5 Requirements (Phase 5 — MCP Tool Host)

- **MCP-01**: Server hosts an MCP tool registry with in-process, stdio, and HTTP/SSE transports
- **MCP-02**: AI can read the room's live file tree and file contents without the client uploading them
- **MCP-03**: AI can read the room's last execution output (stdout/stderr/exit code)
- **MCP-04**: Remote tool results are cached in Redis with per-class TTLs
- **MCP-05**: Tool-calling rounds, wall-clock budget, and per-result size are bounded by config
- **MCP-06**: Tool activity streams to the client as it happens
- **MCP-07**: A degraded or absent MCP layer never breaks an AI request
- **MCP-08**: Users can inspect exactly what context an AI answer was built from
- **MCP-09**: AI audit reports cite the tools and sources behind each generation
- **MCP-10**: Third-party tool servers receive no Kodepad credentials

Scope note: this does not reopen "Replit-style autonomous AI agent" below. Every
tool in Phase 5 is read-only and every loop is started by an explicit user action
on a specific selection. The AI gains better sight of the room it was already
asked about; it gains no ability to change anything.

## Out of Scope

| Feature | Reason |
|---------|--------|
| Safari/Firefox WebContainers execution | WebContainers requires SharedArrayBuffer (Chrome/Edge only). Judge0 works in all browsers. |
| Mobile code editor | Read-only spectating on mobile; editing requires desktop. Monaco has limited touch support. |
| Native mobile app | Web-only MVP. PWA wrapper post-launch. |
| Git clone/push/pull in browser | Browsers cannot run git. GitHub import via API is sufficient. |
| Push notifications beyond OTP email | In-app notifications only (awareness events + REST polling). Email for OTP only via Resend. |
| In-app video/voice chat | Discord/Meet already solve this. In-room chat is sufficient. |
| Horizontal auto-scaling | Single Droplet with PM2 for first 1,000 users. Revisit at PMF. |
| Replit-style autonomous AI agent | AI is assistive (explanations, completions, suggestions), not autonomous. |
| Social feed / timeline | Room discovery feed shows rooms, not personal posts. Avoids moderation overhead. |
| Real-time collaborative terminal | Each user has their own execution sandbox. No shared terminal (security risk). |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| AUTH-01 to AUTH-10 | Phase 1 | Implemented ✅ |
| ROOM-01 to ROOM-13 | Phase 1 | Implemented ✅ |
| CRDT-01 to CRDT-12 | Phase 1 | Implemented ✅ |
| CHAT-01 to CHAT-03 | Phase 1 | Implemented ✅ |
| EXEC-01 to EXEC-07 | Phase 1 | Implemented ✅ |
| AI-01 to AI-03 | Phase 1 | Implemented ✅ |
| INFRA-01 to INFRA-06 | Phase 1 | Implemented ✅ |
| MULTI-01 to MULTI-02 | Phase 2 | Implemented ✅ |
| CONTRIB-01 to CONTRIB-06 | Phase 2 | Implemented ✅ |
| AI-04 to AI-07 | Phase 2 | Implemented ✅ |
| COLLEGE-01 to COLLEGE-05 | Phase 2 | Implemented ✅ |
| GITHUB-01 | Phase 2 | Implemented ✅ |
| ROOM-14 to ROOM-15 | Phase 2 | Implemented ✅ |
| RECORD-01 to RECORD-04 | Phase 3 | Implemented ✅ |
| COLLEGE-06 to COLLEGE-07 | Phase 3 | Implemented ✅ |
| PROFILE-01 to PROFILE-03 | Phase 3 | Implemented ✅ |
| AI-08 to AI-09 | Phase 3 | Implemented ✅ |
| ROOM-16 | Phase 3 | Implemented ✅ |
| EXEC-08 | Phase 4 | Pending |
| GITHUB-02 | Phase 4 | Pending |
| AI-10 | Phase 4 | Pending |
| BILLING-01 to BILLING-04 | Phase 4 | Pending |
| MCP-01 to MCP-10 | Phase 5 | Pending |

**Coverage:**
- v1 requirements: 47 total
- v2 requirements: 20 total
- v3 requirements: 13 total
- v4 requirements: 6 total
- v5 requirements: 10 total
- Mapped to phases: 96
- Unmapped: 0 ✓

---
*Requirements defined: 2026-07-08*
*Last updated: 2026-08-29 — Phase 3 marked implemented; Phase 5 (MCP Tool Host) requirements added*
