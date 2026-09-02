# Kodepad

## What This Is

Kodepad is a browser-based real-time collaborative coding platform that combines live code streaming, contributor workflows with diff-preview approval, and college-verified community rooms. It lets developers build together in one place — combining the live audience of Twitch, the collaborative editing of VS Code Live Share, and the code review flow of GitHub — without requiring any installation.

The platform targets students, open-source developers, interviewers, self-learners, and professors. It fills a gap no existing tool covers: live spectating + CRDT-based real-time editing + permission-gated contribution approval + college community management, all in a browser.

## Core Value

Developers can build together in real time — watching, editing, reviewing, and learning — without leaving the browser.

## Business Context

- **Customer**: Students, open-source developers, interviewers, self-learners, and professors
- **Revenue model**: Freemium — free tier with core collaboration + AI (Gemini Flash), Pro tier with advanced AI (Gemini Pro), private repo import, and premium features
- **Success metric**: Active rooms per day, contribution flow completion rate, college verification completion rate
- **Strategy notes**: Built for a solo developer at $0/month infrastructure cost; 4 build phases totaling ~36 weeks

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] **AUTH-01**: User can sign in with GitHub or Google OAuth
- [ ] **AUTH-02**: User can sign up with email/password
- [ ] **AUTH-03**: Clerk webhook upserts user into local DB on creation
- [ ] **AUTH-04**: JWT middleware validates tokens and attaches user claims
- [ ] **AUTH-05**: User can view/update profile and delete account
- [ ] **AUTH-06**: Anonymous users can spectate without signing up
- [ ] **ROOM-01**: User can create rooms (public, private, college, challenge)
- [ ] **ROOM-02**: User can join rooms as spectator or collaborator
- [ ] **ROOM-03**: Owner can manage roles, kick/ban users
- [ ] **ROOM-04**: Multi-file CRDT sync via Yjs with lazy-loaded file tree
- [ ] **ROOM-05**: Spectate with configurable delay (5-60s, default 7s)
- [ ] **ROOM-06**: Real-time awareness (cursors, presence, selection)
- [ ] **ROOM-07**: In-room chat with emoji reactions
- [ ] **ROOM-08**: Owner can set/remove line-range locks
- [ ] **ROOM-09**: Invite links with expiry and usage limits
- [ ] **ROOM-10**: Room discovery feed (Live Now, Trending, filtered)
- [ ] **ROOM-11**: Room closedown saves final state snapshot
- [ ] **CONTRIB-01**: Spectators can request to contribute
- [ ] **CONTRIB-02**: Owner previews changes as diff before approving
- [ ] **CONTRIB-03**: Contributors edit in isolated shadow document
- [ ] **CONTRIB-04**: Owner approves/rejects contributions; approved edits merge to main doc
- [ ] **CONTRIB-05**: Approved contributors can be promoted to collaborators
- [ ] **EXEC-01**: Single-file code execution via Judge0 CE (10+ languages)
- [ ] **EXEC-02**: Multi-file JS/TS execution via WebContainers
- [ ] **EXEC-03**: Execution rate limits displayed to users
- [ ] **AI-01**: AI explain code, suggest fixes, generate tests, autocomplete (ghost text)
- [ ] **AI-02**: AI-generated code visually marked with amber gutter icon
- [ ] **AI-03**: AI features use Gemini Flash (free) and Gemini Pro (paid)
- [ ] **AI-04**: Groq for latency-critical ghost text autocomplete
- [ ] **AI-05**: AI assistance delivered via streaming SSE
- [ ] **COLLEGE-01**: Student-initiated college verification via email
- [ ] **COLLEGE-02**: Institution-initiated college registration by admin
- [ ] **COLLEGE-03**: College-scoped rooms and discovery
- [ ] **COLLEGE-04**: Weekly coding leaderboards per college
- [ ] **COLLEGE-05**: Platform admin approves/rejects college registrations
- [ ] **COLLEGE-06**: College events (workshops, challenges, hackathons)
- [ ] **RECORD-01**: Automatic session recording and replay
- [ ] **RECORD-02**: Timeline scrubbing in replay
- [ ] **RECORD-03**: Publish recording as tutorial (Showcase mode)
- [ ] **GITHUB-01**: Import GitHub repo into a room (file tree + contents)
- [ ] **GITHUB-02**: Pro tier can import private repos
- [ ] **PROFILE-01**: Public profile with coding stats and linked CP accounts
- [ ] **PROFILE-02**: Pin portfolio items (rooms, repos, links)
- [ ] **BILLING-01**: Pro upgrade via Stripe checkout
- [ ] **BILLING-02**: Pro feature gating with upgrade prompts
- [ ] **BILLING-03**: Grace period on failed payment
- [ ] **EXPORT-01**: AI-generation report export per session (academic integrity)

### Out of Scope

- **Safari/Firefox WebContainers** — WebContainers requires SharedArrayBuffer (Chrome/Edge only); Judge0 still works cross-browser
- **Mobile code editor** — Mobile is read-only spectating; editing requires desktop
- **Native mobile app** — Web-only MVP; native wrapper post-launch
- **Git clone/push/pull** — Browsers cannot run git; VFS imports via GitHub API snapshot
- **Push notifications / email beyond OTP** — In-app notifications only; email for OTP via Resend
- **Horizontal auto-scaling** — Single Droplet with PM2 for first 1,000 users
- **Languages beyond JS/TS for WebContainers** — WebContainers is Node.js/WASM only; all other languages use Judge0

## Context

Kodepad is greenfield — no existing implementation files. The PRD and spec v2.1 documents define the full product vision. Key architectural decisions pre-established in the spec:

- **Monorepo structure** — Single Node.js backend (Express + WS), React frontend (Vite + Monaco Editor)
- **Real-time sync** — Yjs CRDT with y-websocket provider for multi-file collaborative editing
- **Database** — Supabase (PostgreSQL) for persistence, Redis for all state/caching/pub-sub
- **Infrastructure** — DigitalOcean Droplet ($6/mo covered by Student Pack credit), $0/month target
- **Auth** — Clerk for OAuth + email/password, JWT middleware
- **AI** — Gemini Flash/Pro via Google AI Pro plan, Groq for ghost text
- **Code execution** — Self-hosted Judge0 CE (Docker) + WebContainers (StackBlitz) for JS/TS
- **College system** — Domain-based verification, two-track registration (institution-initiated + student-initiated)
- **Frontend** — Monaco Editor (code editing), Yjs awareness protocol (cursors), React with React Router
- **Containerization** — Docker Compose for local dev (Postgres, Redis, Judge0 CE), single Droplet deployment

## Constraints

- **Tech stack**: Node.js/Express monolith, React/Vite frontend, Supabase (PostgreSQL), Redis, Yjs CRDT — these are fixed per the spec
- **Timeline**: Phase 1 (MVP) within 12 weeks; full build ~36 weeks across 4 phases
- **Team**: Solo developer — scope and complexity must match one person's capacity
- **Budget**: $0/month infrastructure cost — Student Pack credits, free tiers only
- **Browser**: Chrome/Edge primary target for WebContainers; Firefox/Safari get Judge0-only execution
- **Languages**: JS/TS primary for WebContainers; 10+ languages via Judge0 CE for single-file execution
- **Auth provider**: Clerk is the identity provider — all auth flows go through Clerk's webhooks and JWTs

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Node.js/Express monolith vs microservices | Solo developer can maintain a monolith; microservices add unnecessary overhead | — Pending |
| Yjs CRDT vs OT | CRDT handles multi-file sync without central coordination; production-mature with y-websocket | — Pending |
| Supabase (PostgreSQL) + Redis | Supabase provides managed Postgres with real-time capabilities; Redis for pub-sub, caching, rate limiting, and Yjs awareness | — Pending |
| Clerk for auth | Handles OAuth (GitHub, Google), email/password, JWT minting, webhooks — avoids building auth from scratch | — Pending |
| Monaco Editor | Industry-standard web code editor used by VS Code; good Yjs integration via y-monaco | — Pending |
| Judge0 CE for multi-language execution | Self-hosted Docker container; supports 40+ languages; proven in competitive coding platforms | — Pending |
| WebContainers for JS/TS projects | Enables full Node.js runtime in browser via WASM; no server-side execution infra needed | — Pending |
| Gemini Flash (free) + Gemini Pro (paid) | Google AI Pro plan provides zero-marginal-cost access; Flash sufficient for most features, Pro for premium | — Pending |
| Groq for ghost text autocomplete | Ultra-low latency (sub-100ms) inference for inline completions where speed is critical | — Pending |
| DigitalOcean single Droplet | Student Pack provides $200 credit ($0/mo for ~33 months); single Droplet sufficient for 1,000 users | — Pending |
| College verification via domain email | Proven model used by GitHub Education; domain ownership verification via DNS TXT record | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-07-08 after initialization*
