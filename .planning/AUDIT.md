# Kodepad — Full Codebase Audit

**Date:** 2026-08-27
**Branch:** `fix/codebase-audit` (cut from `main` @ `330d4cc`)
**Baseline:** verified green — `npm run build -w @kodepad/shared` and root `npm run typecheck` both exit 0, so every finding below is pre-existing, not introduced by this audit.
**Method:** static analysis with targeted execution of suspect logic. Read-only — no source files were modified.

---

## Contents

- [Coverage & honesty statement](#coverage--honesty-statement)
- [1. Codebase understanding](#1-codebase-understanding)
- [2. What is already complete](#2-what-is-already-complete)
- [3. Bugs and failures](#3-bugs-and-failures)
- [4. Missing functionality](#4-missing-functionality)
- [5. Code quality and architecture](#5-code-quality-and-architecture)
- [6. Performance](#6-performance)
- [7. Security audit](#7-security-audit)
- [8. Testing audit](#8-testing-audit)
- [9. Prioritized findings](#9-prioritized-findings)
- [10. Implementation roadmap](#10-implementation-roadmap)
- [11. Final assessment](#11-final-assessment)
- [Appendix: finding index](#appendix-finding-index)

---

## Coverage & honesty statement

Read this before acting on anything below.

The orchestrated multi-agent audit died on account quota (`403 pre-consume quota failed, user quota: $0.815442, need quota: $0.960888`), so this is a manual sequential pass. Coverage is uneven, and it is labelled rather than implied complete.

| Depth | Areas |
|---|---|
| **Traced end-to-end** | WS/Yjs sync path (client → server → doc → persistence), auth middleware chain, college OTP verification, GitHub integration, room discovery, logging, rate limiting, Spaces proxy, room line-locks, dependency tree, test suite, env config, migrations-as-files |
| **Partial / structural only** | `services/` beyond the files read (`rooms`, `collegeCommunity`, `contributions`, `recording`, `aiUsage`, `showcase`, `gemini`, `cpClients`, `groq`), client (46 files — state/error/loading structure checked, not every render path), `packages/shared/src/types.ts` (955 lines), `execute.ts`, `vfs.ts`, `challengeHandler.ts` / `spectatorDelay.ts` beyond the docName check |
| **Not done** | Runtime/dynamic testing, load testing, migration-SQL-vs-query schema drift, DB index/FK review, AI prompt-injection review, N+1 query sweep |

Every finding is tagged **CONFIRMED** (verified in code, several by executing the actual logic) or **NEEDS RUNTIME**. Nothing here is a guess presented as fact. Findings that were investigated and *disproved* are recorded in [§5](#5-code-quality-and-architecture) so nobody re-audits them.

---

## 1. Codebase understanding

npm-workspaces monorepo: `apps/server`, `apps/client`, `packages/shared`.

### Server

Express 4.21 / TypeScript 5.7. Middleware order in `apps/server/src/index.ts`:

```
helmet (23)
  → cors (24)
  → raw body for webhooks (51)
  → express.json({ limit: '5mb' }) (54)
  → urlencoded (55)
  → request logging (58)
  → clerkAuth mounted on /api/v1 (69)
  → apiRoutes (73)
  → notFoundHandler (77)
  → errorHandler (78)
```

~60 routes across 18 route files. Data access is Supabase via PostgREST rather than raw SQL — which shapes the injection surface into *filter-grammar* injection rather than classic SQLi. Redis backs rate limiting and OTP throttles.

### Real-time

`ws/index.ts:70` routes `/^\/ws\/room\/([a-zA-Z0-9_-]+)/` into `yjsHandler.ts`; challenge rooms route to `challengeHandler.ts`. Yjs docs are held in an in-process map, snapshotted to the DB on a 60-second interval, with a `spectatorDelay` wrapper providing delayed spectator views.

### Client

React 19 / Vite 6 / Tailwind 4 / Monaco 0.55.1, Clerk for auth, a `useYjs` hook binding y-monaco to the WS endpoint.

### Auth model

Clerk. Three tiers in use:

- `requireAuth` — authenticated only
- `optionalAuth` — public-readable resources
- role gates — `requireAdmin`, `requireCollegeAdmin`

Room-level authorization goes through `verifyOwnership` (`routes/rooms.ts:86`), used at 9 mutation sites.

`optionalAuth` appears on: `discovery.ts:24,79`, `execute.ts:75,179`, `github.ts:100,121`, `rooms.ts:233,268,482,724,931,1002,1186`, `contributions.ts:144`, `recordings.ts:50,93`, `profiles.ts:45`, `showcases.ts:146`, `spaces.ts:35`, `vfs.ts:51`.

---

## 2. What is already complete

### Implemented and working

Room CRUD plus membership/roles · Clerk auth including webhook user sync (svix-verified) · Judge0 code execution · contribution / diff-approval flow · college verification (OTP email + admin approval) · leaderboard, events, activity tracking · session recording upload to DigitalOcean Spaces · Gemini + Groq AI panel · discovery and search · public profiles · showcases · challenge rooms · 12 SQL migrations · 58 server tests passing.

### Partially implemented

- **Yjs persistence** — snapshot code exists but the wiring is broken ([F-01](#f-01--yjs-document-name-mismatch--silent-data-loss)). `rooms.ts:433` and `:463` still carry `TODO` markers for it.
- **Room settings UI** — `RoomPage.tsx:351` reads "Room settings coming soon".
- **Spectator delay** — implemented, then bypassed by F-01.
- **Room types** — three of four (`college`, `challenge`, `showcase`) are `disabled: true` in `CreateRoomPage.tsx:10-12`, so working backends are unreachable from the primary create flow.

### Broken

Collaborative editing persistence · spectator delay · log timestamps · room line-locks · GitHub secret-file blocklist.

### Missing

Any client-side test · a migration runner · global rate limiting · observability beyond winston.

---

## 3. Bugs and failures

### F-01 · Yjs document-name mismatch → silent data loss

**CONFIRMED · P0**

**Where:** `apps/server/src/ws/yjsHandler.ts:279` and `:290`.

**What's wrong:** the handler registers the room's `Y.Doc` in y-websocket's `docs` map under the key `{nanoid}` (line 279), then calls `originalSetup(conn, req, { gc: true })` (line 290) **without a `docName` option**.

**Why it happens:** y-websocket's `setupWSConnection` derives the doc name from the request URL when none is passed — `docName = (req.url || '').slice(1).split('?')[0]`. The client connects to `/ws/room/${nanoid}` (`apps/client/src/hooks/useYjs.ts:60`), and `req.url` is still the full path inside the handler. So the resolved name is **`ws/room/{nanoid}`** while the prepared doc sits under **`{nanoid}`**. Two distinct documents exist.

**Impact — three compounding failures:**

1. Clients sync against a freshly-created orphan doc, so **snapshot restore is invisible** — reopening a room shows an empty editor even when a snapshot exists.
2. The `update` listener is attached to the prepared doc, which now receives nothing → **session recording captures zero edits**.
3. The 60-second snapshot job reads `yDocsMap.get(nanoid)` (~line 358) — the *unused* doc — so **room content is never persisted. All collaborative work is lost on server restart.**
4. The spectator-delay branch (lines 269-277) chooses between live and delayed docs, but that choice is discarded → **delayed spectators see keystrokes in real time**, defeating the feature.

**Reproduce:** open a room, type, restart the server, reopen → the editor is empty. Alternatively: attach two clients, confirm they sync, then inspect the `docs` map and observe both `{nanoid}` and `ws/room/{nanoid}` present with only the latter holding content.

**Fix:** pass the doc name explicitly, using two distinct names for the two views:

```ts
originalSetup(conn, req, {
  docName: user.isSpectator && room.spectator_delay > 0
    ? `${roomNanoid}:delayed`
    : roomNanoid,
  gc: true,
});
```

…and register each doc under the matching key. **The correct pattern already exists in this repo:** `challengeHandler.ts:121` passes `{ docName: docKey, gc: true }`. Mirror it.

**Side effects:** this genuinely fixes persistence, so pre-existing empty snapshots will begin overwriting with real content — intended, but it means any room currently appearing to "work" via client-side memory only will change behaviour. Test the delayed-doc name against `spectatorDelay.ts` to confirm it reads the same key.

---

### F-02 · Unauthenticated GitHub proxy + non-functional secret blocklist

**CONFIRMED · P0 — most serious issue in the codebase**

**Where:** `services/github.ts:19` (Octokit init), `:27-31` (`BLOCKED_PATTERNS`), enforced at `:103` and `:136`; exposed by `routes/github.ts:100` (`GET /repos/:owner/:repo/tree`) and `:121` (`/file`) — both `optionalAuth`, neither rate-limited.

**What's wrong:** two defects that compound.

**(a)** Octokit is constructed with the **server's own** `config.github.token`, and `parseRepoUrl` (`:52-61`) validates URL *format only* — there is no check that the target repo is public.

**(b)** The blocklist regexes are anchored to the start of the **full path**, not a path segment:

```ts
const BLOCKED_PATTERNS = [
  /^\.env/, /^\.env\..+/, /\.pem$/, /\.key$/,
  /^id_rsa/, /\.p12$/, /^secrets\./,
  /node_modules\//, /\.git\//, /dist\//, /\.next\//,
];
```

`/^\.env/` only matches a path that literally begins with `.env`. Verified by running the actual regex array in node:

| Path | Result |
|---|---|
| `apps/server/.env` | **ALLOWED** |
| `config/.env.local` | **ALLOWED** |
| `backend/id_rsa` | **ALLOWED** |
| `src/secrets.json` | **ALLOWED** |

Only the suffix-anchored patterns (`/\.pem$/`, `/\.key$/`, `/\.p12$/`) work as intended.

**Impact:** an unauthenticated caller can read `.env` files — and any other nested secret — from **any repository the server's token can reach, including private ones.**

**Reproduce:**

```
curl "http://host/api/v1/github/repos/<owner>/<repo>/file?path=apps/server/.env"
```

…with no credentials.

**Fix — three changes, all needed:**

1. Anchor to path segments: `/(^|\/)\.env/`, `/(^|\/)id_rsa/`, `/(^|\/)secrets\./`.
2. Enforce that the resolved repo is public before any fetch (`repos.get` → assert `!data.private`).
3. Require `requireAuth` plus rate limiting on both endpoints.

**Immediate mitigation** if the full fix cannot ship today: unset `GITHUB_TOKEN` so the proxy degrades to anonymous public-only access.

**Side effects:** requiring auth breaks any anonymous repo-import UI flow — check the client before shipping. Anchoring will newly block legitimate paths containing `.env` mid-name (e.g. `docs/.env-guide.md`); acceptable.

---

### F-03 · No global rate limiting

**CONFIRMED · P0**

**Where:** `apps/server/src/index.ts` — the full middleware chain (lines 23→78) contains no rate limiter. `rateLimit()` appears at only 7 sites total: 6 in `routes/ai.ts` and 1 at `routes/execute.ts:78`.

**Impact:** every other endpoint is unthrottled. Most acutely, `POST /verify/confirm` (`routes/colleges.ts:67`) carries `requireAuth` but **no rate limit** — and that is the OTP-guessing endpoint, which makes [F-05](#f-05--otp-attempt-counter-lost-update-toctou) materially worse. Also unthrottled: the GitHub proxy (F-02), discovery search (F-06), and all room mutations.

**Fix:** mount a global limiter immediately after `helmet`, with tighter per-route limits on auth, OTP, and proxy paths. Reuse the existing `rateLimit` middleware — no new dependency required.

**Side effects:** the existing limiter uses Redis, so a global limiter makes Redis a hard availability dependency for all traffic. Add a fail-open path or accept that coupling deliberately.

---

### F-04 · OTP generated from `Math.random()`

**CONFIRMED · P1**

**Where:** `services/resend.ts:20`

```ts
return Math.floor(100000 + Math.random() * 900000).toString();
```

**Why it matters:** V8's `Math.random()` is xorshift128+, not a CSPRNG — its internal state is recoverable from a modest run of outputs, after which future values are predictable. This OTP gates `.edu` verification, which is the trust anchor for college-verified rooms and the college leaderboard. `OTP_TTL_MINUTES = 10`.

**Fix:** `crypto.randomInt(100000, 1000000).toString()`. Do **not** use `randomBytes(n) % 900000` — that introduces modulo bias.

**Side effects:** none. Drop-in, same output shape.

---

### F-05 · OTP attempt-counter lost update (TOCTOU)

**CONFIRMED · P1**

**Where:** `services/college.ts:189-218`.

```ts
// READ (189-196)
const { data: otp } = await supabase.from('verification_codes').select('*')
  .eq('email', email).is('verified_at', null)
  .order('created_at', { ascending: false }).limit(1).maybeSingle();
// CHECK (208)
if (otp.attempts >= MAX_OTP_ATTEMPTS) { ... }
// WRITE (215-218)
if (otp.code !== code) {
  await supabase.from('verification_codes')
    .update({ attempts: otp.attempts + 1 }).eq('id', otp.id);
```

`MAX_OTP_ATTEMPTS = 5` (line 13).

**Why:** a classic read-modify-write with no atomic increment and no transaction. N concurrent requests all read the same `attempts` value and all write `value + 1`, so a burst of 100 parallel guesses increments the counter by 1.

**Impact:** the 5-attempt cap is bypassable, turning a 10-minute-TTL 6-digit OTP into a brute-forcible secret. Combined with F-03 (that route is unthrottled) and F-04 (predictable generation), college verification is effectively defeatable. The existing Redis throttles (lines 40-61, 94) limit OTP *requests*, not *verification attempts* — they do not cover this.

**Fix:** atomic increment — a Postgres RPC doing `UPDATE ... SET attempts = attempts + 1 ... RETURNING attempts`, then gate on the returned value — or wrap check-and-increment in a transaction. Add rate limiting to the route as defence in depth.

**Side effects:** requires a DB function, so it needs a migration — which is currently a manual step ([F-10](#f-10--no-migration-runner)).

---

### F-06 · PostgREST filter injection in discovery search

**CONFIRMED · P1**

**Where:** `services/discovery.ts:173`

```ts
query = query.or(`title.ilike.%${params.q}%,description.ilike.%${params.q}%`);
```

Route is `optionalAuth` (`routes/discovery.ts:24`), so unauthenticated.

**Why:** `params.q` is interpolated raw into PostgREST's filter grammar, which is comma- and paren-delimited. A crafted `q` can inject additional filter clauses.

**Impact:** the `room_type = 'public'` constraint is AND'd at lines 163-165, so direct private-room exposure could **not** be proven through the default path — but the `my_college` branch **skips that constraint entirely**, which is where exploitation would focus. There is also a plain functional bug: any legitimate search containing `,` or `%` corrupts the query.

**Fix:** escape or reject the PostgREST metacharacters (`,` `.` `(` `)` `:`) in `q`, or move to a `textSearch`/RPC call with a bound parameter. Cap input length while you are there.

**Side effects:** searches for a literal `,` or `%` change behaviour — for the better.

---

### F-07 · Line-lock overlap uses OR where AND is required

**CONFIRMED · P1**

**Where:** `routes/rooms.ts:1076`

```ts
.or(`start_line.lte.${end_line},end_line.gte.${start_line}`);
```

**What's wrong:** two ranges `[a1,b1]` and `[a2,b2]` overlap iff `a1 <= b2` **AND** `b1 >= a2`. The code ORs the two halves, so it reports overlap whenever *either* holds — which is nearly always.

**Worked example:** existing lock `[100,110]`, requested lock `[1,5]` → `100 <= 5` is false, `110 >= 1` is true → OR is true → overlap reported → a perfectly valid lock is rejected.

**Impact:** once any lock exists in a room, most new lock requests are wrongly refused. The feature is largely unusable.

> **This is _not_ an injection site.** Lines 1046-1052 validate `typeof start_line !== 'number' || typeof end_line !== 'number'` before use, so the interpolation is safe. Logic bug only.

**Fix:** chain the filters to get AND semantics:

```ts
.lte('start_line', end_line).gte('end_line', start_line)
```

**Side effects:** locks that were silently being rejected will now succeed, so genuine contention becomes visible for the first time. Correct, but it is a behaviour change users will notice.

---

### F-08 · Log timestamps are corrupt in every environment

**CONFIRMED · P1**

**Where:** `apps/server/src/lib/logger.ts:7`

```ts
winston.format.timestamp({ format: 'ISO' }),
```

**Why:** winston passes `format` to `fecha` as a **token pattern**, not a format name. fecha@4.2.3 reads `'ISO'` as: `I` literal, `S` = tenths-of-a-second digit, `O` literal. Observed in real test output: `timestamp: 'I4O'`, `timestamp: 'I5O'`.

**Impact:** no usable timestamps in any log line. Line 7 sits *before* the dev/prod branch at lines 9-11, so **production JSON logs are equally broken** — you cannot correlate events, measure latency, or reconstruct an incident timeline. Fix this early despite the modest severity: it is one line, and it is a prerequisite for diagnosing everything else on this list.

**Fix:** `winston.format.timestamp()` (defaults to ISO-8601), or explicitly `{ format: 'YYYY-MM-DDTHH:mm:ss.SSSZ' }`.

**Also here:** lines 24-37 write production file transports to relative paths `logs/error.log` and `logs/combined.log`, which resolve against CWD — unpredictable under PM2. Use absolute paths ([F-15](#f-12-to-f-19--lower-severity-confirmed-items)).

---

### F-09 · Private recordings marked publicly cacheable

**CONFIRMED · P1**

**Where:** `routes/spaces.ts:107`

```ts
res.setHeader('Cache-Control', 'public, max-age=86400');
```

**Context:** this route is better guarded than its shape suggests — `key.startsWith('recordings/')` at line 46, roomId extracted at line 57, and a public-room-or-membership check at lines 64-96. The authorization is sound. The caching header is not.

**Impact:** private-room recording segments are declared publicly cacheable for 24 hours, and the URL carries no per-user token. Any shared or CDN cache in front of this can serve a private room's recording to a user who would fail the membership check.

**Fix:** `private, max-age=0, no-store` for private rooms; keep `public` only on the verified-public branch.

---

### F-10 · No migration runner

**CONFIRMED · P1**

**Where:** `apps/server/src/db/` contains only `migrations/` and `schema.ts`. No npm script in either `package.json` references migrations.

**Impact:** all 12 SQL migrations are applied by hand. There is no record of which have run against which environment, no ordering guarantee, and no rollback. Any fix requiring a migration (F-05) inherits this risk, and a missed migration in production surfaces as a runtime query error.

**Fix:** add a minimal runner with a `schema_migrations` ledger table, wired to `npm run migrate`. This does not need a framework.

---

### F-11 · Dependency vulnerabilities

**CONFIRMED · P1/P2**

`npm audit`: 10 vulnerabilities (8 high, 2 moderate). The split matters:

**Build-time only, not shipped** — `brace-expansion`, `concurrently`, `js-yaml`, `postcss`, `shell-quote`, and `nanoid@3.3.15`. Note on nanoid: it reaches the tree only via `@kodepad/client → vite@6.4.3 → postcss@8.5.16 → nanoid@3.3.15`. **No source file imports nanoid** — `grep "from 'nanoid'"` returns zero hits. Real but low urgency.

**In the client bundle** — `react-router-dom@7.18.1`, and `dompurify@3.2.7` via `monaco-editor@0.55.1`. These ship to users. The dompurify fix requires a semver-major Monaco bump to 0.56.0, which needs regression testing against the y-monaco binding.

---

### F-12 to F-19 · Lower-severity confirmed items

| ID | Finding | Location |
|---|---|---|
| F-12 | Zero client-side tests — all 10 test files are server-side | `apps/server/src/__tests__/` |
| F-13 | 3 of 4 room types `disabled: true`; working backends unreachable | `CreateRoomPage.tsx:10-12` |
| F-14 | Yjs persistence `TODO`s left in place | `rooms.ts:433`, `:463` |
| F-15 | Production log files at CWD-relative paths | `logger.ts:24-37` |
| F-16 | Non-constant-time OTP comparison (`otp.code !== code`) — low, mitigated by the attempt cap once F-05 is fixed | `college.ts:211` |
| F-17 | `routes/rooms.ts` is 1241 lines — god file | `routes/rooms.ts` |
| F-18 | Silent empty catch swallows errors — `} catch {}` | `ChallengeInterviewerView.tsx:138` |
| F-19 | Room settings unimplemented | `RoomPage.tsx:351` |

---

### F-20 · Spaces path traversal

**NEEDS RUNTIME**

`routes/spaces.ts` does not reject `..` in the key. Assessed as **likely not exploitable** because S3 object keys are opaque strings — `recordings/x/../../y` is a literal key, not a resolved path — but that depends on how the SDK and DigitalOcean's gateway normalize it.

**Needs a live test against the actual bucket** before being called safe or unsafe. Do not ship a fix on the basis of this audit; verify first.

---

## 4. Missing functionality

### Production-blocking

Migration runner (F-10) · global rate limiting (F-03) · persistence that actually persists (F-01). Without these three the platform loses user work and has no abuse controls.

### Reliability

No health check beyond the basic route · no graceful shutdown flushing Yjs docs to the DB on `SIGTERM`, so a deploy loses in-flight edits even after F-01 is fixed · no reconnect/backoff strategy documented for `useYjs` · no dead-letter handling for failed recording uploads.

### Observability

No request IDs, so a user-reported error cannot be traced to a log line · no error aggregation (Sentry or equivalent) · no metrics on WS connection count, Yjs doc count, or Judge0 queue depth — all three are the things that will page you. Combined with F-08, production is effectively unobservable.

### Security controls

No CSRF consideration documented for cookie-bearing flows · no audit log for privileged actions (`requireAdmin` at `colleges.ts:173,186,206`; `requireCollegeAdmin` at `collegeCommunity.ts:248,281,299`) · no output-size cap on the AI panel · no prompt-injection review for user code fed into Gemini/Groq.

### Tests

Nothing covering the client, the WS handshake, Yjs convergence under concurrent edits, or any authorization boundary.

### Product completeness

The three disabled room types (F-13), room settings (F-19), and line-locks (F-07) are each *nearly* done. The gap between "implemented" and "reachable" is where most of this codebase's value is currently trapped.

---

## 5. Code quality and architecture

### What is genuinely good — preserve it

A clean three-tier auth model consistently applied · `verifyOwnership` used at all 9 room mutation sites rather than ad-hoc checks · a shared types package that keeps client and server honest · `errorHandler`/`notFoundHandler` centralized · the Supabase client wrapped rather than sprayed across routes · **zero** `dangerouslySetInnerHTML` or `innerHTML` anywhere in the client · **zero** drift between `.env.example` and the `process.env` references in code. That last one is unusual and reflects real discipline.

### No rewrite is warranted

The architecture is sound; the defects are localized. Recommended targeted improvements only:

- Split `routes/rooms.ts` (1241 lines) along existing seams — members, locks, snapshots, settings. Mechanical, low risk.
- Extract the doc-name derivation in the WS layer into one shared helper so `yjsHandler` and `challengeHandler` cannot drift again. **F-01 exists precisely because one handler was fixed and the other was not.**
- Introduce a thin query-builder helper for PostgREST `.or()` filters that escapes input by construction, so F-06 cannot recur at a new call site.

### Deliberate non-findings

These were investigated and are fine. Recorded so nobody re-audits them.

| Checked | Verdict |
|---|---|
| Room ID generation (`rooms.ts:17-18`, `showcase.ts:26`) | Uses `crypto.randomUUID()` — cryptographically secure, **not** `Math.random()` |
| Role escalation via `PATCH /:nanoid/members/:userId` | Properly blocked — `validRoles = ['collaborator','spectator']` excludes `owner`, and `.neq('role','owner')` (`rooms.ts:802`) protects the owner row |
| `CreateRoomPage` double-submit | **Guarded** — `submitting` state, `disabled={submitting \|\| !title.trim()}` at line 185. An initial grep suggested otherwise; that was wrong |
| `rateLimit.ts:52` use of `Math.random()` | Benign — it is a Redis sorted-set member, not a token |
| `webhooks.ts:20 POST /clerk` has no auth middleware | Correct — svix signature is verified in-handler |
| `rooms.ts:1076` as an injection site | **Disproved** — `start_line`/`end_line` are number-validated at 1046-1052. Logic bug only (F-07) |
| XSS via `innerHTML` / `dangerouslySetInnerHTML` | Zero occurrences in the client |
| `.env.example` vs `process.env` references | Zero drift |

---

## 6. Performance

No profiling was run. These are static observations with **estimated** severity, not measurements.

| Issue | Severity | Notes |
|---|---|---|
| Yjs docs held in-process with no eviction | **High** | Memory grows with every room ever opened in a process lifetime; a single Droplet makes this a hard ceiling. Needs an idle-doc eviction policy. |
| 60s snapshot interval iterating all docs | Medium | O(rooms) work every minute on the main thread. Fine at current scale, degrades linearly. |
| `express.json({ limit: '5mb' })` applied globally | Medium | A 5 MB ceiling on every endpoint is a cheap memory-amplification vector, especially with no global rate limit (F-03). Scope the large limit to the routes that need it. |
| Unmeasured N+1 risk in list endpoints | Unknown | Discovery, leaderboard, and activity feeds are the likely candidates. **Not verified** — needs query logging. |
| No DB index review | Unknown | The 12 migrations were not cross-checked against actual query predicates. Worth doing before launch. |

---

## 7. Security audit

### Confirmed vulnerabilities — worst first

1. **F-02** — unauthenticated secret exfiltration via the GitHub proxy. Blocklist bypass **proven by executing the regexes**; no public-repo enforcement; server token attached. **Critical.**
2. **F-05 + F-04 + F-03 together** — college OTP verification is defeatable: predictable generation, a bypassable attempt cap, and an unthrottled endpoint. Individually P1; jointly they break the platform's identity trust anchor.
3. **F-06** — PostgREST filter injection, unauthenticated. Private-room exposure not proven on the default path; the `my_college` branch is the real risk.
4. **F-09** — private recordings declared publicly cacheable.

### Potential risks requiring verification

- **F-20** — Spaces `..` traversal. Argued non-exploitable; **not proven**. Test it.
- **Prompt injection** into Gemini/Groq via user code or room content — the AI service files were not read in depth. Unassessed.
- **CSRF** on any cookie-bearing flow — Clerk's model likely covers this, but the token transport was not verified.
- **DB-level authorization** — all access control observed is application-layer. Whether Supabase RLS is enabled as a second line of defence is unknown. If the service key is used, RLS is bypassed entirely and application bugs become direct data exposure.

### Explicitly clean

No XSS via `innerHTML`/`dangerouslySetInnerHTML` (zero occurrences) · secure room ID generation · no privilege escalation via the member-role endpoint · no env-var drift · webhook signature verified.

---

## 8. Testing audit

**Current state:** 10 files, 58 tests, **all passing** — `auth`, `college`, `config`, `contributions`, `crdt`, `discovery`, `errorHandler`, `github`, `health`, `rooms`. All server-side. Zero client tests.

Notable: `crdt.test.ts` and `github.test.ts` exist and pass, yet F-01 and F-02 both live in exactly those areas. The tests cover the units, not the integration seams where both bugs sit. That is the gap to close.

### Highest-value tests to add, in order

1. **WS handshake → doc identity** — assert the doc the client syncs to is the same object the snapshot job persists. This single test catches F-01 and prevents the two handlers drifting again.
2. **`isBlocked` table-driven test** with nested paths (`apps/server/.env`, `config/.env.local`, `backend/id_rsa`) — catches F-02(b) and pins the fix.
3. **Concurrent OTP verification** — fire N parallel wrong guesses, assert `attempts` reaches N. Catches F-05.
4. **Lock overlap truth table** — the `[100,110]` vs `[1,5]` case. Catches F-07.
5. **Authorization boundary suite** — for each `optionalAuth` route, assert an anonymous caller cannot read a private resource. This is where undiscovered bugs are most likely.
6. **Logger output shape** — assert the timestamp parses as ISO-8601. One line, catches F-08 forever.
7. **Client smoke tests** — Vitest + React Testing Library on `RoomPage`, `CreateRoomPage`, `InvitePage`; then a Yjs convergence test with two in-memory clients.

---

## 9. Prioritized findings

| Priority | Issue | Location | Impact | Root Cause | Recommended Fix | Effort |
|---|---|---|---|---|---|---|
| **P0** | Yjs docName mismatch → all collaborative work lost on restart; recording dead; spectator delay dead | `ws/yjsHandler.ts:279,290` | Data loss | y-websocket derives docName from URL when none passed; doc registered under a different key | Pass explicit `docName` (`{nanoid}` / `{nanoid}:delayed`); mirror `challengeHandler.ts:121` | S |
| **P0** | Unauthenticated read of `.env`/secrets from any repo the server token can reach | `services/github.ts:19,27-31`; `routes/github.ts:100,121` | Critical breach | Blocklist anchored to full path not segment; no public-repo check; server token + `optionalAuth` | Segment-anchor regexes; assert repo is public; add `requireAuth` + rate limit | M |
| **P0** | No global rate limiting; OTP confirm endpoint unthrottled | `index.ts:23-78`; `routes/colleges.ts:67` | Abuse, brute force | Limiter applied per-route at only 7 sites | Mount global limiter after `helmet`; tighten auth/proxy routes | S |
| **P1** | Log timestamps corrupt in dev **and** prod (`I4O`) | `lib/logger.ts:7` | Blind in production | winston passes `'ISO'` to fecha as a token pattern | `winston.format.timestamp()` with no arg | XS |
| **P1** | OTP from non-cryptographic RNG | `services/resend.ts:20` | Predictable OTP | `Math.random()` is xorshift128+ | `crypto.randomInt(100000, 1000000)` | XS |
| **P1** | OTP attempt cap bypassable | `services/college.ts:189-218` | Brute-forcible OTP | Read-modify-write with no atomicity | Atomic increment via RPC or transaction | M |
| **P1** | PostgREST filter injection in search | `services/discovery.ts:173` | Possible data exposure; breaks valid searches | Raw interpolation into `.or()` filter grammar | Escape/reject filter metacharacters; cap length | S |
| **P1** | Line-lock overlap logic inverted | `routes/rooms.ts:1076` | Feature unusable | OR used where AND required | `.lte('start_line', end_line).gte('end_line', start_line)` | XS |
| **P1** | Private recordings publicly cacheable 24h | `routes/spaces.ts:107` | Private content leak via shared cache | Blanket `public` Cache-Control regardless of room type | `private, no-store` for private rooms | XS |
| **P1** | No migration runner | `apps/server/src/db/` | Env drift, no rollback | Migrations applied manually | `schema_migrations` ledger + `npm run migrate` | M |
| **P1** | `react-router-dom`, `dompurify` (via Monaco) vulns in shipped bundle | `apps/client/package.json` | Client-side exposure | Transitive pins | Bump router; Monaco 0.55.1→0.56.0 with y-monaco regression test | M |
| **P2** | Yjs docs never evicted from memory | `ws/yjsHandler.ts` | OOM ceiling on single Droplet | No idle-doc lifecycle | Evict after idle timeout + final snapshot | M |
| **P2** | No graceful shutdown flush | `index.ts` | Edits lost on every deploy | No `SIGTERM` handler | Flush all docs to DB before exit | S |
| **P2** | Zero client tests | `apps/client` | Regressions ship silently | No client test setup | Vitest + RTL; start with the 3 core pages | M |
| **P2** | 3 of 4 room types unreachable | `CreateRoomPage.tsx:10-12` | Built features deliver no value | UI flags never flipped | Enable per type as each is verified | S |
| **P2** | No request IDs / error aggregation / metrics | server-wide | Cannot diagnose production | Observability never built out | Request ID middleware; Sentry; WS+Judge0 gauges | M |
| **P2** | `rooms.ts` 1241-line god file | `routes/rooms.ts` | Maintenance drag | Organic growth | Split along existing seams | M |
| **P2** | Prod log files at CWD-relative paths | `lib/logger.ts:24-37` | Logs land unpredictably under PM2 | Relative paths | Absolute paths from config | XS |
| **P3** | Non-constant-time OTP compare | `services/college.ts:211` | Theoretical timing leak | `!==` on secret | `crypto.timingSafeEqual` | XS |
| **P3** | Silent empty catch | `ChallengeInterviewerView.tsx:138` | Errors invisible | `} catch {}` | Log it | XS |
| **P3** | Yjs persistence TODOs; room settings stub | `rooms.ts:433,463`; `RoomPage.tsx:351` | Incomplete surface | Deferred | Close after P0 fix | S |
| **P3** | Build-time dep vulns | root lockfile | Low — not shipped | Transitive | Bump opportunistically | S |
| **?** | Spaces `..` traversal | `routes/spaces.ts` | Unknown | Unvalidated key | **Test against live bucket before acting** | S |

---

## 10. Implementation roadmap

Ordered by dependency — each phase assumes the previous one landed.

### Phase 1 · Critical fixes

F-08 first (one line, and it is what makes the rest debuggable), then F-01, F-02, F-03. Add the doc-identity test and the `isBlocked` table test alongside their fixes.

**Exit criterion:** content survives a server restart; the GitHub proxy cannot serve `.env`; every route is throttled.

### Phase 2 · Reliability

F-10 (migration runner — needed before F-05 can ship), then F-05, F-04, F-16 as one hardening pass on college verification. Add graceful shutdown and the concurrent-OTP test.

**Exit criterion:** the OTP flow is brute-force resistant and a deploy loses no edits.

### Phase 3 · Architecture

F-06 and F-07 with the shared PostgREST filter helper. Split `rooms.ts`. Extract the WS doc-name helper so F-01's class of bug is structurally prevented.

**Exit criterion:** no raw interpolation into filter grammar anywhere; no file over ~400 lines in `routes/`.

### Phase 4 · Performance

Yjs doc eviction, snapshot-interval cost, scoped body limits. Then the measurement work this audit could not do: query logging for N+1, index review against the 12 migrations, and a load test of concurrent WS connections.

**Exit criterion:** memory flat under sustained room churn.

### Phase 5 · Product completeness

F-13 (enable room types one at a time, verifying each backend), F-19 room settings, F-09 recording privacy, F-14 TODO cleanup.

**Exit criterion:** every implemented backend is reachable from the UI.

### Phase 6 · Production hardening

F-11 dependency bumps (Monaco last — it needs the most testing), observability (request IDs, Sentry, metrics), the authorization-boundary test suite, F-20 runtime verification, and the unassessed items from §7 (RLS posture, prompt injection, CSRF).

**Exit criterion:** a user-reported error can be traced to a log line in under a minute.

---

## 11. Final assessment

### Current state

A substantial, competently built platform — roughly four phases of real feature work — with three defects severe enough to make it unshippable, all of them localized and none requiring architectural change. The gap between what is built and what works is smaller than the finding count suggests.

### What works well

Consistent auth model with `verifyOwnership` applied at every mutation site. A shared types package that keeps the tiers honest. Zero XSS surface in the client. Secure ID generation. No env-var drift. 58 passing server tests. Correct webhook signature verification. Properly blocked role escalation. Several of these are things teams get wrong; this codebase gets them right.

### Biggest problems

1. Collaborative editing does not persist — the core feature of a collaborative editor silently loses all work on restart.
2. An unauthenticated endpoint will hand out `.env` files.
3. Production is unobservable, so neither of the above would have been noticed from logs.

### Biggest risks

The secret-exfiltration path is the one that ends badly and irreversibly. Second: the compounding OTP weaknesses defeat college verification, which is the platform's differentiator — if that trust anchor is known-breakable, the feature's value goes with it. Third: manual migrations mean the fix for one of these can itself cause an outage.

### Most important missing pieces

A migration runner, global rate limiting, and observability. None are features; all three are the difference between a demo and a service.

### Top 10 fixes, in the order to make them

| # | Fix | Location |
|---|---|---|
| 1 | Log timestamps — one line. Do it first; everything below is easier to verify with working timestamps | `logger.ts:7` |
| 2 | Stop losing user work. Copy the pattern from `challengeHandler.ts:121` | `yjsHandler.ts:279,290` |
| 3 | Segment-anchor the blocklist, enforce public-repo, require auth. If it cannot ship today, unset `GITHUB_TOKEN` as interim mitigation | `services/github.ts` + `routes/github.ts` |
| 4 | Global rate limiter — unblocks nothing, prevents everything | `index.ts` |
| 5 | `crypto.randomInt`. One line | `resend.ts:20` |
| 6 | Swap OR for chained AND. One line, restores a whole feature | `rooms.ts:1076` |
| 7 | `private, no-store` for private rooms. One line | `spaces.ts:107` |
| 8 | Migration runner — required before the next fix can ship safely | `apps/server/src/db/` |
| 9 | Atomic attempt increment | `college.ts:189-218` |
| 10 | Escape the filter input | `discovery.ts:173` |

**Six of these ten are one-line changes.** Items 1, 5, 6, and 7 could all land in a single afternoon.

### Production readiness: not ready

Data loss on restart and an unauthenticated secret-read path are each independently blocking. After Phases 1–2 this would be ready for a limited beta; a general launch wants Phase 6's observability, because right now a production incident would be undiagnosable.

### Recommended next steps

Confirm the roadmap ordering, then start Phase 1 — items 1, 2, 3, 4 with their accompanying tests, as separate atomic commits.

One decision is needed before any code is touched: whether to unset `GITHUB_TOKEN` right now as interim mitigation for the exfiltration path. That is a config change taking seconds, and it closes the worst hole while the real fix is written.

---

## Appendix: finding index

| ID | Severity | Status | Summary | Primary location |
|---|---|---|---|---|
| F-01 | P0 | CONFIRMED | Yjs docName mismatch → data loss, dead recording, dead spectator delay | `ws/yjsHandler.ts:279,290` |
| F-02 | P0 | CONFIRMED | Unauthenticated GitHub proxy + bypassed secret blocklist | `services/github.ts:19,27-31` |
| F-03 | P0 | CONFIRMED | No global rate limiting | `index.ts:23-78` |
| F-04 | P1 | CONFIRMED | OTP from `Math.random()` | `services/resend.ts:20` |
| F-05 | P1 | CONFIRMED | OTP attempt-counter lost update | `services/college.ts:189-218` |
| F-06 | P1 | CONFIRMED | PostgREST filter injection | `services/discovery.ts:173` |
| F-07 | P1 | CONFIRMED | Lock overlap OR instead of AND | `routes/rooms.ts:1076` |
| F-08 | P1 | CONFIRMED | Corrupt log timestamps | `lib/logger.ts:7` |
| F-09 | P1 | CONFIRMED | Private recordings publicly cacheable | `routes/spaces.ts:107` |
| F-10 | P1 | CONFIRMED | No migration runner | `apps/server/src/db/` |
| F-11 | P1/P2 | CONFIRMED | 10 dependency vulns (2 shipped, 6 build-time) | root lockfile |
| F-12 | P2 | CONFIRMED | Zero client tests | `apps/client` |
| F-13 | P2 | CONFIRMED | 3 of 4 room types disabled in UI | `CreateRoomPage.tsx:10-12` |
| F-14 | P3 | CONFIRMED | Yjs persistence TODOs | `rooms.ts:433,463` |
| F-15 | P2 | CONFIRMED | Prod log files at relative paths | `logger.ts:24-37` |
| F-16 | P3 | CONFIRMED | Non-constant-time OTP compare | `college.ts:211` |
| F-17 | P2 | CONFIRMED | `rooms.ts` god file (1241 lines) | `routes/rooms.ts` |
| F-18 | P3 | CONFIRMED | Silent empty catch | `ChallengeInterviewerView.tsx:138` |
| F-19 | P3 | CONFIRMED | Room settings unimplemented | `RoomPage.tsx:351` |
| F-20 | ? | **NEEDS RUNTIME** | Spaces `..` path traversal | `routes/spaces.ts` |
