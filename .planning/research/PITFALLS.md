# Pitfalls Research

**Domain:** Browser-based real-time collaborative coding platform
**Project:** Kodepad
**Researched:** 2026-07-08
**Confidence:** HIGH

## Critical Pitfalls

### Pitfall 1: Self-Hosted Judge0 CE Sandbox Escape Leading to Full Host Compromise

**What goes wrong:**
An attacker submits carefully crafted code that escapes the Judge0 sandbox, gains root access on the Docker container, mounts the host filesystem, and takes over the single DigitalOcean Droplet that hosts the entire Kodepad platform. All user data, database credentials, API keys, and session recordings become accessible to the attacker.

**Why it happens:**
Three critical CVEs (CVE-2024-28185 CVSS 10.0, CVE-2024-28189 CVSS 10.0, CVE-2024-29021 CVSS 9.1) were discovered in Judge0 CE versions before 1.13.1. The root causes are:
- The `isolate` binary runs in privileged Docker mode, allowing symlink-based file writes outside the sandbox (CVE-2024-28185)
- The `chown` command on untrusted files enables symlink attacks to write arbitrary files (CVE-2024-28189)
- Default configuration permits SSRF to the internal PostgreSQL database, which can be weaponized via column-type alteration for command injection (CVE-2024-29021)
- The project runs on a single Droplet with no network isolation between Judge0 containers and the main application

**How to avoid:**
- Pin Judge0 CE to version 1.13.1 or later immediately -- never use `latest` tag
- Run Judge0 in a separate Docker network from the main application database
- Remove the `--privileged` flag from the Judge0 isolate container if possible; use `--security-opt no-new-privileges` and drop all capabilities
- Apply strict resource limits (CPU, memory, filesystem writes) to execution containers via Docker Compose resource constraints
- Use a read-only root filesystem for execution containers
- Isolate Judge0 behind an internal-only API gateway that validates and rate-limits submissions
- Never expose the Judge0 API directly to the internet -- proxy it through the Kodepad backend which validates authentication first
- Run a separate, dedicated Droplet for Judge0 if budget allows (breaks the single-point-of-failure pattern)
- Set up Docker audit logging and monitor for unusual filesystem writes or privilege escalation attempts

**Warning signs:**
- Judge0 version is `latest` or older than 1.13.1 in Docker Compose configuration
- The `isolate` container runs with `privileged: true`
- Judge0 API is directly accessible from the internet without authentication
- No rate limiting on code execution endpoints
- Docker Compose file shows Judge0 on the same network as the Postgres database
- Unusual CPU spikes or filesystem writes from the Judge0 container

**Phase to address:**
Phase 1 (MVP) -- code execution is a core feature; security must be baked in from day one. Cannot be retrofitted after launch.

---

### Pitfall 2: Yjs CRDT Document Corruption Under Concurrent Multi-File Editing

**What goes wrong:**
Multiple users editing the same file or across multiple files simultaneously produce silent data corruption -- characters appear in wrong positions, deletions resurrect deleted text, or entire code blocks disappear without error messages. Because CRDT corruption propagates to all connected clients, the damage becomes irreversible once synced.

**Why it happens:**
Several subtle Yjs API misuses cause data corruption that only manifests under concurrent editing:
- Storing complex objects as elements inside `Y.Array` leads to data loss when items are reordered concurrently
- Mutating a plain JavaScript object after passing it to `Y.Map.set()` -- changes don't propagate, causing divergence
- Using `new Y.Map()` instead of `doc.getMap()` creates disconnected data that never syncs to peers
- Missing `trackedOrigins` on undo operations causes a user's undo to revert other users' edits too
- Performing multiple mutations outside a `Y.transaction()` creates excessive sync traffic and exposes intermediate states
- Concurrent inserts at the same cursor position produce interleaved characters that sometimes don't resolve correctly in code context (var iable names split across users)

**How to avoid:**
- Use flat data structures: store file metadata in `Y.Map` with string IDs, keep file ordering in a separate `Y.Array` of ID references only -- never embed objects directly in arrays
- Always treat objects passed to `set()` as immutable -- create new copies for every update
- Always use `doc.getMap()`, `doc.getArray()`, `doc.getText()` -- never instantiate `Y.Map` or `Y.Array` directly
- Wrap all related mutations in `Y.transaction()` blocks -- batch-oriented, not operation-oriented
- Implement undo with `trackedOrigins` scoped per user -- create a unique origin string per user and pass it to `undoManager.addToScope()`
- Set up per-file `Y.Text` types rather than one giant document -- reduces conflict surface area
- Test concurrent editing under realistic conditions (3+ users typing simultaneously at same cursor position) using automated Playwright/Cypress tests
- Implement a document health check endpoint that verifies CRDT structure integrity

**Warning signs:**
- Yjs code uses `new Y.Map()` or `new Y.Array()` anywhere
- Objects are passed to `set()` without defensive copying first
- Undo functionality doesn't pass `trackedOrigins`
- Multiple mutations happen outside transaction blocks
- No automated tests exist for concurrent editing scenarios
- Users report "text I deleted came back" or "my cursor jumped to wrong position"

**Phase to address:**
Phase 1 (MVP) -- CRDT setup is foundational; fixing corruption post-launch requires data migration or manual repair.

---

### Pitfall 3: Gemini Free Tier Rate Limits Becoming a Hard Ceiling Under Multi-User Load

**What goes wrong:**
Kodepad's AI features (code explain, suggest fixes, generate tests, ghost text autocomplete) all share a single Gemini API free tier quota: approximately 10-15 RPM (requests per minute) and 1,500 RPD (requests per day) across all users. Once 5-6 active users each trigger 2-3 AI requests within a minute, the entire platform's AI features silently fail (HTTP 429 errors). Users see broken AI features with no explanation, generating support requests and frustration.

**Why it happens:**
The Gemini API free tier rate limits apply per API key, not per user. A solo developer targeting $0/month infrastructure naturally uses the free tier, which caps at roughly 10 RPM / 1,500 RPD for Gemini 2.5 Flash. Ghost text autocomplete (via Groq) has separate limits but the main AI features all route through the same Gemini API key. The Kodepad spec plans AI features for every user interaction -- code explanation, fix suggestions, test generation, ghost text -- which means a single active room with 4-5 collaborators can exhaust the daily quota in under 30 minutes of heavy use.

**How to avoid:**
- Implement an AI request queue with per-user rate limiting and a visual "AI capacity" indicator
- Cache AI responses aggressively: identical code blocks produce identical explanations (cache key = hash of code + prompt template)
- Introduce exponential backoff with user-facing queue position display ("AI is thinking -- position 3 in queue")
- Prioritize AI requests: ghost text autocomplete > code explanation > test generation, and drop low-priority requests under load
- Pre-generate common explanations for standard patterns (loops, closures, async/await) client-side
- Set up a fallback chain: if Gemini returns 429, try Groq (if appropriate), then degrade gracefully with a user message
- Implement request deduplication: if two users ask to explain the same function within a short window, serve one response to both
- Add a "Pro tier" upsell path: free users get limited AI calls per session, Pro users get Gemini 2.5 Pro with higher limits
- Monitor API quota consumption in real-time and surface warnings to the developer dashboard

**Warning signs:**
- No AI response caching layer exists in the architecture
- No per-user rate limiting on AI features
- Every keystroke triggers a ghost text API call (ghost text should be debounced with a 300ms minimum delay)
- No queue or throttling mechanism for AI requests
- Quota monitoring dashboard not built into Phase 1

**Phase to address:**
Phase 1 (MVP) -- AI features are part of the core product; rate limit handling must be designed before shipping.

---

### Pitfall 4: WebSocket Connection State Loss on Droplet Restart or PM2 Reload

**What goes wrong:**
The single DigitalOcean Droplet restarts (OS update, OOM kill, PM2 reload), all WebSocket connections drop simultaneously. Upon reconnection, clients fail to restore their collaborative state -- in-flight edits are lost, cursor positions reset, awareness data vanishes, and the Yjs sync protocol takes 30-60 seconds to re-sync the full document state. Users experience dropped edits, broken collaboration flow, and confusion about whether their changes were saved.

**Why it happens:**
The y-websocket reference implementation keeps all Yjs document state in memory. When the server process restarts, in-memory state is lost. Y-leveldb persistence provides crash recovery, but:
- On first connection after restart, every client receives a full document sync simultaneously, creating a thundering herd
- The WebSocket provider has no reconnection backoff by default -- all clients reconnect instantly, overwhelming the server
- In-flight edits not yet persisted (Yjs persists periodically, not on every keystroke) are permanently lost
- The single Droplet has no redundancy; any restart causes total service interruption
- PM2 cluster mode with multiple processes requires sticky sessions for WebSockets, which y-websocket doesn't handle natively

**How to avoid:**
- Implement WebSocket reconnection with exponential backoff (1s initial, 30s max, +/- 500ms random jitter) on every client
- Persist Yjs document state through y-leveldb or a custom Supabase persistence layer on every transaction, not on a timer -- use `ydoc.on('update', ...)` to write each update to the database
- Implement a graceful shutdown handler that drains WebSocket connections, persists pending state, and holds the process open until all clients are notified
- Add a connection health probe that checks Redis-backed awareness state to detect stale connections
- Run the y-websocket server with `pm2` in fork mode (not cluster) to avoid sticky-session issues, or use Redis for cross-process state sharing
- Implement a room state recovery endpoint that returns the last known good state so clients can restore cursors, selection, and UI state
- Use Supabase's real-time capabilities as a fallback notification channel when WebSocket reconnection is slow

**Warning signs:**
- y-websocket configured without any persistence layer (no y-leveldb, no custom persistence)
- No WebSocket reconnection logic on the client -- default `new WebsocketProvider()` with no options
- Server restart loses in-flight edits in testing
- No graceful shutdown handler for WebSocket server
- PM2 configured in cluster mode without sticky-session middleware

**Phase to address:**
Phase 1 (MVP) -- connection resilience is a baseline expectation; cannot ship without reconnection.

---

### Pitfall 5: Session Recording Storage Costs Growing Unbounded on Single Droplet

**What goes wrong:**
Kodepad's session recording feature (RECORD-01 through RECORD-03) automatically records all edits and interactions using rrweb or a similar DOM-recording approach. After a few weeks of active use, recording data fills the Droplet's disk (typically 25-50 GB on a basic plan). The platform either runs out of disk space, crashes Postgres, or incurs unexpected storage costs. There's no retention policy, no compression strategy, and no cost model for how much storage a single recording session consumes.

**Why it happens:**
- rrweb recordings are JSON event streams -- a 30-minute coding session can generate 5-15 MB of recording data depending on interaction density
- Each room generates one recording per session; with 50 rooms doing 2 sessions/day, that's 100 recordings/day at ~10 MB each = 1 GB/day
- At 30 GB/month, the Droplet's disk (typically 25-50 GB on a $6/mo plan) fills within 3-6 weeks
- There's no tiered storage or cold storage budget -- everything lives on the Droplet's SSD
- The spec requires "timeline scrubbing" and "publish recording as tutorial" which implies indefinite retention for published recordings
- No cost-per-recording metric is tracked; the solo developer discovers the disk is full when Postgres crashes

**How to avoid:**
- Define a retention policy explicitly: unpublished recordings expire after 30 days; published tutorials are retained indefinitely but this is an explicit design decision
- Compress recordings server-side using gzip or brotli before storage (JSON compresses well, typically 5-10x reduction)
- Store recordings in a blob store (DigitalOcean Spaces provides 250 GB free with Student Pack, or backblaze B2 at $0.006/GB/month) instead of the Droplet's local disk
- Implement a "recording compaction" process that strips redundant events (e.g., every cursor move doesn't need to be stored for replay -- sample at 5 fps instead of full fidelity)
- Give users control: "Delete recording after session" checkbox, "Recording quality: High/Standard/Low" selector that controls event sampling rate
- Add a disk usage dashboard that projects "days until full" based on current recording rate
- Set an aggregate storage limit per room or per user tier (free users get 5 recordings stored, Pro users get unlimited)
- Compress awareness events during recording -- cursor positions at 60fps aren't needed for replay; 5fps is sufficient

**Warning signs:**
- Recording data is stored on the Droplet's local filesystem rather than object storage
- No retention policy document exists for recordings
- No compression step in the recording pipeline
- No storage cost projection in the roadmap
- Each keystroke and cursor movement is recorded at full fidelity without sampling

**Phase to address:**
Phase 2 -- session recording is not in Phase 1 (MVP), so the storage strategy must be designed before implementation begins in Phase 2.

---

### Pitfall 6: Spectate Delay Bypass via Side-Channel Information Leakage

**What goes wrong:**
The spectate feature (ROOM-05) implements a configurable delay (5-60s, default 7s) between the collaborator editing and the spectator seeing the changes. However, the architecture leaks real-time information through other channels:
- Yjs awareness protocol broadcasts cursor positions and selections in real-time with no delay
- In-room chat (ROOM-07) shows real-time messages
- The room "Live Now" status and active collaborator count are visible immediately
- A spectator can infer what code is being typed from the real-time cursor movement visible through awareness events

This means the spectate delay feature is fundamentally broken for competitive coding or interview scenarios where the delay is intended to prevent cheating.

**Why it happens:**
The Yjs awareness protocol is designed for real-time collaboration -- it broadcasts cursor position, selection ranges, and presence information with every update. The architecture specifies a delay on document content sync but doesn't consider that awareness data leaks the same information. A spectator can watch the cursor position and infer what line is being edited, what code is being selected, and at what speed the collaborator is typing.

Additionally, the room presence feed (ROOM-10) shows collaborator activity status, and in-room chat reveals the collaborator is present -- making the delay feel inconsistent to users.

**How to avoid:**
- Apply the same delay to awareness data: buffer awareness updates for the configured delay period before forwarding to spectators
- Remove cursor and selection display entirely from the spectator view (harder but more honest)
- Add a "stealth mode" toggle for collaborators: when enabled, no awareness data is shared with spectators
- Consider the ethical design question: is a delay sufficient for cheat prevention, or does this create a false sense of security?
- Document the limitation clearly: "Spectate delay hides code content but real-time activity indicators still show collaborator presence"
- For interview/competitive scenarios, consider a "read-only" room type where spectators see nothing until the room owner publishes a snapshot

**Warning signs:**
- Yjs awareness data is broadcast to all room participants including spectators with no filtering
- Cursor positions and selection highlights appear in spectator view immediately
- No awareness delay implementation exists in the architecture
- The spectate delay feature is marketed as a "privacy" or "anti-cheating" feature

**Phase to address:**
Phase 1 (MVP) -- must be correct at launch or users will immediately notice the feature is broken.

---

### Pitfall 7: College Verification Fraud via Disposable .edu Email Addresses

**What goes wrong:**
The college verification system (COLLEGE-01 through COLLEGE-06) relies on domain-based email verification. Attackers obtain temporary .edu email addresses through various means (compromised university accounts, alumni addresses still active, or universities that issue .edu addresses to non-students). They gain access to college-scoped rooms, view college-specific content, and potentially impersonate students. The leaderboard system becomes gamified by non-students with programming skills who verify into the wrong college.

**Why it happens:**
- Some universities issue `.edu` email addresses to alumni, staff, affiliates, and contractors -- not just current students
- Compromised university email accounts are sold on dark web marketplaces for exactly this purpose
- The verification relies on a single-factor (email access) which is the weakest form of identity proof
- There is no ongoing reverification: once verified, the user retains college status indefinitely
- No rate limiting on verification attempts allows brute-forcing common university email patterns

**How to avoid:**
- Implement two-factor verification: email code + additional proof (university portal screenshot, student ID number format validation, or GitHub education pack linkage)
- Add periodic reverification: re-send verification email every 6 months; expired verifications lose college access privileges
- Maintain a blocklist of known problematic domains (universities known to issue .edu addresses too liberally)
- Rate-limit verification attempts per IP and per email domain (max 3 attempts per domain per hour)
- Implement moderator review for suspicious verifications: flag users who verify from multiple universities, or who verify then immediately change their display name
- Add a "report fake student" feature in college rooms so the community can flag fraudulent accounts
- Log all verification attempts with IP, user agent, and timestamp for forensic analysis
- Consider using a third-party .edu validation service (Hunter.io, BillionVerify) that checks whether the email is actually deliverable and associated with a real student

**Warning signs:**
- Users can verify with any .edu email with no additional checks
- No reverification mechanism exists
- A single user is verified at multiple universities
- University email accounts are verified from IP addresses geographically distant from the university
- No rate limiting on verification attempts

**Phase to address:**
Phase 3 -- college features launch in Phase 3, so verification design must be completed before then.

---

### Pitfall 8: Solo Developer Scope Creep and Burnout on 36-Week Timeline

**What goes wrong:**
The solo developer takes on too many features simultaneously, underestimates integration complexity, and hits the 36-week milestone burnt out with an unfinished product. The Yjs + WebSocket + Judge0 + AI pipeline has too many moving parts to debug simultaneously. The developer spends weeks on CRDT integration, then realizes the collaboration features don't work with the spectate delay, the AI quotas are exhausted, and the session recording storage isn't designed. Motivation crashes, the project stalls, and the Student Pack credits expire before launch.

**Why it happens:**
- The requirements list 75+ distinct features across 14 categories -- far more than a single developer can ship in 36 weeks
- Each requirement seems simple in isolation but has hidden complexity: "Spectate with configurable delay" requires CRDT awareness filtering, WebSocket permission gating, and per-room configuration
- Yjs + Monaco + WebSocket + Judge0 + AI + Session Recording is a stack with no single developer likely having deep experience in all six domains
- Solo development has no "bus factor" -- any personal or health interruption freezes the entire project
- The $0/month budget means no safety net for unexpected costs (AI quota upgrades, additional Droplets for Judge0 isolation, storage overages)
- There's no scope gating mechanism -- every feature request seems reasonable until it's 1 AM and three integrations are broken

**How to avoid:**
- Strictly enforce the 4-phase plan: Phase 1 = bare MVP (auth + single-room CRDT editing + Judge0 for 10 languages + basic AI explain). No session recording, no college, no contributions in Phase 1
- Define a "hard stop" scope for each phase: list the 5-7 features that must work for the phase to be "done"; anything else is explicitly deferred
- Build the integration cookbook first: a working prototype with Yjs + Monaco + WebSocket + one file before adding any other feature. Validate the core stack works before building on top of it
- Use feature flags for everything: every new feature behind a flag so incomplete work doesn't block deployment
- Implement a weekly "trim" ritual: review the feature list and cut anything that isn't essential to the current phase's thesis
- Set a 6-week checkpoint: if Phase 1 isn't demonstrably working (auth + editing + execution in a single room) by week 6, cut scope aggressively
- Automate backups of the Droplet and database with a simple daily cron -- losing a week of work to a corrupted disk is devastating for a solo developer
- Use a single "integration playground" room for development -- test all features together, not in isolation

**Warning signs:**
- More than 3-4 feature categories are being built simultaneously
- The developer is working on Yjs integration and Judge0 setup and AI features in the same week
- No single end-to-end working flow exists ("everything is connected but nothing works")
- Feature count grows faster than completed features
- The developer reports working on "infrastructure" for two weeks without shipping user-facing value

**Phase to address:**
All phases -- this is a meta-pitfall that must be actively managed throughout the entire project. Phase 1 is the most dangerous because that's when the entire stack is first integrated.

---

## Technical Debt Patterns

Shortcuts that seem reasonable but create long-term problems for a collaborative coding platform.

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Using `latest` tag for Judge0 Docker image | Easy setup, no version pinning needed | Unpredictable behavior on image pull; sandbox escape CVEs silently introduced | Never -- always pin to a specific version |
| Single Y.Doc for all room state (code + awareness + metadata) | Simple to implement | Awareness update floods trigger full-document observers; cannot selectively sync; garbage collection is all-or-nothing | Only for MVP prototype; must split before Phase 2 |
| No Yjs persistence layer (rely on server memory only) | Fastest possible implementation, no DB overhead | All room state lost on server restart; no crash recovery | Never -- even in MVP, data loss is unacceptable |
| Storing recordings on Droplet local disk | Zero additional cost or setup | Disk fills unpredictably; no backup; no migration path | Only for pre-launch testing; never for production |
| Single Gemini API key for all users, no rate-limit handling | Simple to integrate, no queue infrastructure | First active room exhausts daily quota for all users | Never -- must have per-user throttling from day one |
| No automated tests for concurrent editing | Save days of test setup upfront | CRDT corruption bugs discovered only in production; extremely hard to reproduce and fix | Never -- this is the highest-risk silent failure mode |
| All WebSocket state in process memory, no Redis | Simpler deployment, fewer moving parts | Cannot scale beyond single process; all state lost on restart | Acceptable for Phase 1 MVP if persistence is added in Phase 2 |
| Cursor position broadcast on every `mousemove` event | Most responsive cursor experience | 30-60 awareness updates/second per user; bandwidth and CPU waste for non-collaborator viewers | Never -- always throttle to 10-15 updates/second max |

---

## Integration Gotchas

Common mistakes when connecting to external services in a collaborative coding platform.

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| **Clerk Auth + WebSocket** | Authenticating at HTTP level but not validating WebSocket connections | Validate JWT token on WebSocket upgrade handshake; close connection with status 1008 if invalid |
| **Yjs + Monaco** | Using default y-monaco binding without configuring undo scope | Configure `UndoManager` with `trackedOrigins` per user immediately after binding; otherwise undo affects all users |
| **Yjs + Supabase** | Using Supabase Realtime as the Yjs sync transport directly | Supabase Realtime is not a CRDT transport; use y-websocket for sync, use Supabase only for persistence and room metadata |
| **Judge0 + Kodepad Backend** | Passing user input directly into Judge0 submission API without sanitization | Validate file extension, file size (max 64KB), execution timeout, and character encoding before forwarding to Judge0 |
| **Gemini API + SSE** | Assuming streaming SSE responses always complete; no timeout handling | Set a 30-second timeout on Gemini SSE streams; handle partial responses gracefully (serve what arrived) |
| **Groq + Ghost Text** | Using Groq API for full-code responses instead of inline completions | Groq is for latency-critical short completions (sub-300ms); route full explanations and test generation through Gemini |
| **GitHub OAuth + Room Import** | Importing entire repository contents into a single Y.Doc | Import each file into a separate Y.Text type; use a lazy-loading pattern for the file tree (GITHUB-01) |
| **DigitalOcean Spaces + Recordings** | Streaming recording data directly to Spaces on every event | Batch recording events client-side (every 5 seconds or 100 events) and upload as chunks to minimize PUT requests |
| **Stripe Billing + Pro Features** | Checking subscription status only at login | Verify subscription on every Pro-gated API call via webhook-refreshed cache (Grace period from BILLING-03) |
| **Redis + Yjs Awareness** | Storing awareness data with no TTL | Set a TTL of 30 seconds on awareness keys; use Redis `EXPIRE` to clean up stale presence data from disconnected users |

---

## Performance Traps

Patterns that work at small scale but fail as usage grows.

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| **Broadcasting awareness on every cursor move** | High WebSocket bandwidth per user; CPU spikes on server; slow clients | Throttle awareness updates to 10-15 Hz; batch multiple position updates before broadcasting | 20+ concurrent users in a room |
| **Single Y.Doc for entire room (all files in one document)** | Slow sync on room join; full document transferred on every change; no partial loading | Per-file Y.Text types with a lazy-loaded file index in a separate Y.Array | 10+ files in a room or files over 500KB |
| **Synchronous Judge0 execution (blocking until result)** | WebSocket connection pool exhaustion; users waiting for other user's code to finish | Always use Judge0's asynchronous submission mode (`wait=false`) with callback polling or webhook | 3+ concurrent code executions |
| **Polling Supabase for room state changes** | High database read load; stale state between polls; increased Droplet CPU from unnecessary queries | Use Supabase Realtime subscriptions or Redis pub/sub for event-driven updates | 50+ active rooms |
| **No message batching in y-websocket** | Excessive WebSocket frames per second; TCP overhead from many small packets | Batch Yjs updates client-side using `Y.updateMessageSize` (default ~1KB batches are good); only flush on transaction end or debounce timer | 100+ operations per second (rapid typing by multiple users) |
| **Loading entire room history on join** | Slow room join time for rooms with long editing history; high memory on server | Implement incremental sync: send only the latest state snapshot + delta updates since client's last known version | Rooms with 1+ hour of editing history |
| **Atomic broadcasts in large rooms** | Every user receives updates from every other user, even when not editing the same file | Channel-based subscriptions per file: spectator subscribes only to the file they're viewing | 50+ users in a room |
| **No connection pooling for Judge0 database** | PostgreSQL connection exhaustion from many concurrent submissions | Use a connection pooler (PgBouncer) or limit concurrent Judge0 submissions with a queue | 10+ concurrent code executions |

---

## Security Mistakes

Domain-specific security issues beyond general web security for a collaborative coding platform.

| Mistake | Risk | Prevention |
|---------|------|------------|
| **Judge0 isolated network on same Docker network as main DB** | Complete database takeover via SSRF (CVE-2024-29021) | Run Judge0 on a separate Docker network; use API-key authentication between Kodepad and Judge0; never share the same DB network |
| **Allowing arbitrary file upload paths in code execution** | Path traversal to read host system files | Validate file paths against a whitelist of allowed characters; reject paths with `..` or `/` prefix |
| **Per-user code execution with no timeout** | Fork bomb or infinite loop consumes all Droplet CPU | Set Judge0 CPU time limit to 5 seconds max; memory limit to 256MB; wall-clock timeout to 15 seconds |
| **Ghost text autocomplete on every keystroke** | 10x+ API costs from unnecessary calls; API keys exposed in client-side code | Debounce autocomplete with 300ms minimum; use server-side API key proxy, never expose keys to client; rate-limit per user (max 5 completions/minute free, 20/minute Pro) |
| **No rate limiting on room creation** | 10,000 empty rooms created in 5 minutes -- database bloat and discovery feed polluted | Rate limit room creation to 5 per hour per user; require email-verified accounts for room creation |
| **JWT not validated on WebSocket upgrade** | Unauthenticated users connect as collaborators via WebSocket | Validate JWT in the `upgrade` handler; pass token via query parameter or `Sec-WebSocket-Protocol` header; reject with 1008 |
| **Room invite links with no expiry** | Leaked invite links grant permanent access to sensitive rooms | Implement invite link expiry (ROOM-09: default 24h, max 7 days); usage limits (max 10 joins per link); revokable by room owner |
| **AI-generated code not visually marked** | Users copy AI-generated code without attribution, violating academic integrity | Implement AI-02 (amber gutter icon) strictly; include AI-generation metadata in the CRDT document so markers persist across sessions |
| **Exporting AI generation reports without tamper-proofing** | Users modify AI generation logs to claim human-authored code | Sign AI generation reports with a server-side HMAC key; store hash in Supabase for verification (EXPORT-01) |
| **Clerk webhook without signature verification** | Fake user creation via spoofed webhook requests | Verify Clerk webhook signature using `svix` library in the webhook handler; reject unsigned payloads |

---

## UX Pitfalls

Common user experience mistakes in collaborative coding platforms.

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| **Cursor flood in large rooms** | Spectators see 20+ cursors dancing across the screen -- visually overwhelming and distracting | Only show cursors of active collaborators (editing the same file); spectators can optionally toggle "show all cursors" off |
| **Delayed spectate makes room feel broken** | Spectator sees a 7-second old version, types a comment about something that's already changed | Show a visible indicator: "You're viewing with a 7s delay" badge; don't allow chat during delayed viewing to reference code positions |
| **Undo affecting the wrong user's edits** | User hits Ctrl+Z and reverts another user's changes -- trust destroyed | Always use per-user `trackedOrigins` in Yjs UndoManager; clearly label "Undoing your changes" vs "Cannot undo other user's changes" |
| **No typing indicator for collaborators** | Users start typing the same function simultaneously -- conflicting edits and confusion | Show typing indicators in the collaborator list; optionally show "User is typing on line 42" |
| **Room ownership transfer not handled** | Room owner disconnects permanently; remaining users cannot manage room settings | Implement owner transfer on graceful leave; or auto-promote after 5 minutes of owner absence with a confirmation countdown |
| **No offline indicator** | User edits while disconnected, assumes changes are saved, loses work when WebSocket reconnects | Show a persistent "Offline -- changes will sync when reconnected" banner; queue edits locally using Yjs's built-in offline capability |
| **Single-file focus mode vs multi-file confusion** | Collaborators unknowingly edit different files, thinking they're working on the same thing | Show which file each collaborator is currently editing in their cursor indicator; "Active file" tag on collaborators |
| **Judge0 execution queue with no visibility** | Users click "Run" repeatedly because nothing appears to happen | Show execution queue position with estimated wait time; disable the Run button while a submission is pending |
| **No diff preview for contribution flow** | Contributors submit changes without seeing what reviewers will see | Show a side-by-side diff (CONTRIB-02) before the contributor confirms the request; use Monaco diff editor |
| **College leaderboard gamification exploits** | Users game the leaderboard by submitting trivial code rapidly | Limit leaderboard point accumulation per session; weight points by code complexity (lines changed, AST node count) |

---

## "Looks Done But Isn't" Checklist

Things that appear complete but are missing critical pieces in collaborative coding platforms.

- **[ ] CRDT editing:** Looks done when text syncs between two browser tabs on the same machine. Missing: concurrent editing at same cursor position between 3+ users, reconnection after disconnect, sync after server restart, undo without affecting other users, multi-file sync with file switching.
- **[ ] WebSocket connection:** Looks done when a user connects and receives updates. Missing: reconnection with exponential backoff, state recovery after reconnect, awareness data cleanup on disconnect, graceful shutdown handling, ping/pong keepalive, connection pool limits.
- **[ ] Code execution:** Looks done when a simple "Hello World" prints correctly. Missing: timeouts for infinite loops, memory limits for allocation bombs, symlink-based sandbox escape protection, SSRF prevention, concurrent execution queue limits, error handling for all 40+ languages.
- **[ ] AI code explanation:** Looks done when it explains a simple function. Missing: rate limit handling (429 responses), context window management for large files, caching for repeated queries, graceful degradation when API is unavailable, AI-generated code markers (amber gutter icon).
- **[ ] Spectate delay:** Looks done when document content updates are delayed by 7 seconds. Missing: awareness data (cursors, selections) also delayed, chat references to code positions behind the delay, user-visible delay indicator, collaborator count discrepancy.
- **[ ] Contribution flow:** Looks done when a diff preview appears. Missing: conflict detection when main document changes during review, merge of shadow document back to main, role promotion after approval, rejected contribution notification.
- **[ ] Session recording:** Looks done when a recording plays back. Missing: storage retention policy, compression strategy, storage cost projection, recording quality tiers, large session pagination, cursor movement sampling rate optimization.
- **[ ] College verification:** Looks done when .edu email receives a code. Missing: non-student .edu address handling, reverification schedule, verification rate limiting, fraud detection heuristics, leaderboard abuse prevention, moderator review workflow.
- **[ ] Single Droplet deployment:** Looks done when Docker Compose starts successfully. Missing: log rotation configuration, disk space monitoring, OOM handling, automatic container restart, SSL certificate renewal, backup strategy, swap configuration for memory spikes.
- **[ ] AI ghost text autocomplete:** Looks done when text appears as you type. Missing: debouncing (300ms minimum), abort on user continuation, context window management (only last 50 lines), rate limit handling, fallback when Groq is unavailable, per-language ghost text quality validation.

---

## Recovery Strategies

When pitfalls occur despite prevention, how to recover.

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Judge0 sandbox escape | HIGH | 1. Immediately isolate Judge0 Docker network from all other services 2. Rotate all API keys and database credentials 3. Restore last clean database backup 4. Audit all executed code submissions for data exfiltration 5. Patch Judge0 to latest version 6. Rebuild Droplet from scratch |
| Yjs document corruption | HIGH | 1. Identify corrupted document(s) from user reports 2. Restore room state from last known-good database snapshot 3. Manually merge any edits made after the snapshot (replay from y-leveldb history) 4. Roll out fix and verify with automated concurrent editing tests 5. Add document integrity hashing to detect future corruption immediately |
| Gemini API quota exhausted mid-day | MEDIUM | 1. Serve cached AI responses from the response cache 2. Degrade AI features to "unavailable" with friendly message and retry timer 3. Temporarily redirect lower-priority AI calls (test generation) to a fallback model via OpenRouter 4. Implement per-user queue with estimated wait time 5. Add "Pro tier" upgrade upsell to remove limits |
| Droplet out of disk space | MEDIUM | 1. Immediately move recording files to DigitalOcean Spaces 2. Run Docker system prune to recover image/container space 3. Compress old recordings and purge expired ones 4. Set up automated disk usage alerts at 70%, 80%, 90% 5. Add log rotation for all container logs |
| WebSocket server crash (all connections lost) | LOW-MEDIUM | 1. PM2 auto-restarts the process (configure max_restarts to prevent restart loops) 2. Clients reconnect with exponential backoff (configured in Phase 1) 3. Yjs sync protocol recovers document state from persistence layer 4. Awareness data repopulates within 5-10 seconds 5. In-flight edits within the last transaction are recovered; anything in between is lost (accept this gap) |
| College verification fraud discovered | MEDIUM | 1. Revoke college status for all verifications from the compromised domain 2. Add the domain to the blocklist 3. Notify affected room owners 4. Implement additional verification factors 5. Re-verify all existing users with the enhanced flow |
| Stripe billing failure for Pro user | LOW | 1. Stripe webhook signals payment failure 2. Grace period (BILLING-03): maintain Pro access for 14 days 3. Send email notification with retry payment link 4. After grace period, downgrade to free tier with a "Reactivate Pro" prompt 5. Protect user data (recordings, repos) on downgrade -- don't delete |
| Solo developer needs a break / illness | HIGH | 1. Document all running services, API keys, and deployment steps in a single README (do this in Phase 1, not when needed) 2. Pin all Docker images and dependency versions for reproducible builds 3. Automate backup of database to Spaces daily 4. Accept that development slows -- prioritize bug fixes over new features 5. Turn off non-essential services to reduce Droplet cost if needed |

---

## Pitfall-to-Phase Mapping

How roadmap phases should address these pitfalls.

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Judge0 sandbox escape | Phase 1 (MVP) | Docker Compose audit: `privileged: false`, separate network, pinned version >= 1.13.1, no direct API exposure |
| Yjs CRDT corruption | Phase 1 (MVP) | Automated Playwright test: 3 concurrent users typing at same cursor position for 60 seconds, no data loss |
| Gemini free tier rate limits | Phase 1 (MVP) | AI request queue with per-user limits; response cache hit rate > 50%; no 429 errors visible to users |
| WebSocket connection state loss | Phase 1 (MVP) | Server restart test: 5 connected users, kill PM2, verify all reconnect and room state intact within 10 seconds |
| Session recording storage | Phase 2 | Storage cost projection documented; retention policy defined; recordings stored in Spaces, not local disk |
| Spectate delay bypass | Phase 1 (MVP) | Manual test: join as spectator with 10s delay, verify no cursor/selection data visible for 10 seconds |
| College verification fraud | Phase 3 | Penetration test: attempt to verify with expired .edu email, disposable address, and alumni address -- all rejected |
| Solo developer burnout | All phases | Weekly checkpoint: feature count not growing faster than completed features; end-to-end flow exists after 6 weeks |

---

## Sources

- Cloudillo CRDT Pitfalls Documentation: https://docs.cloudillo.org/crdt-design/pitfalls/ (confidence: HIGH)
- Velt.dev "Why CRDT Implementation Fails": https://velt.dev/blog/why-crdt-implementation-fails (confidence: HIGH)
- Judge0 Security Advisory GHSA-q7vg-26pg-v5hr: https://github.com/judge0/judge0/security/advisories/GHSA-q7vg-26pg-v5hr (confidence: HIGH)
- The Hacker News "Sandbox Escape Vulnerabilities in Judge0": https://thehackernews.com/2024/04/sandbox-escape-vulnerabilities-in.html (confidence: HIGH)
- CVE-2024-29021 on NVD: https://nvd.nist.gov/vuln/detail/CVE-2024-29021 (confidence: HIGH)
- Gemini API Rate Limits: https://ai.google.dev/gemini-api/docs/rate-limits (confidence: HIGH)
- Gemini Free Tier Guide (2026): https://www.aifreeapi.com/en/posts/gemini-api-free-tier-complete-guide (confidence: MEDIUM)
- Gemini Rate Limits Guide: https://www.aifreeapi.com/en/posts/gemini-api-rate-limit (confidence: MEDIUM)
- CoddyKit "Common WebSocket Mistakes": https://www.coddykit.com/pages/blog-detail?id=512514 (confidence: HIGH)
- rrweb Session Replay: https://rrweb.com/ (confidence: MEDIUM -- limited quantitative data available)
- Yjs Best Practices (LobeHub): https://lobehub.com/skills/velt-js-agent-skills-yjs-best-practices (confidence: HIGH)
- Yjs y-websocket Documentation: https://docs.yjs.dev/ecosystem/connection-provider/y-websocket (confidence: HIGH)
- y-monaco GitHub Issues: https://github.com/yjs/y-monaco/issues (confidence: MEDIUM -- scattered community reports)
- WebContainers Browser Support: https://webcontainers.io/guides/browser-support (confidence: HIGH)
- StackBlitz WebContainers Docs: https://developer.stackblitz.com/platform/webcontainers/browser-config (confidence: HIGH)

---
*Pitfalls research for: Kodepad -- browser-based real-time collaborative coding platform*
*Researched: 2026-07-08*
