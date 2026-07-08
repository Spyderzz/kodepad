# Requirements: Kodepad

**Defined:** 2026-07-08
**Core Value:** Developers can build together in real time — watching, editing, reviewing, and learning — without leaving the browser.

## v1 Requirements (Phase 1 — MVP)

### Authentication

- [ ] **AUTH-01**: User can sign in with GitHub OAuth via Clerk
- [ ] **AUTH-02**: User can sign in with Google OAuth via Clerk
- [ ] **AUTH-03**: User can sign up with email and password via Clerk
- [ ] **AUTH-04**: Clerk webhook `user.created` triggers upsert into Supabase `users` table
- [ ] **AUTH-05**: JWT middleware validates Clerk JWTs and attaches user claims to request context
- [ ] **AUTH-06**: JWT carries only `sub` and `email` claims — all authz data fetched server-side
- [ ] **AUTH-07**: Anonymous users can spectate public rooms without signing up
- [ ] **AUTH-08**: User can view/update profile info via `GET /api/v1/auth/me` and `PATCH /api/v1/profile/me`
- [ ] **AUTH-09**: User can delete account (soft-delete) with data export option
- [ ] **AUTH-10**: Session token auto-refreshes before expiry (55-min timer for Clerk's 60-min tokens)

### Room Management

- [ ] **ROOM-01**: User can create a room with title, description, room_type, language, and tags
- [ ] **ROOM-02**: Room types: public, private, college, challenge, showcase
- [ ] **ROOM-03**: Room is retrievable via nanoid
- [ ] **ROOM-04**: Owner can update room settings (title, description, tags, is_live, room_type)
- [ ] **ROOM-05**: Owner can delete/close a room (soft-delete; close saves final snapshot)
- [ ] **ROOM-06**: User can join a room as spectator (anonymous allowed for public rooms)
- [ ] **ROOM-07**: User can leave a room
- [ ] **ROOM-08**: Owner can kick or ban members
- [ ] **ROOM-09**: Owner can assign/change roles per user (owner, collaborator, spectator, banned)
- [ ] **ROOM-10**: Owner can set line-range locks (start_line, end_line, lock_type, user_id)
- [ ] **ROOM-11**: Owner can remove line-range locks
- [ ] **ROOM-12**: Owner can generate invite links with 7-day expiry and max_uses
- [ ] **ROOM-13**: Invite link validation enforces expiry, max_uses, and revocation

### Real-Time Collaboration (CRDT)

- [ ] **CRDT-01**: Browser-based collaborative code editing via Monaco Editor
- [ ] **CRDT-02**: Yjs CRDT sync engine with y-websocket provider for real-time editing
- [ ] **CRDT-03**: Collaborators' keystrokes sync to all other editors in real time (< 50ms p95 latency)
- [ ] **CRDT-04**: Real-time cursor awareness (colored cursors, selection ranges, presence indicators)
- [ ] **CRDT-05**: Smooth cursor interpolation using perfect-cursors
- [ ] **CRDT-06**: Spectator view with configurable delay (5-60s, default 7s)
- [ ] **CRDT-07**: Spectator delay applies to both document state AND awareness data (no side-channel leak)
- [ ] **CRDT-08**: Spectator delay indicator shown in UI
- [ ] **CRDT-09**: Yjs document persistence — code survives browser close (y-indexeddb + Supabase snapshots)
- [ ] **CRDT-10**: Real-time sync uses embedded WebSocket server (Express + ws on single port, not separate process)
- [ ] **CRDT-11**: Yjs awareness mechanism uses trackedOrigins scoped per user for undo
- [ ] **CRDT-12**: Automated concurrent editing tests prevent silent CRDT corruption (3+ simultaneous editors)

### In-Room Chat

- [ ] **CHAT-01**: Chat messages sent and received in real time within a room
- [ ] **CHAT-02**: Emoji reactions on chat messages
- [ ] **CHAT-03**: Chat persisted in Supabase for history

### Code Execution

- [ ] **EXEC-01**: Single-file code execution via Judge0 CE (self-hosted Docker)
- [ ] **EXEC-02**: Support 10+ languages: Python, C++, Java, JavaScript, TypeScript, Go, Rust, Ruby, PHP, C#
- [ ] **EXEC-03**: Judge0 CE pinned to v1.13.1+ and run in isolated Docker network (non-privileged)
- [ ] **EXEC-04**: Judge0 API proxied through Kodepad backend (never directly exposed)
- [ ] **EXEC-05**: Rate limits on code execution displayed in UI
- [ ] **EXEC-06**: Execution output shown inline in the editor panel
- [ ] **EXEC-07**: Docker Compose setup for local Judge0 CE development

### AI Features (Phase 1)

- [ ] **AI-01**: Ghost text autocomplete via Groq (ultra-low latency, sub-100ms TTFT)
- [ ] **AI-02**: AI request queuing and caching to stay within Gemini free tier limits
- [ ] **AI-03**: AI assistance delivered via Server-Sent Events (SSE over HTTP, not WebSocket)

### Infrastructure

- [ ] **INFRA-01**: Docker Compose for local dev (PostgreSQL, Redis, Judge0 CE)
- [ ] **INFRA-02**: PM2 for production process management on single DigitalOcean Droplet
- [ ] **INFRA-03**: Redis for pub-sub, rate limiting, session caching (not Yjs awareness persistence)
- [ ] **INFRA-04**: Supabase for all long-term persistence (users, rooms, messages, snapshots)
- [ ] **INFRA-05**: Clerk for all auth flows (OAuth, email/password, JWT minting, webhooks)
- [ ] **INFRA-06**: Environment configuration via dotenv (.env)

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
| AUTH-01 to AUTH-10 | Phase 1 | Pending |
| ROOM-01 to ROOM-13 | Phase 1 | Pending |
| CRDT-01 to CRDT-12 | Phase 1 | Pending |
| CHAT-01 to CHAT-03 | Phase 1 | Pending |
| EXEC-01 to EXEC-07 | Phase 1 | Pending |
| AI-01 to AI-03 | Phase 1 | Pending |
| INFRA-01 to INFRA-06 | Phase 1 | Pending |
| MULTI-01 to MULTI-02 | Phase 2 | Pending |
| CONTRIB-01 to CONTRIB-06 | Phase 2 | Pending |
| AI-04 to AI-07 | Phase 2 | Pending |
| COLLEGE-01 to COLLEGE-05 | Phase 2 | Pending |
| GITHUB-01 | Phase 2 | Pending |
| ROOM-14 to ROOM-15 | Phase 2 | Pending |
| RECORD-01 to RECORD-04 | Phase 3 | Pending |
| COLLEGE-06 to COLLEGE-07 | Phase 3 | Pending |
| PROFILE-01 to PROFILE-03 | Phase 3 | Pending |
| AI-08 to AI-09 | Phase 3 | Pending |
| ROOM-16 | Phase 3 | Pending |
| EXEC-08 | Phase 4 | Pending |
| GITHUB-02 | Phase 4 | Pending |
| AI-10 | Phase 4 | Pending |
| BILLING-01 to BILLING-04 | Phase 4 | Pending |

**Coverage:**
- v1 requirements: 47 total
- v2 requirements: 20 total
- v3 requirements: 13 total
- v4 requirements: 6 total
- Mapped to phases: 86
- Unmapped: 0 ✓

---
*Requirements defined: 2026-07-08*
*Last updated: 2026-07-08 after initial definition*
