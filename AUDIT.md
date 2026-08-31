Kodepad — Full Codebase Audit

Branch: fix/codebase-audit (cut from main @ 330d4cc) · Baseline verified green: npm run build -w @kodepad/shared + root npm run typecheck both exit 0, so every finding below is pre-existing, not introduced.

Coverage & honesty statement — read this first

The orchestrated multi-agent audit died on account quota (403 pre-consume quota failed), so this is a manual sequential pass. Coverage is uneven and I'm labelling it rather than implying completeness.

┌─────────────────┬──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│      Depth      │                                                                      Areas                                                                       │
├─────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Traced          │ WS/Yjs sync path (client→server→doc→persistence), auth middleware chain, college OTP verification, GitHub integration, room discovery, logging,  │
│ end-to-end      │ rate limiting, Spaces proxy, room line-locks, dependency tree, test suite, env config, migrations-as-files                                       │
├─────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Partial /       │ services/ beyond the files read (rooms, collegeCommunity, contributions, recording, aiUsage, showcase, gemini, cpClients, groq), client (46      │
│ structural only │ files — I checked state/error/loading structure, not every render path), packages/shared/src/types.ts (955 lines), execute.ts, vfs.ts,           │
│                 │ challengeHandler.ts/spectatorDelay.ts beyond the docName check                                                                                   │
├─────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Not done        │ Runtime/dynamic testing, load testing, migration-SQL-vs-query schema drift, DB index/FK review, AI prompt-injection review, N+1 query sweep      │
└─────────────────┴──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

Every finding is tagged CONFIRMED (verified in code, several by executing the actual logic) or NEEDS RUNTIME. Nothing here is a guess presented as fact.

---

1. Codebase understanding

npm-workspaces monorepo: apps/server, apps/client, packages/shared.

Server — Express 4.21 / TS 5.7. Middleware order (apps/server/src/index.ts): helmet(23) → cors(24) → raw-body for webhooks (51) → express.json({limit:'5mb'})(54) → urlencoded(55) → request logging (58) → clerkAuth mounted on /api/v1 (69) → apiRoutes(73) → notFoundHandler(77) → errorHandler(78). ~60 routes across 18 route files. Data access is Supabase via PostgREST (not raw SQL) — which shapes the injection surface into filter-grammar injection rather than classic SQLi. Redis backs rate limiting and OTP throttles.

Real-time — ws/index.ts:70 routes /^\/ws\/room\/([a-zA-Z0-9_-]+)/ into yjsHandler.ts; challenge rooms go to challengeHandler.ts. Yjs docs are held in an in-process map, snapshotted to DB on a 60s interval, with a spectatorDelay wrapper for delayed spectator views.

Client — React 19 / Vite 6 / Tailwind 4 / Monaco 0.55.1, Clerk for auth, useYjs hook binding y-monaco to the WS endpoint.

Auth model — Clerk. Three tiers in use: requireAuth, optionalAuth (public-readable resources), and role gates requireAdmin / requireCollegeAdmin. Room-level authorization goes through verifyOwnership (routes/rooms.ts:86), used at 9 mutation sites.

1. What is already complete

Implemented and working: room CRUD + membership/roles, Clerk auth incl. webhook user sync (svix-verified), Judge0 execution, contribution/diff-approval flow, college verification (OTP email + admin approval), leaderboard/events/activity, session recording upload to Spaces, Gemini + Groq AI panel, discovery/search, public profiles, showcases, challenge rooms, 12 SQL migrations, 58 server tests passing.

Partially implemented: Yjs persistence (snapshot code exists but the wiring is broken — §3, F-01; rooms.ts:433 and :463 still carry TODO for it). Room settings UI (RoomPage.tsx:351 "Room settings coming soon"). Spectator delay (implemented, then bypassed — F-01). Three of four room types — college, challenge, showcase — are disabled: true in CreateRoomPage.tsx:10-12, so working backends are unreachable from the primary create flow.

Broken: collaborative editing persistence, spectator delay, log timestamps, room line-locks, GitHub secret-file blocklist.

Missing: any client-side test, a migration runner, global rate limiting, observability beyond winston.

1. Bugs and failures

F-01 · Yjs document-name mismatch → silent data loss · CONFIRMED · P0

Where: apps/server/src/ws/yjsHandler.ts:279 and :290.

What's wrong: the handler registers the room's Y.Doc in y-websocket's docs map under the key {nanoid} (line 279), then calls originalSetup(conn, req, { gc: true }) (line 290) without a docName option.

Why it happens: y-websocket's setupWSConnection derives the doc name from the request URL when no docName is passed — docName = (req.url||'').slice(1).split['?'](0). The client connects to /ws/room/${nanoid} (apps/client/src/hooks/useYjs.ts:60), and req.url is still the full path inside the handler. So the resolved name is ws/room/{nanoid}, while the prepared doc sits under {nanoid}. Two distinct documents exist.

Impact — three compounding failures:

- Clients sync against a freshly-created orphan doc, so snapshot restore is invisible — reopening a room shows an empty editor even when a snapshot exists.
- The update listener is attached to the prepared doc, which now receives nothing → session recording captures zero edits.
- The 60s snapshot job reads yDocsMap.get(nanoid) (~line 358) — the unused doc — so room content is never persisted. All collaborative work is lost on server restart.
- The spectator-delay branch (lines 269-277) chooses between live and delayed docs, but that choice is discarded → delayed spectators see keystrokes in real time, defeating the feature.

Reproduce: open a room, type, restart the server, reopen → editor is empty. Or: attach two clients, confirm they sync, then inspect the docs map and observe both {nanoid} and ws/room/{nanoid} present with only the latter holding content.

Fix: pass the doc name explicitly, using two distinct names for the two views — originalSetup(conn, req, { docName: user.isSpectator && room.spectator_delay > 0 ? ${roomNanoid}:delayed : roomNanoid, gc: true }) — and register each doc under the matching key. The correct pattern already exists in this repo: challengeHandler.ts:121 passes { docName: docKey, gc: true }. Mirror it.

Side effects: genuinely fixes persistence, so pre-existing empty snapshots will begin overwriting with real content — intended, but it means any room currently "working" via client-side memory only will change behaviour. Test the delayed-doc name against spectatorDelay.ts to confirm it reads the same key.

F-02 · Unauthenticated GitHub proxy + non-functional secret blocklist · CONFIRMED · P0

Where: services/github.ts:19 (Octokit init), :27-31 (BLOCKED_PATTERNS), enforced at :103 and :136; exposed by routes/github.ts:100 (GET /repos/:owner/:repo/tree) and :121 (/file), both optionalAuth, neither rate-limited.

What's wrong: two defects that compound. (a) Octokit is constructed with the server's own config.github.token, and parseRepoUrl (:52-61) validates URL format only — there is no check that the target repo is public. (b) The blocklist regexes are anchored to the start of the full path, not a path segment.

Why it happens: /^\.env/ only matches a path that literally begins .env. I verified this by running the actual regex array in node:

┌───────────────────┬─────────┐
│       Path        │ Result  │
├───────────────────┼─────────┤
│ apps/server/.env  │ ALLOWED │
├───────────────────┼─────────┤
│ config/.env.local │ ALLOWED │
├───────────────────┼─────────┤
│ backend/id_rsa    │ ALLOWED │
├───────────────────┼─────────┤
│ src/secrets.json  │ ALLOWED │
└───────────────────┴─────────┘

Only the suffix-anchored patterns (/\.pem$/, /\.key$/, /\.p12$/) work as intended.

Impact: an unauthenticated caller can read .env files — and any other nested secret — from any repository the server's token can reach, including private ones. This is the most serious issue in the codebase.

Reproduce: curl "<http://host/api/v1/github/repos/><owner>/<repo>/file?path=apps/server/.env" with no credentials.

Fix: three changes, all needed. Anchor to path segments: /(^|\/)\.env/, /(^|\/)id_rsa/, /(^|\/)secrets\./. Enforce that the resolved repo is public before any fetch (repos.get → assert !data.private). Require requireAuth + rate limiting on both endpoints. Immediate mitigation if you can't ship the full fix today: unset GITHUB_TOKEN so the proxy degrades to anonymous public-only access.

Side effects: requiring auth breaks any anonymous repo-import UI flow — check the client before shipping. Anchoring will newly block legitimate paths containing .env mid-name (e.g. docs/.env-guide.md); acceptable.

F-03 · No global rate limiting · CONFIRMED · P0

Where: apps/server/src/index.ts — the full middleware chain (23→78) contains no rate limiter. rateLimit() appears at only 7 sites total: 6 in routes/ai.ts and 1 at routes/execute.ts:78.

Impact: every other endpoint is unthrottled. Most acutely, POST /verify/confirm (routes/colleges.ts:67) carries requireAuth but no rate limit — and that's the OTP-guessing endpoint, which makes F-05 materially worse. Also unthrottled: the GitHub proxy (F-02), discovery search (F-06), and all room mutations.

Fix: mount a global limiter immediately after helmet, with tighter per-route limits on auth/OTP/proxy paths. Reuse the existing rateLimit middleware — no new dependency.

Side effects: the existing limiter uses Redis; a global limiter makes Redis a hard availability dependency for all traffic. Add a fail-open path or accept that coupling deliberately.

F-04 · OTP generated from Math.random() · CONFIRMED · P1

Where: services/resend.ts:20 — Math.floor(100000 + Math.random() * 900000).toString().

Why it matters: V8's Math.random() is xorshift128+, not a CSPRNG — its internal state is recoverable from a modest run of outputs, after which future values are predictable. This OTP gates .edu verification, which is the trust anchor for college-verified rooms and the college leaderboard.

Fix: crypto.randomInt(100000, 1000000).toString(). Do not use randomBytes(n) % 900000 — that introduces modulo bias.

Side effects: none; drop-in, same output shape.

F-05 · OTP attempt-counter lost update (TOCTOU) · CONFIRMED · P1

Where: services/college.ts:189-218. Read at 189-196 → check otp.attempts >= MAX_OTP_ATTEMPTS at 208 → write attempts: otp.attempts + 1 at 215-218. MAX_OTP_ATTEMPTS = 5 (line 13).

Why: classic read-modify-write with no atomic increment and no transaction. N concurrent requests all read the same attempts value and all write value + 1, so a burst of 100 parallel guesses increments the counter by 1.

Impact: the 5-attempt cap is bypassable, turning a 10-minute-TTL 6-digit OTP into a brute-forcible secret. Combined with F-03 (that route is unthrottled) and F-04 (predictable generation), college verification is effectively defeatable. The existing Redis throttles (lines 40-61, 94) limit OTP requests, not verification attempts — they don't cover this.

Fix: atomic increment (a Postgres RPC doing UPDATE ... SET attempts = attempts + 1 ... RETURNING attempts, then gate on the returned value), or wrap check-and-increment in a transaction. Add rate limiting to the route as defence in depth.

Side effects: requires a DB function, so it needs a migration — which is currently a manual step (F-10).

F-06 · PostgREST filter injection in discovery search · CONFIRMED · P1

Where: services/discovery.ts:173 — query.or(\title.ilike.%${params.q}%,description.ilike.%${params.q}%`). Route is optionalAuth (routes/discovery.ts:24`), so unauthenticated.

Why: params.q is interpolated raw into PostgREST's filter grammar, which is comma- and paren-delimited. A crafted q can inject additional filter clauses.

Impact: the room_type = 'public' constraint is AND'd at lines 163-165, so I could not prove direct private-room exposure through the default path — but the my_college branch skips that constraint entirely, which is where I'd focus exploitation. There's also a plain functional bug: any legitimate search containing , or % corrupts the query.

Fix: escape or reject the PostgREST metacharacters (, . ( ) :) in q, or move to a textSearch/RPC call with a bound parameter. Cap length while you're there.

Side effects: searches for literal ,/% change behaviour — for the better.

F-07 · Line-lock overlap uses OR where AND is required · CONFIRMED · P1

Where: routes/rooms.ts:1076 — .or(\start_line.lte.${end_line},end_line.gte.${start_line}`)`.

What's wrong: two ranges [a1,b1] and [a2,b2] overlap iff a1 <= b2 AND b1 >= a2. The code ORs the two halves, so it reports overlap whenever either holds — which is nearly always.

Worked example: existing lock [100,110], requested lock [1,5] → 100 <= 5 is false, 110 >= 1 is true → OR is true → overlap reported → a perfectly valid lock is rejected.

Impact: once any lock exists in a room, most new lock requests are wrongly refused. The feature is largely unusable.

Note — this is not an injection site. Lines 1046-1052 validate typeof start_line !== 'number' || typeof end_line !== 'number' before use, so the interpolation is safe. Logic bug only.

Fix: chain the filters to get AND semantics — .lte('start_line', end_line).gte('end_line', start_line).

Side effects: locks that were silently being rejected will now succeed, so genuine contention becomes visible for the first time. That's correct, but it's a behaviour change users will notice.

F-08 · Log timestamps are corrupt in every environment · CONFIRMED · P1

Where: apps/server/src/lib/logger.ts:7 — winston.format.timestamp({ format: 'ISO' }).

Why: winston passes format to fecha as a token pattern, not a format name. fecha@4.2.3 reads 'ISO' as: I literal, S = tenths-of-a-second digit, O literal. Observed in real test output: timestamp: 'I4O', timestamp: 'I5O'.

Impact: no usable timestamps in any log line. Line 7 sits before the dev/prod branch at 9-11, so production JSON logs are equally broken — you cannot correlate events, measure latency, or reconstruct an incident timeline. This is why I'd fix it early despite the modest severity: it's one line, and it's a prerequisite for diagnosing everything else on this list.

Fix: winston.format.timestamp() (defaults to ISO-8601) or explicitly { format: 'YYYY-MM-DDTHH:mm:ss.SSSZ' }.

Also here: lines 24-37 write production file transports to relative paths logs/error.log and logs/combined.log, which resolve against CWD — unpredictable under PM2. Use absolute paths.

F-09 · Private recordings marked publicly cacheable · CONFIRMED · P1

Where: routes/spaces.ts:107 — res.setHeader('Cache-Control', 'public, max-age=86400').

Context: this route is better guarded than its shape suggests — key.startsWith('recordings/') at line 46, roomId extracted at line 57, and a public-room-or-membership check at 64-96. The authorization is sound. The caching header is not.

Impact: private-room recording segments are declared publicly cacheable for 24h, and the URL carries no per-user token. Any shared or CDN cache in front of this can serve a private room's recording to a user who would fail the membership check.

Fix: private, max-age=0, no-store for private rooms; keep public only on the verified-public branch.

F-10 · No migration runner · CONFIRMED · P1

Where: apps/server/src/db/ contains only migrations/ and schema.ts. No npm script in either package.json references migrations.

Impact: all 12 SQL migrations are applied by hand. There's no record of which have run against which environment, no ordering guarantee, and no rollback. Any fix requiring a migration (F-05) inherits this risk, and a missed migration in production surfaces as a runtime query error.

Fix: add a minimal runner with a schema_migrations ledger table, wired to npm run migrate. This does not need a framework.

F-11 · Dependency vulnerabilities · CONFIRMED · P1/P2

npm audit: 10 vulnerabilities (8 high, 2 moderate). The split matters:

- Build-time only, not shipped — brace-expansion, concurrently, js-yaml, postcss, shell-quote, and nanoid@3.3.15 (which reaches the tree only via @kodepad/client → vite@6.4.3 → postcss → nanoid; no source file imports nanoid). Real but low urgency.
- In the client bundle — react-router-dom@7.18.1, and dompurify@3.2.7 via monaco-editor@0.55.1. These ship to users. The dompurify fix requires a semver-major Monaco bump to 0.56.0, which needs regression testing against the y-monaco binding.

F-12 to F-19 · Lower-severity confirmed items

┌──────┬─────────────────────────────────────────────────────────────────────────────────────────────────────────────┬──────────────────────────────────┐
│  ID  │                                                   Finding                                                   │             Location             │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-12 │ Zero client-side tests — all 10 test files are server-side                                                  │ apps/server/src/__tests__/       │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-13 │ 3 of 4 room types disabled: true; working backends unreachable                                              │ CreateRoomPage.tsx:10-12         │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-14 │ Yjs persistence TODOs left in place                                                                         │ rooms.ts:433, :463               │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-15 │ Production log files at CWD-relative paths                                                                  │ logger.ts:24-37                  │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-16 │ Non-constant-time OTP comparison (otp.code !== code) — low, mitigated by the attempt cap once F-05 is fixed │ college.ts:211                   │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-17 │ routes/rooms.ts is 1241 lines — god file                                                                    │ routes/rooms.ts                  │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-18 │ Silent empty catch swallows errors                                                                          │ ChallengeInterviewerView.tsx:138 │
├──────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────┤
│ F-19 │ Room settings unimplemented                                                                                 │ RoomPage.tsx:351                 │
└──────┴─────────────────────────────────────────────────────────────────────────────────────────────────────────────┴──────────────────────────────────┘

F-20 · Spaces path traversal · NEEDS RUNTIME

routes/spaces.ts doesn't reject .. in the key. I judged this likely not exploitable because S3 object keys are opaque strings — recordings/x/../../y is a literal key, not a resolved path — but that depends on how the SDK and DigitalOcean's gateway normalize it. Needs a live test against the actual bucket before being called safe or unsafe. Don't ship a fix on my say-so; verify first.

1. Missing functionality

Production-blocking: migration runner (F-10); global rate limiting (F-03); persistence that actually persists (F-01). Without these three, the platform loses user work and has no abuse controls.

Reliability: no health check beyond the basic route; no graceful shutdown flushing Yjs docs to DB on SIGTERM (so a deploy loses in-flight edits even after F-01 is fixed); no reconnect/backoff strategy documented for useYjs; no dead-letter handling for failed recording uploads.

Observability: no request IDs, so a user-reported error can't be traced to a log line; no error aggregation (Sentry or equivalent); no metrics on WS connection count, Yjs doc count, or Judge0 queue depth — all three are the things that will page you. Combined with F-08, production is effectively unobservable.

Security controls: no CSRF consideration documented for cookie-bearing flows; no audit log for privileged actions (requireAdmin at colleges.ts:173,186,206, requireCollegeAdmin at collegeCommunity.ts:248,281,299); no output-size cap on the AI panel; no prompt-injection review for user code fed into Gemini/Groq.

Tests: nothing covering the client, the WS handshake, Yjs convergence under concurrent edits, or any authorization boundary.

Product completeness: the three disabled room types (F-13), room settings (F-19), and line-locks (F-07) are each nearly done — the gap between "implemented" and "reachable" is where most of this codebase's value is currently trapped.

1. Code quality and architecture

Genuinely good, and worth preserving: a clean three-tier auth model consistently applied; verifyOwnership used at all 9 room mutation sites rather than ad-hoc checks; a shared types package that keeps client and server honest; errorHandler/notFoundHandler centralized; the Supabase client wrapped rather than sprayed across routes; zero dangerouslySetInnerHTML or innerHTML anywhere in the client; zero drift between .env.example and the process.env references in code — that last one is unusual and reflects real discipline.

No rewrite is warranted. The architecture is sound; the defects are localized. Recommended targeted improvements only:

- Split routes/rooms.ts (1241 lines) along existing seams — members, locks, snapshots, settings. Mechanical, low risk.
- Extract the doc-name derivation in the WS layer into one shared helper so yjsHandler and challengeHandler cannot drift again. F-01 exists because one handler was fixed and the other wasn't.
- Introduce a thin query-builder helper for PostgREST .or() filters that escapes input by construction, so F-06 can't recur at a new call site.

Deliberate non-findings (I checked these and they're fine — recording them so nobody re-audits them):

- Room ID generation uses crypto.randomUUID() (rooms.ts:17-18, showcase.ts:26) — cryptographically secure, not Math.random().
- Role escalation is properly blocked: validRoles = ['collaborator','spectator'] excludes owner, and .neq('role','owner') (rooms.ts:802) protects the owner row.
- CreateRoomPage does guard double-submit (submitting state, disabled at line 185). My initial grep suggested otherwise; it was wrong.
- rateLimit.ts:52's Math.random() is a Redis sorted-set member, not a token — benign.
- webhooks.ts:20 has no auth middleware but verifies the svix signature in-handler — correct.

1. Performance

No profiling was run, so these are static observations with estimated severity, not measurements.

┌───────────────────────────────────────┬──────────┬─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                 Issue                 │ Severity │                                                      Notes                                                      │
├───────────────────────────────────────┼──────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Yjs docs held in-process with no      │ High     │ Memory grows with every room ever opened in a process lifetime; single Droplet makes this a hard ceiling. Needs │
│ eviction                              │          │  an idle-doc eviction policy.                                                                                   │
├───────────────────────────────────────┼──────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 60s snapshot interval iterating all   │ Medium   │ O(rooms) work every minute on the main thread; fine at current scale, degrades linearly.                        │
│ docs                                  │          │                                                                                                                 │
├───────────────────────────────────────┼──────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ express.json({limit:'5mb'}) applied   │ Medium   │ A 5mb ceiling on every endpoint is a cheap memory-amplification vector, especially with no global rate limit    │
│ globally                              │          │ (F-03). Scope the large limit to the routes that need it.                                                       │
├───────────────────────────────────────┼──────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Unmeasured N+1 risk in list endpoints │ Unknown  │ Discovery, leaderboard, and activity feeds are the likely candidates. Not verified — needs query logging.       │
├───────────────────────────────────────┼──────────┼─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ No DB index review                    │ Unknown  │ 12 migrations were not cross-checked against actual query predicates. Worth doing before launch.                │
└───────────────────────────────────────┴──────────┴─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘

1. Security audit

Confirmed vulnerabilities, worst first:

1. F-02 — unauthenticated secret exfiltration via the GitHub proxy. Blocklist bypass proven by executing the regexes; no public-repo enforcement; server token attached. Critical.
2. F-05 + F-04 + F-03 together — college OTP verification is defeatable: predictable generation, a bypassable attempt cap, and an unthrottled endpoint. Individually P1; jointly they break the platform's identity trust anchor.
3. F-06 — PostgREST filter injection, unauthenticated. Private-room exposure not proven on the default path; the my_college branch is the real risk.
4. F-09 — private recordings declared publicly cacheable.

Potential risks requiring verification:

- F-20 — Spaces .. traversal. Argued non-exploitable; not proven. Test it.
- Prompt injection into Gemini/Groq via user code or room content — the AI service files were not read in depth. Unassessed.
- CSRF on any cookie-bearing flow — Clerk's model likely covers this, but I didn't verify the token transport.
- DB-level authorization — all access control observed is application-layer. Whether Supabase RLS is enabled as a second line of defence is unknown; if the service key is used, RLS is bypassed entirely and application bugs become direct data exposure.

Explicitly clean: no XSS via innerHTML/dangerouslySetInnerHTML (zero occurrences), secure room ID generation, no privilege escalation via the member-role endpoint, no env-var drift, webhook signature verified.

1. Testing audit

Current state: 10 files, 58 tests, all passing — auth, college, config, contributions, crdt, discovery, errorHandler, github, health, rooms. All server-side. Zero client tests.

Notable: crdt.test.ts and github.test.ts exist and pass, yet F-01 and F-02 both live in exactly those areas — the tests cover the units, not the integration seams where both bugs sit. That's the gap to close.

Highest-value tests to add, in order:

1. WS handshake → doc identity — assert the doc the client syncs to is the same object the snapshot job persists. This single test catches F-01 and prevents the two handlers drifting again.
2. isBlocked table-driven test with nested paths (apps/server/.env, config/.env.local, backend/id_rsa) — catches F-02(b) and pins the fix.
3. Concurrent OTP verification — fire N parallel wrong guesses, assert attempts reaches N. Catches F-05.
4. Lock overlap truth table — the [100,110] vs [1,5] case. Catches F-07.
5. Authorization boundary suite — for each optionalAuth route, assert an anonymous caller cannot read a private resource. This is where undiscovered bugs are most likely.
6. Logger output shape — assert the timestamp parses as ISO-8601. One line, catches F-08 forever.
7. Client smoke tests — Vitest + React Testing Library on RoomPage, CreateRoomPage, InvitePage; then a Yjs convergence test with two in-memory clients.

8. Prioritized findings

Priority: P0
Issue: Yjs docName mismatch → all collaborative work lost on restart; recording dead; spectator delay dead
Location: ws/yjsHandler.ts:279,290
Impact: Data loss
Root Cause: y-websocket derives docName from URL when none passed; doc registered under a different key
Recommended Fix: Pass explicit docName ({nanoid} / {nanoid}:delayed); mirror challengeHandler.ts:121
Effort: S
────────────────────────────────────────
Priority: P0
Issue: Unauthenticated read of .env/secrets from any repo the server token can reach
Location: services/github.ts:19,27-31; routes/github.ts:100,121
Impact: Critical breach
Root Cause: Blocklist anchored to full path not segment; no public-repo check; server token + optionalAuth
Recommended Fix: Segment-anchor regexes; assert repo is public; add requireAuth + rate limit
Effort: M
────────────────────────────────────────
Priority: P0
Issue: No global rate limiting; OTP confirm endpoint unthrottled
Location: index.ts:23-78; routes/colleges.ts:67
Impact: Abuse, brute force
Root Cause: Limiter applied per-route at only 7 sites
Recommended Fix: Mount global limiter after helmet; tighten auth/proxy routes
Effort: S
────────────────────────────────────────
Priority: P1
Issue: Log timestamps corrupt in dev and prod (I4O)
Location: lib/logger.ts:7
Impact: Blind in production
Root Cause: winston passes 'ISO' to fecha as a token pattern
Recommended Fix: winston.format.timestamp() with no arg
Effort: XS
────────────────────────────────────────
Priority: P1
Issue: OTP from non-cryptographic RNG
Location: services/resend.ts:20
Impact: Predictable OTP
Root Cause: Math.random() is xorshift128+
Recommended Fix: crypto.randomInt(100000, 1000000)
Effort: XS
────────────────────────────────────────
Priority: P1
Issue: OTP attempt cap bypassable
Location: services/college.ts:189-218
Impact: Brute-forcible OTP
Root Cause: Read-modify-write with no atomicity
Recommended Fix: Atomic increment via RPC or transaction
Effort: M
────────────────────────────────────────
Priority: P1
Issue: PostgREST filter injection in search
Location: services/discovery.ts:173
Impact: Possible data exposure; breaks valid searches
Root Cause: Raw interpolation into .or() filter grammar
Recommended Fix: Escape/reject filter metacharacters; cap length
Effort: S
────────────────────────────────────────
Priority: P1
Issue: Line-lock overlap logic inverted
Location: routes/rooms.ts:1076
Impact: Feature unusable
Root Cause: OR used where AND required
Recommended Fix: .lte('start_line', end_line).gte('end_line', start_line)
Effort: XS
────────────────────────────────────────
Priority: P1
Issue: Private recordings publicly cacheable 24h
Location: routes/spaces.ts:107
Impact: Private content leak via shared cache
Root Cause: Blanket public Cache-Control regardless of room type
Recommended Fix: private, no-store for private rooms
Effort: XS
────────────────────────────────────────
Priority: P1
Issue: No migration runner
Location: apps/server/src/db/
Impact: Env drift, no rollback
Root Cause: Migrations applied manually
Recommended Fix: schema_migrations ledger + npm run migrate
Effort: M
────────────────────────────────────────
Priority: P1
Issue: react-router-dom, dompurify (via Monaco) vulns in shipped bundle
Location: apps/client/package.json
Impact: Client-side exposure
Root Cause: Transitive pins
Recommended Fix: Bump router; Monaco 0.55.1→0.56.0 with y-monaco regression test
Effort: M
────────────────────────────────────────
Priority: P2
Issue: Yjs docs never evicted from memory
Location: ws/yjsHandler.ts
Impact: OOM ceiling on single Droplet
Root Cause: No idle-doc lifecycle
Recommended Fix: Evict after idle timeout + final snapshot
Effort: M
────────────────────────────────────────
Priority: P2
Issue: No graceful shutdown flush
Location: index.ts
Impact: Edits lost on every deploy
Root Cause: No SIGTERM handler
Recommended Fix: Flush all docs to DB before exit
Effort: S
────────────────────────────────────────
Priority: P2
Issue: Zero client tests
Location: apps/client
Impact: Regressions ship silently
Root Cause: No client test setup
Recommended Fix: Vitest + RTL; start with the 3 core pages
Effort: M
────────────────────────────────────────
Priority: P2
Issue: 3 of 4 room types unreachable
Location: CreateRoomPage.tsx:10-12
Impact: Built features deliver no value
Root Cause: UI flags never flipped
Recommended Fix: Enable per type as each is verified
Effort: S
────────────────────────────────────────
Priority: P2
Issue: No request IDs / error aggregation / metrics
Location: server-wide
Impact: Cannot diagnose production
Root Cause: Observability never built out
Recommended Fix: Request ID middleware; Sentry; WS+Judge0 gauges
Effort: M
────────────────────────────────────────
Priority: P2
Issue: rooms.ts 1241-line god file
Location: routes/rooms.ts
Impact: Maintenance drag
Root Cause: Organic growth
Recommended Fix: Split along existing seams
Effort: M
────────────────────────────────────────
Priority: P2
Issue: Prod log files at CWD-relative paths
Location: lib/logger.ts:24-37
Impact: Logs land unpredictably under PM2
Root Cause: Relative paths
Recommended Fix: Absolute paths from config
Effort: XS
────────────────────────────────────────
Priority: P3
Issue: Non-constant-time OTP compare
Location: services/college.ts:211
Impact: Theoretical timing leak
Root Cause: !== on secret
Recommended Fix: crypto.timingSafeEqual
Effort: XS
────────────────────────────────────────
Priority: P3
Issue: Silent empty catch
Location: ChallengeInterviewerView.tsx:138
Impact: Errors invisible
Root Cause: } catch {}
Recommended Fix: Log it
Effort: XS
────────────────────────────────────────
Priority: P3
Issue: Yjs persistence TODOs; room settings stub
Location: rooms.ts:433,463; RoomPage.tsx:351
Impact: Incomplete surface
Root Cause: Deferred
Recommended Fix: Close after P0 fix
Effort: S
────────────────────────────────────────
Priority: P3
Issue: Build-time dep vulns
Location: root lockfile
Impact: Low — not shipped
Root Cause: Transitive
Recommended Fix: Bump opportunistically
Effort: S
────────────────────────────────────────
Priority: ?
Issue: Spaces .. traversal
Location: routes/spaces.ts
Impact: Unknown
Root Cause: Unvalidated key
Recommended Fix: Test against live bucket before acting
Effort: S

 1. Implementation roadmap

Ordered by dependency — each phase assumes the previous one landed.

Phase 1 · Critical fixes. F-08 first (one line, and it's what makes the rest debuggable), then F-01, F-02, F-03. Add the doc-identity test and the isBlocked table test alongside their fixes. Exit criterion: content survives a server restart; the GitHub proxy cannot serve .env; every route is throttled.

Phase 2 · Reliability. F-10 (migration runner — needed before F-05 can ship), then F-05, F-04, F-16 as one hardening pass on college verification. Add graceful shutdown and the concurrent-OTP test. Exit criterion: OTP flow is brute-force resistant and a deploy loses no edits.

Phase 3 · Architecture. F-06 and F-07 with the shared PostgREST filter helper. Split rooms.ts. Extract the WS doc-name helper so F-01's class of bug is structurally prevented. Exit criterion: no raw interpolation into filter grammar anywhere; no file over ~400 lines in routes/.

Phase 4 · Performance. Yjs doc eviction, snapshot-interval cost, scoped body limits. Then the measurement work this audit couldn't do: query logging for N+1, index review against the 12 migrations, and a load test of concurrent WS connections. Exit criterion: memory flat under sustained room churn.

Phase 5 · Product completeness. F-13 (enable room types one at a time, verifying each backend), F-19 room settings, F-09 recording privacy, F-14 TODO cleanup. Exit criterion: every implemented backend is reachable from the UI.

Phase 6 · Production hardening. F-11 dependency bumps (Monaco last, it needs the most testing), observability (request IDs, Sentry, metrics), the authorization-boundary test suite, F-20 runtime verification, the unassessed items from §7 (RLS posture, prompt injection, CSRF). Exit criterion: a user-reported error can be traced to a log line in under a minute.

 1. Final assessment

Current state. A substantial, competently built platform — roughly four phases of real feature work — with three defects severe enough to make it unshippable, all of them localized and none requiring architectural change. The gap between what's built and what works is smaller than the finding count suggests.

What works well. Consistent auth model with verifyOwnership applied at every mutation site. A shared types package that keeps the tiers honest. Zero XSS surface in the client. Secure ID generation. No env-var drift. 58 passing server tests. Correct webhook signature verification. Properly blocked role escalation. Several of these are things teams get wrong; this codebase gets them right.

Biggest problems. (1) Collaborative editing does not persist — the core feature of a collaborative editor silently loses all work on restart. (2) An unauthenticated endpoint will hand out .env files. (3) Production is unobservable, so neither of the above would have been noticed from logs.

Biggest risks. The secret-exfiltration path is the one that ends badly and irreversibly. Second: the compounding OTP weaknesses defeat college verification, which is the platform's differentiator — if that trust anchor is known-breakable, the feature's value goes with it. Third: manual migrations mean the fix for one of these can itself cause an outage.

Most important missing pieces. A migration runner, global rate limiting, and observability. None are features; all three are the difference between a demo and a service.

Top 10 fixes, in the order I'd make them

1. logger.ts:7 — one line. Do it first; everything below is easier to verify with working timestamps.
2. yjsHandler.ts:279,290 — stop losing user work. Copy the pattern from challengeHandler.ts:121.
3. services/github.ts + routes/github.ts — segment-anchor the blocklist, enforce public-repo, require auth. If it can't ship today, unset GITHUB_TOKEN as interim mitigation.
4. Global rate limiter in index.ts — unblocks nothing, prevents everything.
5. resend.ts:20 — crypto.randomInt. One line.
6. rooms.ts:1076 — swap OR for chained AND. One line, restores a whole feature.
7. spaces.ts:107 — private, no-store for private rooms. One line.
8. Migration runner — required before the next fix can ship safely.
9. college.ts:189-218 — atomic attempt increment.
10. discovery.ts:173 — escape the filter input.

Six of these ten are one-line changes. Items 1, 5, 6, 7 could all land in a single afternoon.

Production readiness: not ready. Data loss on restart and an unauthenticated secret-read path are each independently blocking. After Phases 1–2 I'd call it ready for a limited beta; a general launch wants Phase 6's observability, because right now a production incident would be undiagnosable.

Recommended next steps. Confirm the roadmap ordering, then I'll start on Phase 1 — items 1, 2, 3, 4 with their accompanying tests, as separate atomic commits. Before I touch anything I'd want one decision from you: whether to unset GITHUB_TOKEN right now as interim mitigation for the exfiltration path, since that's a config change you can make in seconds and it closes the worst hole while the real fix is written.
