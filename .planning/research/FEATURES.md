# Feature Research

**Domain:** Browser-based real-time collaborative coding platform
**Researched:** 2026-07-08
**Confidence:** HIGH

## Feature Landscape

### Table Stakes (Users Expect These)

Features users assume exist in any collaborative coding platform. Missing these makes the product feel incomplete regardless of what else you build.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Real-time collaborative code editing | Replit Multiplayer, CodeSandbox Live, VS Code Live Share all set this as baseline expectation | HIGH | Yjs CRDT + y-monaco binding is the standard approach; y-websocket for transport. Multi-file sync adds complexity over single-file |
| Multi-file editor with file tree | Every cloud IDE (Replit, CodeSandbox, GitHub Codespaces) shows a file tree | MEDIUM | Lazy-load file tree in React; Yjs shared type for file metadata. Files are Yjs documents stored in a Y.Map |
| Presence & cursor awareness | Seeing who's online and where they're editing is expected (Replit Multiplayer, VS Code Live Share cursors) | MEDIUM | Yjs awareness protocol handles this natively. Need to render colored cursors + selection ranges in Monaco overlay |
| Code execution (single-file) | CoderPad, Replit, Google Colab all execute code; a coding platform that can't run code is broken | HIGH | Judge0 CE for 10+ languages. Self-hosted Docker container. Rate limiting must be visible to avoid user confusion |
| User accounts with OAuth | Every platform requires login; GitHub + Google OAuth is the standard | LOW | Clerk handles this. Webhook to upsert users in local Supabase DB |
| Room/Project creation and sharing | Users need to create workspaces and invite others via link | MEDIUM | Room CRUD. Invite links with optional expiry. Public/private room visibility |
| In-room chat | Replit Multiplayer includes chat; live coding without communication is incomplete | LOW | Socket-based chat with emoji reactions. Low complexity, high UX impact |
| Syntax highlighting | Even basic pastebins have this; code editor without highlighting is non-starter | LOW | Monaco Editor provides this out of the box for 40+ languages |
| Session persistence (code doesn't disappear) | Users expect their work to be there when they return | MEDIUM | Yjs document persistence via y-indexeddb (client) + Supabase snapshots (server). Auto-save on close |

### Differentiators (Competitive Advantage)

Features that set Kodepad apart from Replit, CodeSandbox, Codespaces, and CoderPad. These align with the core value proposition from PROJECT.md.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **Spectate with configurable delay (5-60s)** | Creates a "live streaming" audience experience like Twitch for coding. No other coding platform offers delayed spectating. Spectators watch without disrupting the editor | MEDIUM | Yjs awareness updates are timestamped; replay editor state with N-second buffer. Default 7s delay. Anonymous spectating without login is a key UX win |
| **Contribution/Approval flow (shadow docs + diff review)** | Unique to Kodepad. Spectators request to contribute, edit in isolated shadow documents, owner previews diffs and approves/rejects. Bridges the gap between live collaboration and PR review | HIGH | Shadow documents are separate Yjs documents that aren't merged into the main doc until approved. Diff view uses Monaco diff editor. This is the novel feature — no existing platform combines live collaboration with permission-gated contribution approval |
| **College-verified communities + rooms** | GitHub Education verification model applied to real-time coding rooms. Creates trusted spaces for students. Two-track verification (institution admin + student email domain) | MEDIUM | Domain-based verification: check email domain against approved list + DNS TXT record for institution-initiated. College-specific room discovery, leaderboards, events |
| **Line-range locks** | Room owner can lock specific line ranges to prevent accidental overwrites during collaborative editing. Like "file locking" but granular | MEDIUM | Yjs struct-based approach: track locked ranges in Y.Map, enforce on editor write operations. Owner can set/remove proactively. No other platform offers per-line locks |
| **Session recording + replay** | Records all keystrokes, cursor movements, and edits for full session replay. Timeline scrubbing. CoderPad has keystroke playback for interviews; Kodepad applies it to collaborative learning | HIGH | Use rrweb for DOM-level recording + Yjs document snapshots for code-level playback. Replay shows editor state at any point in the timeline. Can scrub forward/backward |
| **AI assistance with visual labeling (amber gutter icon)** | AI-generated code is visually distinguished from human-written code with an amber gutter icon. Academic integrity feature. Gemini Flash (free tier) + Gemini Pro (paid) via Google AI, Groq for ghost text latency-critical autocomplete | MEDIUM | SSE streaming for AI responses. Amber icon = AI-generated content marker. Transparent AI labeling builds trust, especially for education use case |
| **Showcase mode (publish recording as tutorial)** | Convert session replays into shareable, interactive tutorials. A published recording becomes a navigable code walkthrough | MEDIUM | Wraps session replay in a read-only viewer with step annotations. Published as a sharable URL. Bridges the gap between live coding and async learning |
| **Contribution flow promotes spectator to collaborator** | After N approved contributions, a spectator can be promoted to collaborator (full edit access). Gamification of trust | LOW | Counter on approved contributions. Owner-configurable threshold (default 3). Once promoted, no more shadow doc overhead |
| **Challenge rooms (interview mode)** | Pre-configured rooms for technical interviews. Timer, question bank, execution output tracked. Interviewer sees live typing but candidate sees delayed spectating | MEDIUM | Combines spectating delay + execution + optional recording into a structured interview flow |
| **Public profiles with coding stats + pinned portfolio items** | Each user gets a public profile showing coding activity, pinned rooms/repos, linked competitive programming accounts. Like GitHub profile README but for live coding | LOW | Profile data from Supabase. Pinned items are references to rooms or GitHub repos. CP account links verified by username |
| **AI-generation report export** | Per-session PDF export of all AI-generated code with timestamps. Academic integrity — students can submit alongside assignments to show what was AI-assisted | LOW | Aggregates AI gutter markers + timestamps into a report. Simple PDF generation library |

### Anti-Features (Commonly Requested, Often Problematic)

Features that seem valuable but create disproportionate complexity, degrade the core experience, or conflict with the product's identity.

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| **Mobile code editing** | Users want to code from their phone/tablet | Monaco Editor is not designed for mobile touch input. Code editing on mobile has terrible UX. Adds significant QA + UI work for marginal usage. Out of scope per PROJECT.md | Read-only mobile spectating is sufficient. User can view code, chat, watch replays on mobile |
| **Native mobile/desktop apps** | Users want "app store" presence and push notifications | Desktop Electron wrapper adds maintenance burden. Mobile apps require entirely separate codebase. Solo developer cannot maintain 4 platforms | Web-only MVP. PWA wrapper post-launch for mobile. Desktop via browser is the primary target |
| **Full Git clone/push/pull in browser** | Users want version control natively in the editor | Browsers cannot run git directly. WASM git exists but is slow and unreliable. Adds auth complexity (SSH keys, GitHub tokens) | GitHub import/export API. VFS snapshots of repo state. Contribution flow replaces PR workflow for live coding |
| **In-app video/voice chat** | Users want to talk while coding | Real-time audio/video is a completely different engineering domain. Requires WebRTC, SFU server, significant bandwidth. Zoom/Discord already solve this well | In-room chat + external tool integration. Users can open Discord/Meet separately |
| **Real-time collaborative terminal** | Users want to share a terminal session | Shared terminal is inherently dangerous (one user can rm -rf). Requires deep PTY multiplexing. Adds security surface area | Each user has their own execution sandbox. Results are visible to all. No shared terminal |
| **Replit-style AI Agent (autonomous coding)** | Users want AI to build features autonomously | Autonomous AI agents are extremely complex to implement well. They introduce non-deterministic behavior, security risks, and need significant compute resources | Kodepad's AI is assistive (explanations, completions, suggestions), not autonomous. AI output is clearly labeled |
| **Unlimited free execution** | Users want to run code for free | Judge0 CE execution costs CPU/memory on the server. Without limits, a single user can DoS the platform | Rate limits displayed to users. Free tier: X executions/min. Pro: higher limits. Rate limit info is exposed in the UI |
| **Social feed / timeline** | Users want a "what's happening" feed | Social feeds create moderation requirements, content policy, spam, and a whole separate product surface area | Room discovery feed (Live Now, Trending) is content-agnostic — shows rooms, not personal posts |
| **Auto-scaling infrastructure** | Users expect instant scale to millions | Horizontal scaling is complex and expensive. A solo developer cannot maintain Kubernetes clusters | Single Droplet with PM2 for first 1,000 users. Vertical scaling as needed. Revisit at product-market fit |

## Feature Dependencies

```
Real-time collaborative editing (Yjs CRDT)
    ├──requires──> Yjs document persistence (Supabase)
    ├──requires──> Yjs awareness protocol for presence
    │                  └──enhances──> Spectate with delay (timestamps on awareness updates)
    └──enhances──> Contribution/approval flow (shadow docs = separate Yjs documents)
                         ├──requires──> Multi-file editor (shadow docs need their own file tree)
                         ├──requires──> Diff review UI (Monaco diff editor)
                         └──enhances──> Spectator-to-collaborator promotion (counter on approval events)

College verification
    ├──requires──> User accounts with email
    ├──requires──> Domain check logic (institution domain verification)
    └──enhances──> College-specific room discovery + leaderboards

Session recording + replay
    ├──requires──> Real-time collaborative editing (records all edit events)
    └──enhances──> Showcase mode (published replay = tutorial)

AI assistance
    ├──requires──> Real-time collaborative editing (AI operates on the document)
    └──enhances──> AI-generation report export (aggregates AI markers)

Room system
    ├──requires──> User accounts
    ├──requires──> Real-time collaborative editing
    └──enhances──> Room discovery feed

Code execution (Judge0 CE)
    ├──requires──> Docker infrastructure (self-hosted Judge0)
    └──enhances──> Challenge rooms (interview mode needs execution)

Code execution (WebContainers)
    ├──requires──> Chrome/Edge browser (SharedArrayBuffer requirement)
    └──requires──> Node.js runtime in browser (StackBlitz WebContainers integration)

GitHub Import
    ├──requires──> Multi-file editor (imported files populate the file tree)
    ├──requires──> GitHub OAuth (read access token)
    └──conflicts──> Full Git operations (import replaces the need for browser Git)

Billing
    └──requires──> Pro-tier features defined (execution limits, private repos, Gemini Pro, etc.)
```

### Dependency Notes

- **Shadow docs require multi-file editor**: Each contribution request creates a parallel "shadow" file tree. The app must support multiple Yjs documents per room and toggle visibility between main doc and shadow doc state.
- **Spectate delay depends on Yjs timestamps**: The awareness protocol includes timestamps on updates. The spectate view buffers these by N seconds before rendering. This is straightforward architecturally but requires careful UX around "catching up" when the spectator joins mid-session.
- **Session recording depends on edit events**: The Yjs document state at any point in time is deterministic given all edits. Replay = replaying edits in order on a fresh Yjs document. rrweb captures DOM state for rich replay (cursor movements, UI state).
- **College verification depends on email flow**: The verification flow requires a working email dispatch system (Resend). Student-initiated verification sends a code to the .edu email. Institution-initiated verification uses DNS proof of domain ownership.
- **Contribution flow conflicts with unrestricted editing**: If all users are collaborators (unrestricted edit access), there's no need for contribution approval. The two modes are mutually exclusive per-room. A room is either "open collaboration" or "contribution review."

## MVP Definition

### Launch With (Phase 1)

Minimum viable product to validate the Kodepad concept.

- [x] **User accounts** — GitHub/Google OAuth + email/password via Clerk. Anonymous spectating without login
- [x] **Real-time collaborative editing** — Yjs CRDT + y-monaco + y-websocket. Single-file initially, multi-file foundation
- [x] **Presence/cursor awareness** — See who's in the room, where they're editing, colored cursors
- [x] **Room creation + sharing** — Create public/private rooms. Invite via link. Spectate or collaborate
- [x] **In-room chat** — Simple socket-based chat with emoji reactions
- [x] **Code execution (single-file)** — Judge0 CE for 10+ languages. Rate-limited, free tier
- [x] **Ghost text autocomplete (Groq)** — Latency-critical AI completions as inline ghost text (this is the one AI differentiator in MVP)
- [x] **Room persistence** — Code survives browser close. Yjs + Supabase sync
- [x] **Spectate with 7s delay** — Spectator view with configurable delay (5-60s). Anonymous spectating
- [x] **Line-range locks** — Owner locks line ranges; locked lines are read-only for collaborators

Phase 1 is 12 weeks. The emphasis is: real-time editing works reliably, rooms exist, execution works, spectating works. Without these, no user will stay.

### Add After Validation (Phase 2)

Features to add once core real-time collaboration is proven.

- [ ] **Contribution/Approval flow** — Shadow docs, diff review, approve/reject. This is the primary Phase 2 feature
- [ ] **Multi-file editor** — File tree, Yjs shared types for file metadata. Needed for contribution flow
- [ ] **AI Explanation + Suggest Fixes** — Gemini Flash for code explanations and fix suggestions. Amber gutter icon for AI-marked code
- [ ] **College verification** — Domain-based email verification + institution-initiated registration. College-scoped rooms
- [ ] **GitHub Import** — Import public repo contents into a room. File tree + file contents via GitHub API
- [ ] **Room discovery feed** — Live Now, Trending, filtered by language/college

### Future Consideration (Phase 3+)

Features to defer until core loop is validated, college system is running, and contribution flow is proven.

- [ ] **Session recording + replay** — rrweb + Yjs snapshot replay. Requires significant frontend effort
- [ ] **Challenge rooms (interview mode)** — Timer, question bank, structured interview flow
- [ ] **Pro profiles with stats** — Public profile, coding stats, pinned portfolio, CP account links
- [ ] **Showcase mode** — Published tutorials from session replays
- [ ] **WebContainers for JS/TS** — Multi-file Node.js execution in browser. Chrome/Edge only
- [ ] **AI Generation Report Export** — PDF export of AI-assisted code for academic integrity
- [ ] **Billing/Pro tier** — Stripe checkout, feature gating, grace period
- [ ] **College leaderboards + events** — Weekly leaderboards per college, workshops/hackathons
- [ ] **Spectator-to-collaborator auto-promotion** — After N approved contributions

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Real-time collaborative editing (Yjs + Monaco) | HIGH | HIGH (but foundational) | P1 |
| User accounts (Clerk OAuth) | HIGH | LOW | P1 |
| Presence/cursor awareness | HIGH | MEDIUM | P1 |
| Room creation & sharing | HIGH | MEDIUM | P1 |
| In-room chat | MEDIUM | LOW | P1 |
| Code execution (Judge0 CE) | HIGH | HIGH | P1 |
| Ghost text autocomplete (Groq) | HIGH | MEDIUM | P1 |
| Room persistence | HIGH | MEDIUM | P1 |
| Spectate with delay (5-60s) | HIGH | MEDIUM | P1 |
| Line-range locks | MEDIUM | MEDIUM | P1 |
| Multi-file editor | HIGH | HIGH | P2 |
| Contribution/approval flow | HIGH | HIGH | P2 |
| AI explain + suggest fixes (Gemini) | HIGH | MEDIUM | P2 |
| College verification | MEDIUM | MEDIUM | P2 |
| GitHub Import | MEDIUM | MEDIUM | P2 |
| Room discovery feed | MEDIUM | MEDIUM | P2 |
| Session recording + replay | MEDIUM | HIGH | P3 |
| Challenge rooms | MEDIUM | MEDIUM | P3 |
| Public profiles | LOW | LOW | P3 |
| Showcase mode (tutorial publish) | MEDIUM | MEDIUM | P3 |
| WebContainers | HIGH | HIGH | P3 |
| AI generation report export | LOW | LOW | P3 |
| Billing/Pro tier | BUSINESS | MEDIUM | P3 |
| College leaderboards + events | LOW | MEDIUM | P3 |
| Spectator-to-collaborator promotion | LOW | LOW | P3 |

**Priority key:**
- **P1**: Must have for launch (Phase 1). Without these, the product doesn't work or users leave immediately
- **P2**: Should have, add when core is stable (Phase 2). Significant value but requires P1 to exist
- **P3**: Nice to have, post-PMF (Phase 3+). Defer until user growth validates demand

## Competitor Feature Analysis

| Feature | Replit | CodeSandbox | GitHub Codespaces | VS Code Live Share | CoderPad | Google Colab | Kodepad |
|---------|--------|-------------|-------------------|--------------------|----------|-------------|---------|
| Real-time co-editing | Multiplayer (CRDT) | Live sessions | VS Code Live Share via extension | Built-in (OT-based) | Live coding | Google Docs-style | Yjs CRDT + y-monaco |
| Multi-file editor | Yes (full IDE) | Yes (file tree) | Yes (full VS Code) | Yes (project tree) | Yes | Notebook cells | Yes (Phase 2) |
| Cursor/selection awareness | Yes | Yes | Yes | Yes | Yes | No | Yes (Yjs awareness) |
| Code execution | Yes (full deployment) | Yes (previews) | Yes (container) | Local only | Yes (single-file) | Yes (GPU/TPU) | Judge0 CE + WebContainers |
| Spectate with delay | No | No | No | No | No | No | **Yes (unique)** |
| Contribution/approval flow | No (all-or-nothing edit) | No | No (PR-based) | No | No | No | **Yes (unique)** |
| AI assistance | Ghostwriter (built-in) | Boxy AI | GitHub Copilot | GitHub Copilot | AI Integrity Toolkit | Gemini | Gemini + Groq |
| AI output labeling | No | No | Copilot does not label | Copilot does not label | No | No | **Amber gutter icon (unique)** |
| College verification | No | No | GitHub Education | No | No | Google Workspace Edu | **Domain-based (unique)** |
| Session recording | No | No | No | No | Keystroke playback | Version history | **rrweb + Yjs replay** |
| Line-range locks | No | No | No | No | No | No | **Yes (unique)** |
| In-room chat | Yes | No | No | Yes (audio calls) | No | Comments | Yes |
| Room types | Repls (projects) | Sandboxes + Devboxes | Repos + Codespaces | Sessions | Interview sessions | Notebooks | Public, Private, College, Challenge |
| Offline support | Yes (mobile app) | No | No | No | No | No | No |
| GitHub import | Via Git | Native | Native | No | No | Via Drive | Via GitHub API |
| Deployment | Built-in | Built-in | Dev containers | No | No | No | No (focus on learning) |
| Mobile support | Mobile app | Web read-only | Web read-only | No | No | Yes | Read-only spectating |
| Autocomplete AI | Ghostwriter | Boxy | Copilot | Copilot | No | Gemini | Groq (sub-100ms) |
| Pricing | Free + $25/mo | Free + $15/mo | Free 60h/mo + $ | Free (VS Code) | $25/slot/mo | Free + Colab Pro | Free + Pro (TBD) |

## Market Positioning

Kodepad occupies a space that no existing product fills:

- **Replit** is closest cousin but has no contribution flow, no spectate delay, no college rooms, and no AI labeling. Replit positions as "build and deploy" — Kodepad positions as "learn and collaborate."
- **CodeSandbox** is pivoting away from sandboxes toward Devboxes but sunsetting repo support in July 2026. No education angle.
- **GitHub Codespaces** is enterprise dev environments. Powerful but heavy. Requires GitHub account, no anonymous access, no learning-specific features.
- **VS Code Live Share** is great for pair programming but requires VS Code installation. Browser-only is Kodepad's advantage.
- **CoderPad** is interview-only. No community, no college, no spectating. Expensive per-slot pricing.
- **Google Colab** is notebook-focused (not code editor), limited to Python, no real-time cursor sync.

**Kodepad's wedge:** The combination of live spectating (Twitch-for-code) + permission-gated contribution (GitHub-merge-for-live-coding) + verified college communities is entirely unique. No competitor offers all three.

## Sources

- Replit collaboration page: https://replit.com/collaboration
- CodeSandbox features: https://codesandbox.stream/features
- GitHub Codespaces overview: https://github.com/features/codespaces
- VS Code Live Share: https://visualstudio.microsoft.com/services/live-share/
- CoderPad features: https://coderpad.io/features/
- Google Colab collaboration: https://www.oxfordhomestudy.com/OHSC-Blog/colab-collab
- Yjs CRDT documentation: https://docs.yjs.dev/
- Yjs awareness protocol: https://docs.yjs.dev/api/about-awareness
- rrweb session replay: https://rrweb.com/
- Liveblocks Yjs + Monaco setup: https://liveblocks.io/docs/get-started/yjs-monaco-react
- StackBlitz WebContainers: https://webcontainers.io/
- GitHub Education student verification: https://docs.github.com/en/education/explore-the-benefits-of-teaching-and-learning-with-github-education
- Replit vs StackBlitz comparison (2026): https://www.lowcode.agency/blog/replit-vs-stackblitz
- CoderPad integrity toolkit: https://codebrewtools.com/blogs/best-ai-native-technical-interview-platforms-2026

---
*Feature research for: Kodepad (browser-based collaborative coding platform)*
*Researched: 2026-07-08*
