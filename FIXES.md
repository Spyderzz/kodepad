# Comprehensive Cost, Efficiency, and Bug Audit

**Audit Target:** Kodepad Web Application (`@kodepad/server`, `@kodepad/client`, `@kodepad/shared`)  
**Scope:** Full-stack Architecture, LLM Integrations (Gemini Flash/Pro, Groq), Redis Cache & State, Supabase / PostgreSQL Database, DigitalOcean Spaces (S3), Judge0 Code Execution Engine, Clerk Auth & Webhooks, React Client Re-renders & Hooks.  
**Auditor:** Senior Backend Engineer, Cloud Architect, Performance Engineer & Cost Optimization Specialist  
**Status:** Remediation in progress on `fix/codebase-audit`. Fixed items carry an inline **Status** line; the table below tracks the phased plan from section 15.

---

## Remediation Progress

| Phase | Item | Status |
| :--- | :--- | :--- |
| A1 | Challenge WS authorization bypass (8.1) | DONE |
| A2 | Hardcoded Python in challenge runner (8.2) | DONE |
| A3 | Clerk webhook 200 on DB failure (8.3) | DONE |
| A4 | PostgREST self-join in challenge submissions (4.6) | DONE |
| A5 | Recording buffer drain race (3.3) | DONE |
| B1 | Recording flush interval 5s to 45s (5, 10) | DONE |
| B2 | `room_snapshots` UNIQUE(room_id) + onConflict (4.1) | DONE |
| B3 | Judge0 synchronous `wait=true` (5) | DONE |
| B4 | Debounce shadow doc persistence (3.4) | DONE |
| B5 | Real AI token estimation (2.2, 2.3) | DONE |
| C1 | College leaderboard N+1 (3.5, 4.2) | DONE |
| C2 | Presigned S3 URLs for playback (10) | DONE |
| C3 | SSE line buffering in `AIPanel.tsx` (8.4) | DONE |
| C4 | Monaco / `RoomPage` re-render cascade (6.1, 6.2) | DONE |
| C5 | Discovery feed URL overflow (4.5) | DONE |
| D1 | Redis cache for Gemini explain/tests (2.1) | DONE |
| D2 | Batched nightly CP sync (7.3) | DONE |
| D3 | CollegeLeaderboard previous-week offset (6.3) | DONE |
| D4 | Consolidated room verification queries (4.3) | DONE |
| D5 | SpectatorDelay buffer + idle tick cleanup (7.2) | DONE |
| E1 | Lua token-bucket rate limiter (3.1) | DONE |

---

## Table of Contents
1. [1. External & Metered Services Usage Trace](#1-external--metered-services-usage-trace)
2. [2. Gemini & LLM Cost Audit](#2-gemini--llm-cost-audit)
3. [3. Redis Cache & Data Structure Audit](#3-redis-cache--data-structure-audit)
4. [4. Supabase & PostgreSQL Database Audit](#4-supabase--postgresql-database-audit)
5. [5. Hidden Cost Multipliers & Call Chains](#5-hidden-cost-multipliers--call-chains)
6. [6. Accidental Repeated Execution & Client-Side Loops](#6-accidental-repeated-execution--client-side-loops)
7. [7. Performance & Computational Bottlenecks](#7-performance--computational-bottlenecks)
8. [8. Reliability, Security & Functional Bug Audit](#8-reliability-security--functional-bug-audit)
9. [9. Cost-Efficiency Hierarchy & Decision Analysis](#9-cost-efficiency-hierarchy--decision-analysis)
10. [10. Quantified Impact & Findings Matrix](#10-quantified-impact--findings-matrix)
11. [11. Top 10 Cost Risks](#11-top-10-cost-risks)
12. [12. Top 10 Efficiency Improvements](#12-top-10-efficiency-improvements)
13. [13. Top 10 Bugs & Reliability Risks](#13-top-10-bugs--reliability-risks)
14. [14. Before vs. After Architecture Comparisons](#14-before-vs-after-architecture-comparisons)
15. [15. Phased Action Plan & Implementation Order](#15-phased-action-plan--implementation-order)
16. [16. Verification, Telemetry & Benchmark Plan](#16-verification-telemetry--benchmark-plan)

---

## 1. External & Metered Services Usage Trace

| Service | File / Component | Trigger | Frequency / Volume | Metering Metric | Risk Level |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Gemini API** (`@google/genai`) | `apps/server/src/services/gemini.ts`<br>`apps/server/src/routes/ai.ts` | User clicks "Explain", "Fix", "Generate Tests", or requests "Implement from Comment" | On-demand per user; capped at 30 req/min | Input + Output tokens, API invocations | **High** |
| **Groq API** (`groq-sdk`) | `apps/server/src/services/groq.ts`<br>`apps/server/src/routes/ai.ts`<br>`apps/client/src/hooks/useGhostText.ts` | 300ms pause in editor typing | Up to 20 req/min per user (throttled by rate limiter) | Input + Output tokens per completion | **Medium-High** |
| **Judge0 CE** | `apps/server/src/services/judge0.ts`<br>`apps/server/src/routes/execute.ts`<br>`apps/server/src/services/challenge.ts` | User runs code, or candidate submits challenge test cases | 1 submission + up to 30 sequential polling GETs per run | Compute CPU time, RAM, HTTP requests | **High** |
| **DigitalOcean Spaces (S3)** | `apps/server/src/services/recording.ts`<br>`apps/server/src/routes/spaces.ts`<br>`apps/client/src/hooks/useRecording.ts` | Periodic room recording flush every 5s; timeline playback range scrubbing | **720 PUTs/hr per active room**; 100+ GETs per playback session | PUT/GET requests ($0.005/10k), Egress bandwidth ($0.01/GB) | **Very High** |
| **Redis** (`ioredis`) | `apps/server/src/middleware/rateLimit.ts`<br>`apps/server/src/services/recording.ts`<br>`apps/server/src/services/contributions.ts`<br>`apps/server/src/services/collegeCommunity.ts`<br>`apps/server/src/services/discovery.ts` | Every HTTP request (rate limiter), every keystroke (recording buffer & shadow doc), leaderboard reads/writes | **10,000+ ops/min under modest load** | Memory usage (RAM), Operations/sec, Connection pool | **Very High** |
| **Supabase (PostgreSQL)** | `apps/server/src/services/supabase.ts`<br>All routes (`rooms.ts`, `ai.ts`, `profiles.ts`, etc.) | Room creation, snapshot persistence (60s), message history, permissions, leaderboard queries | Hundreds of queries/min; N+1 loops on discovery & leaderboards | Compute CPU, Connection count, Disk I/O, Row storage | **Very High** |
| **Clerk Auth & Svix Webhooks** | `apps/server/src/services/clerk.ts`<br>`apps/server/src/middleware/auth.ts`<br>`apps/server/src/routes/webhooks.ts` | Every authenticated HTTP request, user signup/update/deletion | Every API call + webhook deliveries | Monthly Active Users (MAU), Webhook deliveries | **Low-Medium** |
| **Resend API** | `apps/server/src/services/resend.ts`<br>`apps/server/src/services/college.ts` | Student enters `.edu` email for college verification OTP | On-demand (max 3/hr per email, 5/hr per user) | Emails sent ($20/50k) | **Low** |
| **GitHub REST API** (`@octokit/rest`) | `apps/server/src/services/github.ts`<br>`apps/server/src/routes/github.ts` | User imports public repository file tree or reads file contents | On-demand; 5-min Redis cache for tree & visibility | API rate limit (5,000 req/hr authenticated) | **Low-Medium** |
| **Competitive Programming APIs** | `apps/server/src/services/cpClients.ts`<br>`apps/server/src/services/profiles.ts` | User links CP account; nightly batch synchronization script | Nightly cron across all accounts + on-demand sync | Public API quotas, scraping rate limits, compute time | **Medium** |

---

## 2. Gemini & LLM Cost Audit

### 2.1 Missing Caching on Deterministic Tasks
* **Location:** `apps/server/src/services/gemini.ts` (`explainCode`, `suggestFix`, `generateTests`), `apps/server/src/routes/ai.ts`.
* **Issue:** Every call to `explainCode` or `generateTests` executes a live Gemini Flash stream even when identical code and language are submitted repeatedly across the same room or different rooms (e.g. classroom settings where 30 students inspect the exact same starter template).
* **Cost Impact:** 100% duplicate token cost for identical code explanations and unit tests.
* **Remedy:** Implement a SHA-256 content hash cache in Redis (`cache:ai:explain:{hash}`, `cache:ai:test:{hash}`) with a 24-hour TTL. Return cached responses immediately if found.
* **Status:** DONE. `streamToResponse` -- the single funnel every Gemini entry point already used -- now takes a cache kind and does a read-through against `cache:ai:{kind}:{sha256(prompt)}` in Redis with a 24-hour TTL, so a prompt already answered within the day is served without Gemini being called at all. `explain`, `fix` and `test` pass a kind (the remedy named `suggestFix` in the location but omitted it from the key list; it is cached too, under `cache:ai:fix:{hash}`). `implement` deliberately does not: it writes into the caller's buffer, where a day-old answer to a prompt that merely looks the same is a wrong answer. The digest covers the system prompt as well as the submitted code, so editing a system prompt retires every answer written under the old rules instead of serving them for another day, and the same snippet asked two different questions cannot collide. A hit is replayed as the same SSE frame sequence a live stream produces -- 256-character `{token, done:false}` slices, then one `{done:true}` -- so the streaming reader on the client needs no change, and it reports `tokens: 0`, matching the ghost-text precedent in 2.3: free upstream, still recorded. Write-through happens only after a stream runs to completion, so a truncated answer is never stored as the real one, and both the read and the write swallow a Redis failure into a warning -- a cache that is down costs money, not correctness. Pinned by `apps/server/src/__tests__/aiResponseCache.test.ts` (13 tests); 7 of them fail against the pre-fix service.

### 2.2 Broken Token Accounting in Database Logs
* **Location:** `apps/server/src/routes/ai.ts` (lines 218, 281, 345), `apps/server/src/services/aiUsage.ts`.
* **Issue:** In `/explain`, `/fix`, and `/test`, `logAiUsage` is invoked with a hardcoded `1` token (`logAiUsage(roomId, dbUserId, 'explain', language, 1, null, ...)`). Only `/implement` called `estimateTokens(fullText)`.
* **Consequence:** The system records 1 token used instead of ~500–1,500 tokens. Academic integrity session reports and cost allocation dashboards display wildly incorrect figures (underreporting token volume by 99.8%).
* **Remedy:** Calculate prompt tokens + response tokens using `estimateTokens(fullPrompt + fullText)` or extract token metadata from Gemini's response object.
* **Status:** DONE. Every Gemini stream now returns an `AIStreamResult` — the generated text plus what it cost, taken from the provider's own `usageMetadata.totalTokenCount` where the stream reports it and falling back to `estimateTokens(prompt + response)` where it does not — and `/explain`, `/fix`, `/test`, and `/implement` write that number into `tokens_used`. The three hardcoded `1`s are gone, and so is `/implement`'s `estimateTokens(fullText)`, which counted only the response and ignored the prompt it had just paid for.

### 2.3 Unlogged Ghost Text Completions
* **Location:** `apps/server/src/routes/ai.ts` (`/complete`, `/stream`), `apps/client/src/hooks/useGhostText.ts`.
* **Issue:** Ghost text completions executed via Groq are completely omitted from `ai_usage_logs`. Furthermore, when the user presses `Tab` to accept ghost text in Monaco, no acceptance event is sent to the backend.
* **Remedy:** Log ghost text completions asynchronously in `ai_usage_logs` with estimated token counts, and emit `POST /api/v1/ai/:logId/accepted` when accepted by the editor.
* **Status:** DONE. `/complete` and `/stream` now record a `ghost_text` row, and record it behind the response rather than in front of it: the row id is minted with `randomUUID()` before the completion runs, so it can travel out with the answer (`log_id` in the JSON body, and in the terminal SSE frame for `/stream`, which closes the response before the row is ever written), while the user and room lookups plus the insert run in the background. Ghost text fires on every 300ms pause in typing, so two lookups and a write on its latency path would have cost more than the logging is worth. Tokens come from Groq's `x_groq.usage.total_tokens` on the final chunk where it reports them, `usage.total_tokens` on the non-streaming call, and a chars/4 estimate otherwise. Cache hits are logged at zero tokens — free upstream, but still a suggestion whose acceptance belongs in the integrity report. Rows start at `accepted: false`, because for ghost text a suggestion that is never accepted has been dismissed, which is a known outcome rather than an unknown one, and `useGhostText` POSTs `/ai/:logId/accepted` on Tab. `roomNanoid` is threaded through `MonacoEditor` from `RoomPage` and `ChallengeCandidateView` — the two editors that can generate completions; the read-only ones need nothing.

### 2.4 Suboptimal Prompt Formatting & System Instructions
* **Location:** `apps/server/src/services/gemini.ts` (`buildPrompt`).
* **Issue:** System prompts (`EXPLAIN_SYSTEM`, `FIX_SYSTEM`, `TEST_SYSTEM`) are concatenated directly onto the user prompt string (`${systemPrompt}\n\n${userPrompt}`) rather than using the dedicated `systemInstruction` field in the Google GenAI SDK configuration.
* **Remedy:** Pass system instructions via `config.systemInstruction` in `client.models.generateContentStream()`, ensuring system prompt token caching and improved instruction adherence.

### 2.5 Multi-Query DB Overhead on Every AI Invocation
* **Location:** `apps/server/src/routes/ai.ts` (lines 215–218, 278–281, 341–345, 374–380).
* **Issue:** Every single AI request handler makes 2 to 3 redundant round-trip database queries:
  1. `resolveDbUserId(clerkId)` -> `SELECT id FROM users WHERE clerk_id = ...`
  2. `resolveRoomIdFromNanoid(roomNanoid)` -> `SELECT id FROM rooms WHERE nanoid = ...`
  3. In `/implement`: `SELECT id, tier FROM users WHERE clerk_id = ...`
* **Remedy:** Attach `dbUserId` and `tier` to `req.user` in the `clerkAuth` middleware via a short 5-minute Redis cache or JWT claims. Cache room nanoid-to-UUID mappings in Redis.

---

## 3. Redis Cache & Data Structure Audit

### 3.1 Rate Limiting Overhead (8–10 Redis Commands Per HTTP Request)
* **Location:** `apps/server/src/middleware/rateLimit.ts`.
* **Issue:** The sliding-window rate limiter runs a `MULTI` block on every incoming request:
  1. `ZREMRANGEBYSCORE`
  2. `ZADD` (storing `${now}:${randomUUID()}`)
  3. `ZCARD`
  4. `EXPIRE`
  On routes with nested rate limiters (e.g. `/api/v1/ai/*`, `/api/v1/execute`, `/api/v1/spaces/*`), this executes **two full MULTI pipelines (8–10 commands)** per HTTP request. Furthermore, on rate limit violation, a separate `ZRANGE` command is issued.
* **Impact:** High Redis CPU utilization and memory overhead storing UUID strings in sorted sets for every HTTP request.
* **Remedy:** Replace with a single atomic Redis Lua script implementing fixed-window or token-bucket rate limiting (1 command, 1 round trip, integer counter).
* **Status:** DONE. The limiter is now a token bucket decided entirely inside one Lua script: `HMGET` the two numbers it keeps for an identity -- tokens left and when they were last topped up -- refill by the elapsed time, spend one, `HSET`/`PEXPIRE`, and return the verdict, the remaining budget and the retry hint in a single reply. That reply is what removes the violation-path `ZRANGE` as well: the wait is computed where the tokens are. The script is invoked with `EVALSHA` against a SHA-1 taken of the body at module load, and the body itself is only sent when Redis answers `NOSCRIPT` -- once per server process, not once per request -- so the steady state is the one round trip the remedy asked for, and the routes that stack a global limiter under a per-route one now pay two commands where they paid eight to ten.

  Memory falls by more than the command count does. The sorted set held one member per request for the width of the window, so a caller at the limit of a 60/minute bucket occupied sixty `${now}:${uuid}` strings plus their scores; the hash holds two numbers whether the caller made one request or a thousand. Two deliberate choices inside the script: the clock comes from `redis.call('TIME')` rather than each API process stamping the bucket with its own `Date.now()`, because one host running fast would park `ts` in the future and stall refills for every other host (this makes the script non-deterministic, which Redis replicates by effect); and the bucket refills continuously instead of resetting on a window boundary, so a refused caller is told to wait for one token to accrue -- a second on a 60/minute bucket -- instead of waiting out the age of the oldest of sixty recorded requests. `Retry-After` is floored at one second, since a bucket generous enough to refill in under a millisecond would otherwise answer 0 and invite an immediate second refusal.

  Unchanged, because they are the contract: `fail_open` (503 `RATE_LIMIT_UNAVAILABLE` for OTP and the other abuse-sensitive routes, `next()` for broad traffic limits), the `X-RateLimit-*` and `Retry-After` headers, the `ratelimit:{bucket}:{identity}` keyspace, the user-over-IP identity, and the rule that the try/catch covers backend failure only and never the limit decision. `apps/server/src/__tests__/rateLimit.test.ts` grew from 7 tests to 13 -- the new ones pin one round trip per request once the script is cached, the key shape, continuous refill, the capacity ceiling on an idle bucket, and the non-zero retry hint -- and 10 of the 13 fail against the pre-fix middleware. The mock stands in for the script rather than running it, so the arithmetic is pinned as specified but a typo in the Lua would only be caught against a real Redis.

### 3.2 Keystroke-by-Keystroke Redis Writes in Recording Buffer
* **Location:** `apps/server/src/services/recording.ts` (`recordUpdate`), `apps/server/src/ws/yjsHandler.ts`.
* **Issue:** Every single Yjs update emitted on the server invokes `redis.lpush()` and `redis.expire()`. In a room with 10 collaborators typing simultaneously, this generates 50–100 Redis network operations per second.
* **Remedy:** Buffer updates in memory on the Node.js process and flush to Redis in batches every 500ms or when the buffer reaches 50 items.
* **Status:** DONE (by a cheaper route). `recordUpdate` now issues the `LPUSH` and the active-marker `EXPIRE` inside a single `MULTI`, halving the round trips per update without introducing a process-local buffer that a crash would lose. An in-memory batch was deliberately not added: the flush interval change (Phase B1) cuts the write volume that actually costs money, and buffering in the Node process would trade durability for it. Covered by `apps/server/src/__tests__/recording.test.ts`.

### 3.3 Critical Data Loss Race Condition in Recording Buffer Flush
* **Location:** `apps/server/src/services/recording.ts` (`flushRecordingBuffer`, lines 131–138).
* **Issue:**
  ```typescript
  const records = await redis.lrange(bufferKey, 0, -1);
  if (records.length === 0) return;
  await redis.del(bufferKey); // <-- RACE CONDITION!
  ```
  If any keystrokes/updates are pushed between `lrange` and `del`, those updates are permanently deleted from Redis and lost from the recording session.
* **Remedy:** Use atomic `RENAME` (renaming `recording:{roomId}:buffer` to a temporary processing key) or an atomic Lua script that pops all items.
* **Status:** DONE. `flushRecordingBuffer` now claims the buffer with an atomic Lua script (`CLAIM_BUFFER_SCRIPT`) that moves every pending record onto a `recording:{roomId}:flushing` staging list and clears the buffer in one server-side step, then returns the staging list. Updates written during the flush land in a fresh buffer and are picked up by the next flush. The staging list is deleted only after the segment upload succeeds, so a failed upload leaves the batch intact and the retry merges it with newer updates instead of losing it. `finalizeRecording` warns about and TTLs a staging list that is still non-empty. Covered by `apps/server/src/__tests__/recording.test.ts`.

### 3.4 Catastrophic Keystroke-by-Keystroke Full Document Serialization in Shadow Docs
* **Location:** `apps/server/src/services/contributions.ts` (`getOrCreateShadowDoc`, lines 270–285).
* **Issue:**
  ```typescript
  shadowDoc.on('update', async (_update: Uint8Array) => {
    const fullState = Y.encodeStateAsUpdate(shadowDoc);
    const remaining = await getRemainingTtl(requestId, roomNanoid); // <-- Calls redis.ttl()
    redis.set(shadowKey(roomNanoid, requestId), Buffer.from(fullState).toString('base64'), 'EX', remaining);
  });
  ```
  On **every single character typed** in a shadow contribution document:
  1. The entire document is encoded into a full binary snapshot.
  2. A network call `redis.ttl()` is made.
  3. A full base64 string of the entire document is written to Redis.
  Typing 500 characters triggers 1,000 Redis operations and serializes the full document 500 times.
* **Remedy:** Debounce shadow document persistence to Redis with a 2-second trailing timer and flush on disconnect or merge.
* **Status:** DONE. `scheduleShadowPersist()` arms a 2,000ms trailing timer per shadow key and each keystroke resets it, so a burst costs one TTL read, one encode, and one SET instead of three operations per character. The state is encoded when the timer fires rather than when the edit arrived, so the single write carries the whole burst. Every reader of the key flushes first — `mergeRequest` and `getDiff` call `flushShadowDoc()`, and shutdown calls the new `flushAllShadowDocs()` alongside `flushAllRooms()` — so the debounce window is not observable and a deploy does not discard the last two seconds of a contributor's work. Two related defects surfaced while wiring it up: `getRemainingTtl` treated Redis's `-2` ("key does not exist") as "assume 30 minutes", and the merge deletes the shadow key while the contributor may still be typing, so a late write recreated the merged document with a fresh TTL. The TTL helper now returns 0 for a missing key, and the merge cancels any pending write before the DEL. Covered by `src/__tests__/shadowPersist.test.ts` (5 tests).

### 3.5 N+1 Sequential Redis Calls in Leaderboard & Discovery
* **Location:** `apps/server/src/services/collegeCommunity.ts` (`getLeaderboard`), `apps/server/src/services/discovery.ts` (`getTrendingScores`).
* **Issue:** `getLeaderboard` iterates over 50 users, issuing `await redis.hgetall()` sequentially. `getTrendingScores` iterates over room IDs, issuing `await redis.zscore()` sequentially.
* **Remedy:** Use `redis.pipeline()` to batch all `HGETALL` and `ZSCORE` queries into a single network round trip.
* **Status:** DONE. `getLeaderboard` now pipelines every breakdown `HGETALL` into one round trip (`HGETALL` has no multi-key form, so the reads are pipelined rather than merged), and `getTrendingScores` reads the whole feed with a single `ZMSCORE` instead of a `ZSCORE` per room. Both run concurrently with the Supabase side of the same request. A hash that is missing or errors is still read back as zeroes, so an expired breakdown behaves as it did before.

---

## 4. Supabase & PostgreSQL Database Audit

### 4.1 Unbounded Storage Leak in `room_snapshots`
* **Location:** `apps/server/src/ws/yjsHandler.ts` (lines 224–240), `apps/server/src/db/migrations/001_rooms.sql`.
* **Issue:** `room_snapshots` schema has `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` with no unique constraint on `room_id`.
  Every 60 seconds per active room, `yjsHandler.ts` executes:
  ```typescript
  await supabase.from('room_snapshots').upsert({
    room_id: roomInfo.id,
    ydoc_state: Buffer.from(update),
    created_at: new Date().toISOString(),
  });
  ```
  Because `id` is the primary key and no `onConflict` is specified, PostgREST translates this into an **`INSERT` of a full binary blob (`BYTEA`) every 60 seconds**.
  A single active room inserts 60 full document snapshots per hour. 100 rooms insert 6,000 snapshots/hr. None are ever pruned.
* **Remedy:** Alter `room_snapshots` to add `UNIQUE(room_id)` (or add a dedicated `snapshot_type` column) and specify `{ onConflict: 'room_id' }` so snapshots update in place, or add a retention cleanup policy.
* **Status:** DONE. Migration `apps/server/src/db/migrations/013_room_snapshots_unique.sql` deletes all but the newest snapshot per room, then adds `room_snapshots_room_id_key UNIQUE (room_id)`; `persistSnapshot` in `yjsHandler.ts` passes `{ onConflict: 'room_id' }` so the write is an in-place update. The now-redundant `idx_room_snapshots_room_time` index is dropped — with one row per room the unique index serves the restore lookup, and a second index on a BYTEA-heavy table is pure write cost. Replay history is unaffected: it comes from `recording_segments`, not from these rows.

### 4.2 Severe N+1 Query Cascade in College Leaderboard
* **Location:** `apps/server/src/services/collegeCommunity.ts` (`getLeaderboard`, lines 115–156).
* **Issue:** After fetching top 50 users from Redis, the code loops through each user and executes:
  `const { data: user } = await supabase.from('users').select('username, display_name, avatar_url').eq('id', userId).single();`
  This executes **50 individual HTTP queries to Supabase** sequentially on every leaderboard view!
* **Remedy:** Extract all 50 `userId`s and run a single query:
  `supabase.from('users').select('id, username, display_name, avatar_url').in('id', userIds)`.
* **Status:** DONE. Profiles are fetched once, with `.in('id', userIds)`, and hydrated onto the ranked rows from a map — 1 request instead of 50 sequential ones. The entrant count is bounded by the `limit` argument (50 by default, and the route caps it), so this cannot grow into the URL-length problem that §4.5 describes. Covered by `apps/server/src/__tests__/leaderboard.test.ts`, which asserts the fan-out shape — one pipeline, one profile query, for 50 entrants — rather than just the numbers, so a regression to per-entrant reads fails the suite.

### 4.3 Redundant Multiple Queries on Single Endpoints
* **Location:** `apps/server/src/routes/rooms.ts`, `apps/server/src/routes/reports.ts`, `apps/server/src/routes/execute.ts`.
* **Examples:**
  * In `routes/reports.ts`: `rooms` table is queried **3 times** in the same request handler (`findRoomByNanoid`, `canViewReport`, `getSessionReport`).
  * In `routes/execute.ts`: `rooms` table is queried **twice** in the same POST handler (line 113 and line 143).
  * In `rooms.ts`: Every owner route runs `findRoomByNanoid` (`SELECT *`), then `resolveDbUserId`, then `getMemberRole` (3 queries) before running the actual action query.
* **Remedy:** Consolidate room verification into a single join query or cache room metadata in Redis.
* **Status:** DONE. `findRoomForCaller` in both `rooms.ts` and `reports.ts` reads the room and the caller's own `room_members` row in one PostgREST query: `room_members` is a *left* embed, so a room the caller has never joined still comes back, and the nested `users!inner(clerk_id)` filtered on the Clerk sub is what narrows the embedded array to the caller instead of the room’s whole roster. `verifyOwnership` serves its eight call sites through it unchanged, and the join and leave handlers use it directly; `getMemberRole` had no callers left and was deleted. In `reports.ts` the old `canViewReport` also re-selected the *same room* it had already fetched just to read `owner_id`; the access check now decides from the row it was handed.
  Error semantics are preserved rather than simplified. An empty embed means both "never joined this room" (403) and "no `users` row at all" (404), so a fallback `resolveDbUserId` still runs — but only on a path that is being refused either way, and in `reports.ts` only for a caller who may still be the owner without being listed as a member. Measured tables read per request, asserted in the tests: owner PATCH `[rooms, rooms]` (was `[rooms, users, room_members, rooms]`), non-owner `[rooms]` (was 3), member join `[rooms]` (was 3), leave `[rooms, room_members]` (was 3), AI report `[rooms]` (was `[rooms, users, rooms, room_members]`). One documented nuance: leaving a room that does not exist as an unsynced account now answers 404 NOT_FOUND rather than 404 USER_NOT_FOUND. `routes/execute.ts`, the third location named above, was already consolidated in phase C. Covered by nine new tests in `apps/server/src/__tests__/rooms.test.ts` and the new `apps/server/src/__tests__/reports.test.ts`, which pin the join string, the caller filter, the table sequence, and that the embed never reaches a response body.

### 4.4 Unbounded `SELECT *` in `getUserReports` & `getLanguages`
* **Location:** `apps/server/src/services/aiUsage.ts` (`getUserReports`), `apps/server/src/services/discovery.ts` (`getLanguages`).
* **Issue:**
  * `getUserReports` fetches **all historical log rows** for a user across all rooms with `rooms!inner(id, title)` with zero limit or pagination, aggregating in JavaScript.
  * `getLanguages` fetches all rows from `rooms` (`SELECT language FROM rooms WHERE is_live = true`) and runs `new Set()` in memory.
* **Remedy:** Replace `getUserReports` with a SQL `GROUP BY` RPC function. Replace `getLanguages` with `SELECT DISTINCT language FROM rooms WHERE is_live = true`.

### 4.5 PostgREST URL Overflow Vulnerability in `discoverRooms`
* **Location:** `apps/server/src/services/discovery.ts` (`discoverRooms`, lines 169–176).
* **Issue:** Under the `my_college` tab, the code fetches all user IDs belonging to the college, maps them into an array `userIds`, and interpolates them into `.in('owner_id', userIds)`.
  For a college with 2,000+ verified students, the generated query string exceeds the maximum HTTP URL length (8KB), causing HTTP 414 URI Too Long and crashing discovery for large colleges.
* **Remedy:** Use a database join / foreign table filter:
  `supabase.from('rooms').select('*, college_members!inner(college_id)').eq('college_members.college_id', params.college_id)`.
* **Status:** DONE, and two further defects in the same lines went with it. The member roster is no longer read: the college tab is now the ordinary feed query with `users!inner(college_members!inner(college_id))` embedded and `users.college_members.college_id` filtered, so the URL carries one id no matter how large the college grows. The audit's suggested embed (`rooms -> college_members`) has no foreign key to resolve — `rooms.owner_id` and `college_members.user_id` both point at `users` — so the join goes through `users`. Folding the tab into the shared query also restored the `language` and `q` filters, which the early-returning branch silently ignored, gave it an exact `count` instead of reporting the page length as the total, and put it behind the same error check rather than swallowing a failure into an empty feed. Separately, the branch skipped the `room_type` filter, so **any** caller asking for `?tab=my_college` — including an anonymous one, for whom no `college_id` resolves — was served every live **private** room's title, description and join nanoid; private rooms are invite-gated at `POST /rooms/:id/join`, so this was metadata disclosure rather than access, but the feed is now limited to `['public', 'college']` on both the college and trending paths. The `'__none__'` sentinel is gone with the roster read; it was a non-uuid value handed to a uuid column, which PostgREST rejected and the unchecked destructure turned into an empty list. Covered by `apps/server/src/__tests__/discoveryCollegeFeed.test.ts`, which asserts the query shape — the join, the filters, the bounded value lists — rather than the row count, so a regression to id interpolation fails the suite. Noted but not changed: `discovery.recordActivity` has no production call site, so `room:trending` is always empty and the trending tab always falls through.

### 4.6 PostgREST Self-Join Query Syntax Bug in `challenge.ts`
* **Location:** `apps/server/src/services/challenge.ts` (line 393).
* **Issue:**
  `const { data: question } = await supabase.from('challenge_questions').select('*, challenge_questions!inner(room_id)').eq('id', question_id).single();`
  `challenge_questions` attempts an inner join with itself on `room_id`, causing a PostgREST error.
* **Remedy:** Change query to `supabase.from('challenge_questions').select('*').eq('id', question_id).single()`.
* **Status:** DONE, and the underlying gap the broken embed was reaching for is now closed. The embed was an attempt to scope the question to the session's room, but because it errored, `submitAnswer` had **no** room check at all: `question_id` is caller-supplied, so a candidate could submit against another room's question bank. The query is now `select('*')` with an explicit `question.room_id !== session.room_id` rejection, and a PostgREST error is reported as 'Failed to load question' instead of being flattened into 'Question not found'. Covered by `apps/server/src/__tests__/challengeSubmit.test.ts`.

---

## 5. Hidden Cost Multipliers & Call Chains

### Chain A: Session Recording S3 PUT Explosion
```text
User action: User opens a room and starts typing
  → yDoc 'update' event fires on every keystroke
  → recordUpdate() → 2 Redis ops (LPUSH + EXPIRE) per keystroke
  → setInterval flushes every 5,000ms (5 seconds)
  → S3 Upload to DigitalOcean Spaces (.yjs.gz) [1 S3 PUT]
  → Supabase recording_segments UPSERT [1 DB Write]
Multiplicative factor:
  1 active room = 720 S3 PUTs/hr + 720 DB writes/hr
  50 active rooms = 36,000 S3 PUTs/hr + 36,000 DB writes/hr
```
* **Cost Risk:** S3 API rate limit exhaustion and unexpected storage API billing.
* **Optimization:** Increase flush interval to 30–60s, or trigger on inactivity / buffer size threshold (>25KB). Reduces S3 PUTs by **85–92%**.
* **Status:** DONE. `apps/server/src/ws/yjsHandler.ts` now flushes on a named `RECORDING_FLUSH_MS = 45_000` interval instead of 5,000ms — 80 S3 PUTs/hr per active room instead of 720, and the same reduction in `recording_segments` rows. No data is traded away for it: updates wait in the Redis buffer, and room teardown and process shutdown both flush before the doc is dropped, so the cost is replay granularity (a scrub resolves to the nearest 45s segment). The tick also gained a `.catch()` — now that a failed upload rejects rather than swallowing the batch, an uncaught rejection there would have taken the process down.

---

### Chain B: Recording Timeline Playback Multiplier
```text
User action: User opens Recording Timeline and scrubs playback
  → useRecording calculates 50 relevant segments
  → Sequential JS loop: for (const seg of relevantSegments)
      → fetch('/api/v1/spaces/...') [50 HTTP requests]
          → Express global rate limit [50 * 4 Redis ops = 200 Redis ops]
          → Express spaces rate limit [50 * 4 Redis ops = 200 Redis ops]
          → Supabase room check [50 DB queries]
          → Supabase user/membership check [50 DB queries]
          → AWS S3 GetObjectCommand [50 S3 GETs]
          → Node.js stream pipeline buffering into server RAM
      → Browser decompressGzipBrowser()
      → Y.applyUpdate(doc)
Multiplicative factor:
  1 scrub operation = 50 sequential HTTP requests + 400 Redis ops + 100 DB queries + 50 S3 GETs
```
* **Cost & Performance Risk:** Severe backend congestion, high latency scrubbing, and server memory consumption.
* **Optimization:** Generate short-lived (15-minute) signed S3/CDN URLs on the server, allowing the browser to fetch directly from Spaces/CDN with HTTP/2 concurrency, bypassing the backend server entirely.
* **Status:** DONE. `attachPlaybackUrls()` in `services/recording.ts` signs one fifteen-minute GET URL per segment, and `GET /rooms/:nanoid/recording/segments` returns them on the rows it already served. The room/membership check does not disappear, it moves *up* the request: the segment list is the single gate, and the URLs it hands back cover only that room's own objects, only for the next fifteen minutes. `useRecording` reads those URLs straight from Spaces, six in flight at a time, and applies the decoded updates in segment order afterwards, so the downloads race but the replay does not. The `/api/v1/spaces/*` proxy stays as the per-segment fallback for an expired URL, a bucket without CORS configured, or a segment the server could not sign. Signing asks for `ResponseContentEncoding: 'identity'` so Spaces does not advertise the stored gzip and have `fetch()` inflate it, and the client sniffs the gzip magic number anyway, so a layer that ignores the override cannot break replay. A 50-segment scrub goes from 50 sequential proxied requests (400 Redis ops, 100 DB queries, 50 streams through server RAM) to 1 API call plus 50 direct reads the server never touches. Covered by `src/__tests__/playbackUrls.test.ts`: one URL per segment, the encoding override, the fifteen-minute expiry, and an unsignable segment degrading to the proxy rather than failing the timeline.

---

### Chain C: Code Execution & Polling Fanout
```text
User action: User clicks "Run Code" in editor
  → POST /api/v1/execute
      → 2 Rate limit checks (10 Redis ops)
      → Judge0 POST /submissions?wait=false [1 HTTP POST]
      → Supabase room lookup [1 DB query]
      → Redis SETEX exec:ctx [1 Redis op]
      → Supabase user lookup + college lookup + activity record [3 DB queries + 3 Redis ops]
  → Client polls GET /api/v1/execute/:token every 500ms (10–20 polls)
      → Each poll: 1 Rate limit check (4 Redis ops) + 1 Judge0 GET [10–20 HTTP GETs]
  → On completion:
      → Redis GET exec:ctx + Supabase user lookup + execution_logs INSERT + Redis DEL
Multiplicative factor:
  1 code run = 15–25 HTTP requests + 60–100 Redis ops + 6 DB queries + 15–20 Judge0 calls
```
* **Optimization:** Use Judge0's synchronous `wait=true` parameter (`POST /submissions?wait=true`). The server holds the request and returns the result in 1 single HTTP call, eliminating all 15–20 polling requests and execution context Redis stashing.
* **Status:** DONE. `executeCode()` in `services/judge0.ts` POSTs `wait=true` and returns the mapped result; `POST /execute` answers with it, so the client no longer polls at all. `wait` is gated by Judge0's own `ENABLE_WAIT_RESULT`, so a 4xx refusal flips a per-process latch and falls back to `pollUntilComplete()` rather than breaking execution on a deployment that has it off. The `exec:ctx:{token}` Redis stash is gone — `execution_logs` is written from POST, where the language, source, and caller are still in hand, which also ends the `language: 'unknown'` rows a stash expiry used to produce. The room lookup that fed both the log row and the college credit was two reads of the same row; it is now one. `GET /:token` stays as a fallback for a client that polls and no longer logs, so the row cannot be written twice.

---

### Chain D: Challenge Test Runner Sequential Blocking Loop
```text
Candidate action: Candidate clicks "Submit Challenge" with 10 test cases
  → POST /api/v1/rooms/:nanoid/challenge/submit
  → runTests() loop: for (let i = 0; i < 10; i++)
      → Judge0 submitCode('python', code, tc.input) [Hardcoded Python bug!]
      → Polls Judge0 up to 30 times with 1-second setTimeout sleep
      → Takes 1–3 seconds per testcase
Multiplicative factor:
  1 submission = 10–300 sequential Judge0 calls, blocking HTTP request for 10–30 seconds
```
* **Optimization:** Fix the hardcoded language bug. Run test cases concurrently using `Promise.all` with Judge0 `wait=true`. Reduces submission latency from 20s to 1.5s.
* **Status:** DONE for the language bug (A-phase: the room's configured language, falling back to Python only when it has no Judge0 runtime) and for the polling — `runTests` now calls `executeCode`, so each case is one HTTP call instead of a submit plus up to 30 one-second polls. The cases are still run one after another on purpose: Judge0 CE runs a fixed worker pool, and firing a whole question at it through `Promise.all` queues the submissions inside Judge0 rather than parallelising them, while making one slow case delay every other. The sequential-poll cost, which was most of the 20s, is what went away.

---

## 6. Accidental Repeated Execution & Client-Side Loops

### 6.1 `RoomPage.tsx` Keystroke-Driven Re-render Cascade
* **Location:** `apps/client/src/pages/RoomPage.tsx` (lines 140, 325, 360).
* **Issue:** In `RoomPage.tsx`:
  `const code = (currentFile && doc ? getYText(currentFile).toString() : ytext?.toString()) ?? '';`
  `code` is held in local React component state and updated on every editor change. Every keystroke triggers a full re-render of `RoomPage`, which passes new object/callback references to `<AIPanel code={code} />` and `<RecordingTimeline onTimeChange={() => {}} />`.
* **Result:** `AIPanel` recreates `streamAI` on every keystroke. `RecordingTimeline`'s `useEffect` cancels and restarts its `requestAnimationFrame` playback animation loop on every single character typed.
* **Remedy:** Do not store full document text in `RoomPage` root state. Pass `getYText` or access the Monaco model directly via refs when the user clicks an action button. Memoize `<RecordingTimeline>` and pass stable callbacks via `useCallback`.
* **Status:** DONE. `code` was not state, but it was worse than state: a plain expression in the render body, so the whole document was stringified on every render of the page and handed to `AIPanel` as a new prop. It is now a `getCode()` callback that `handleRun` and the AI panel invoke when the user actually presses something, which also takes the document text out of `handleRun`'s dependencies — the Ctrl+Enter listener no longer rebinds as the file changes. The no-op `onTimeChange={() => {}}` is gone rather than memoised, since a fresh arrow per render was the only thing it ever contributed, and `RecordingTimeline` is now `memo`-wrapped and reads the callback through a ref, so it is immune to an unstable parent regardless. The actual per-keystroke re-render, though, was neither of those: `useAwareness` subscribes to `awareness.on('change')`, which fires for the local client too — y-monaco writes the local cursor on every selection move — and it published a newly built array each time, so a solo session re-rendered the entire page on every character with an identical list of nobody. It now returns the previous array when no remote id, name, colour, cursor or selection differs. Pinned by `apps/client/src/__tests__/useAwareness.test.ts`.

### 6.2 Monaco Editor Full String Cloning on Every Keystroke
* **Location:** `apps/client/src/components/editor/MonacoEditor.tsx` (line 175).
* **Issue:**
  `editor.onDidChangeModelContent(() => { if (onCodeChange) onCodeChange(editor.getValue()); });`
  `editor.getValue()` clones and allocates the entire document string in JavaScript memory on every keystroke. In a 5,000-line codebase, typing 100 characters creates 100 large full-buffer strings, triggering rapid V8 garbage collection pauses.
* **Remedy:** Remove `onCodeChange(editor.getValue())` from the real-time keystroke handler; read `editor.getValue()` on-demand only when running code or invoking AI.
* **Status:** DONE. The `onDidChangeModelContent` listener that called `onCodeChange(editor.getValue())` is deleted, and the `onCodeChange` prop with it. Reading the document is now pull, not push: `MonacoEditor` exposes a `MonacoEditorHandle` with `getCode()` through React 19's `ref` prop, and its one consumer, `ChallengeCandidateView`, calls it when the candidate runs or submits instead of holding a `code` state that every keystroke replaced. That state also drove a full page re-render per character and, because starter code was seeded into it while the editor itself is Yjs-bound and was never given the starter text, a candidate who ran without typing executed code they could not see; the starter text is now a ref consulted only when the editor is empty, so the fallback survives without the shadow copy.

### 6.3 "Previous Week" Tab Broken in College Leaderboard
* **Location:** `apps/client/src/components/room/CollegeLeaderboard.tsx` (lines 49, 73–75).
* **Issue:**
  ```typescript
  const [activeTab, setActiveTab] = useState<'current' | 'previous'>('current');
  useEffect(() => {
    fetchLeaderboard(getWeekString()); // <-- Always calls getWeekString() with offset 0!
  }, [collegeId, activeTab]);
  ```
  Clicking "Previous Week" changes `activeTab`, but the `useEffect` always requests `getWeekString()` (the current week).
* **Remedy:** Pass the offset to `getWeekString`:
  `fetchLeaderboard(getWeekString(activeTab === 'previous' ? -1 : 0))`.
* **Status:** DONE. The week a tab asks for now comes from the tab: a `TAB_OFFSET` map gives `current: 0` and `previous: -1`, the requested `YYYY-WW` key is derived from `activeTab` with `useMemo`, and the effect requests that key rather than calling `getWeekString()` bare. The formula inside `getWeekString` is left exactly as it was on purpose -- it mirrors `currentWeek` in the server's `collegeCommunity.ts`, and the string is a Redis key, so agreeing with the writer matters more than being canonical ISO-8601. Three defects in the same tab were fixed with it, because fixing only the offset leaves the tab visibly wrong: the Retry button also called `getWeekString()` with no offset, so retrying on the previous week silently jumped back to the current one; `if (myRank) setUserRank(myRank)` never cleared the card, so switching to a week the user has no rank in kept the other week's rank and score sitting above the new table; and the loading, error and empty states rendered either a hardcoded, unclickable pair of buttons that always highlighted "This Week" or no tabs at all -- so a user who picked a week their college had no activity in had no way back. All four states now share one `LeaderboardHeader`/`WeekTabs` pair carrying `aria-pressed`, and the empty-state copy names the week it is talking about. A request token guards against two quick switches landing out of order. Pinned by `apps/client/src/__tests__/collegeLeaderboardWeek.test.tsx` (11 tests); 10 of them fail against the pre-fix component.

---

## 7. Performance & Computational Bottlenecks

### 7.1 Linear O(N) Socket Search in WebSocket Disconnects & Reactions
* **Location:** `apps/server/src/ws/chatHandler.ts` (`unregisterChatClient`, `handleChatReaction`).
* **Issue:**
  `unregisterChatClient` iterates through all rooms and all client objects:
  ```typescript
  for (const [roomId, clients] of Object.entries(roomClients)) {
    for (const client of clients) {
      if (client.ws === ws) { ... }
    }
  }
  ```
  On every client disconnection, it performs an O(total_connections) linear scan across all rooms. Similarly, `handleChatReaction` scans all rooms to discover which room a WebSocket belongs to.
* **Remedy:** Attach `roomId` directly to the `ws` instance (e.g. `(ws as any)._roomId = roomId`) and maintain a `Map<WebSocket, string>` lookup.

### 7.2 Memory Accumulation in `SpectatorDelay` Buffer
* **Location:** `apps/server/src/ws/spectatorDelay.ts` (lines 42, 80–84).
* **Issue:**
  1. A `setInterval` ticks every 100ms for every room, even when idle with 0 spectators.
  2. Buffer pruning only triggers when `lastAppliedIndex > 1000`:
     `if (this.lastAppliedIndex > 1000) { this.buffer.splice(0, this.lastAppliedIndex); }`
     In rooms with low activity (e.g. 200 edits/hour), `lastAppliedIndex` never exceeds 1,000, so `this.buffer` retains all historical updates in server RAM for hours.
* **Remedy:** Prune buffer entries older than `cutoff` during the tick if `lastAppliedIndex > 50` or after 15 seconds. Pause tick intervals when no spectator clients are connected.
* **Status:** DONE. A tick now compacts the buffer once more than 50 entries have been applied or the oldest applied entry has sat there 15s past its delay window, whichever comes first — so the low-traffic room the old 1,000 threshold never rescued is bounded by age instead of by rate. When the delayed doc has caught up to everything buffered, the tick drops the whole buffer and clears its own interval; `addUpdate` starts it again on the next edit. An open room that nobody is editing therefore holds no timer and no updates at all, where it used to hold a 100ms interval for its whole life.
  The interval is keyed on outstanding work rather than on connected spectators, which is the stronger of the two conditions here: applying is what makes an entry prunable, so a delay that stopped applying while unwatched would trade this leak for a bigger one, and it could not apply early to catch up without showing a spectator who joins at *t* content from *t* rather than from *t* - delay. Covered by `apps/server/src/__tests__/spectatorDelay.test.ts`, which drives the buffer with fake timers: 300 updates at a low edit rate leave fewer than 20 entries behind, the buffer empties once the doc has caught up, and `vi.getTimerCount()` pins that the interval exists only while something is still held back and never restarts after `destroy()`.

### 7.3 Sequential Blocking Nightly CP Stats Synchronization
* **Location:** `apps/server/src/services/cpClients.ts` (`syncAllCpStats`).
* **Issue:** Fetches all rows from `user_cp_accounts` and processes them sequentially in a single `for` loop with `await sleep(200)`. For 2,000 linked accounts, this runs for 15+ minutes on the main event loop.
* **Remedy:** Process accounts in concurrent batches of 10 with `p-limit` or worker tasks, and batch Supabase updates.
* **Status:** DONE. `syncAllCpStats` now works in batches of `SYNC_CONCURRENCY = 10`: ten fetches in flight, then a single `upsert(rows, { onConflict: id })` for whatever they returned, with the 200 ms pause moved from between accounts to between batches and dropped after the last one. 2,000 accounts cost 200 Supabase round trips instead of 2,000, and the fifteen-minute run becomes roughly ninety seconds. No dependency was added -- a local `chunk()` helper plus `Promise.all` does what `p-limit` would. Batching also forced out a latent data-loss bug in the same lines: PostgREST compiles one `INSERT` per batch and rejects rows that disagree about their columns, so every row carries the same keys and a stat the platform did not report falls back to the value already stored rather than to `null`. The fetchers answer `{}` for an API outage exactly as they do for an unrated Codeforces user, so the old per-row update wrote those blanks over good ratings and marked them `verified`; an outage no longer erases what is stored. The platform switch moved into `fetchCpStats`, whose `default` branch now logs the unknown platform instead of failing the account silently. Pinned by `apps/server/src/__tests__/cpSync.test.ts` (12 tests); 10 of them fail against the pre-fix service.

---

## 8. Reliability, Security & Functional Bug Audit

### 8.1 [CRITICAL BUG] Authorization Bypass in Challenge WebSocket
* **Location:** `apps/server/src/ws/challengeHandler.ts` (`validateChallengeAccess`, `handleChallengeConnection`).
* **Vulnerability:** When a WebSocket connection provides `?candidate={candidateDbUserId}`, `validateChallengeAccess` resolves the caller's role but **never verifies that the caller is the room owner**. Any participant or spectator can connect to `/ws/challenge/:nanoid?candidate=:victimUserId` and view/modify any candidate's private test document.
* **Fix:** Enforce `if (candidateId && role !== 'owner') return { error: 'Forbidden', code: 4003 };`.
* **Status:** DONE. `validateChallengeAccess` now derives `role = 'owner'` from `rooms.owner_id` instead of trusting the `room_members` row alone, and `handleChallengeConnection` closes the socket with 4003 when `candidateId` names anyone but the caller and the caller is not the owner. Covered by `apps/server/src/__tests__/challengeWs.test.ts` (8 cases: own doc, cross-candidate, spectator, anonymous, owner, owner without a membership row, owner with a stale `spectator` role, non-challenge room).

### 8.2 [CRITICAL BUG] Hardcoded Python Language in Challenge Test Runner
* **Location:** `apps/server/src/services/challenge.ts` (line 41), `apps/client/src/pages/ChallengeCandidateView.tsx` (line 125).
* **Bug:** In `runTests`, line 41 hardcodes `submitCode('python', code, tc.input)`. In `ChallengeCandidateView.tsx`, `executeCode('python', code, ...)` is also hardcoded.
* **Impact:** Any challenge created in JavaScript, TypeScript, C++, Java, or Go will send code to Python's Judge0 runner and fail with syntax errors.
* **Fix:** Pass the question/room `language` parameter dynamically to `submitCode` and `executeCode`.
* **Status:** DONE. `runTests` is now typed `SupportedLanguage` and forwards it to `submitCode`; `submitAnswer` resolves the language from `rooms.language` through a new `resolveRoomLanguage` helper that validates against `SUPPORTED_LANGUAGES` and falls back to `python` with a warning, because the column is free-form `TEXT` and an unknown value would otherwise submit a Judge0 request with `language_id: undefined`. On the client, `ChallengeCandidateView` derives the language from the loaded room meta for both `executeCode` and Monaco, and `ChallengeInterviewerView` passes it down to `CandidateViewer` (the unused `filename` prop was dropped rather than left saying `solution.py`). Covered by `apps/server/src/__tests__/challengeSubmit.test.ts`.

### 8.3 [HIGH BUG] Clerk Webhook Desynchronization on Database Errors
* **Location:** `apps/server/src/routes/webhooks.ts` (lines 86–94).
* **Bug:** If `supabase.from('users').upsert()` fails during a `user.created` event, the catch block logs the error but still responds with HTTP 200 `{ success: true }`. Svix considers the delivery successful and will not retry. The user account is never created in Supabase, leading to permanent `USER_NOT_SYNCED` errors on all subsequent user actions.
* **Fix:** Return HTTP 500 when `upsertError` occurs so Svix triggers its exponential retry policy.
* **Status:** DONE, for all three events rather than just `user.created` — `user.updated` and `user.deleted` had the same log-and-continue shape. Each failed write now throws a `WebhookPersistenceError`, which the route's existing catch turns into HTTP 500 with code `WEBHOOK_PERSISTENCE_FAILED` (an unexpected crash still returns 500 as `WEBHOOK_ERROR`). All three writes key on `clerk_id` via upsert/update, so redelivery is idempotent. Signature and header rejections deliberately keep their 401/400 — those are permanent failures and must not be retried. Covered by `apps/server/src/__tests__/clerkWebhook.test.ts`.

### 8.4 [HIGH BUG] Partial SSE Token Dropping in `AIPanel.tsx`
* **Location:** `apps/client/src/components/ai/AIPanel.tsx` (lines 66–78).
* **Bug:** `TextDecoder.decode(value, { stream: true })` splits chunks on `\n` without maintaining an incomplete line buffer across chunks. If a `data: {"token": "..."}` JSON payload is split across TCP packets, `JSON.parse` fails in the first chunk and is silently swallowed by `catch {}`, dropping words from the AI stream.
* **Fix:** Maintain a `buffer` string across reader loops; only parse complete lines ending with `\n`.
* **Status:** DONE. The reader now carries a `pending` fragment across iterations: each chunk is appended to it, split on newlines, and everything before the final newline is handled while the remainder waits for the next read. On the last read there is no next read, so the remainder is treated as complete, and a body cut short of its trailing blank line no longer loses its final frame. Two further defects in the same loop went with it. `if (data === '[DONE]') break;` broke only the inner `for`, so the reader kept consuming; termination is now a `consume()` predicate that ends the outer loop, and it honours the `{ done: true }` frame the server actually sends, which was previously ignored entirely. And `{ error, done: true }` — how a mid-stream failure is reported, the status line being long gone by then — was parsed and then discarded, presenting a truncated answer as a whole one; it now sets the panel's error. Pinned by `apps/client/src/__tests__/aiPanelStream.test.tsx`, the client workspace's first test file, which serves the wire one byte per `read()` so that no chunk holds a complete line: all six cases fail against the previous loop.

### 8.5 [MEDIUM BUG] Sequential 10-Query Loop in `generateUniqueSlug`
* **Location:** `apps/server/src/services/showcase.ts` (lines 32–43).
* **Issue:** `generateUniqueSlug` loops up to 10 times, executing `await supabase.from('showcases').select('id').eq('slug', slug)` on each iteration to check for collisions.
* **Fix:** Increase slug length to 10 characters (giving 60+ bits of entropy) and insert directly; catch unique constraint violation on collision.

---

## 9. Cost-Efficiency Hierarchy & Decision Analysis

When optimizing metered services and infrastructure in Kodepad, apply the following decision framework:

```
                  ┌───────────────────────────────┐
                  │ 1. Can it be eliminated?      │
                  │ (e.g. Judge0 polling loop)    │
                  └──────────────┬────────────────┘
                                 │ Yes / No
                  ┌──────────────▼────────────────┐
                  │ 2. Can it be cached?          │
                  │ (e.g. Gemini explain/tests,   │
                  │  user roles, rate limits)     │
                  └──────────────┬────────────────┘
                                 │ Yes / No
                  ┌──────────────▼────────────────┐
                  │ 3. Can it be batched?         │
                  │ (e.g. Leaderboard queries,    │
                  │  Recording buffer flushes)    │
                  └──────────────┬────────────────┘
                                 │ Yes / No
                  ┌──────────────▼────────────────┐
                  │ 4. Can it bypass backend?     │
                  │ (e.g. Direct S3 presigned URL)│
                  └──────────────┬────────────────┘
                                 │ Yes / No
                  ┌──────────────▼────────────────┐
                  │ 5. Can it run asynchronously? │
                  │ (e.g. AI usage logging)       │
                  └───────────────────────────────┘
```

---

## 10. Quantified Impact & Findings Matrix

| Priority | Problem | Location | Trigger | Current Operations | Recommended Operations | Cost Impact | Performance Impact | Fix Summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| **P0 (DONE)** | Challenge WS Auth Bypass | `ws/challengeHandler.ts` | Candidate connects with `?candidate=` param | 0 auth checks on interviewer role | 1 check (`role === 'owner'`) | None | **Critical Security** | Restrict `candidateId` doc access strictly to room owners. |
| **P0 (DONE)** | Hardcoded Python in Challenge Runner | `services/challenge.ts`<br>`ChallengeCandidateView.tsx` | Challenge test execution & submission | Always runs Python in Judge0 | Dynamic language execution | Low (wasted compute) | **Critical Functionality** | Pass dynamic room/question `language` to Judge0. |
| **P0 (DONE)** | Clerk Webhook 200 on DB Failure | `routes/webhooks.ts` | User signup with temporary DB glitch | Returns 200; Svix drops retry | Returns 500; Svix retries | Low | **High Data Integrity** | Return 500 on `upsertError` so Svix retries. |
| **P1 (DONE)** | Excessive S3 Recording Flushes | `ws/yjsHandler.ts`<br>`services/recording.ts` | Active room timer (every 5s) | 720 S3 PUTs + 720 DB writes/hr | 60–120 S3 PUTs + DB writes/hr | **Very High (85% S3 PUT reduction)** | High I/O reduction | Increase flush interval to 30–60s or flush on buffer threshold. |
| **P1 (DONE)** | Unbounded `room_snapshots` Inserts | `ws/yjsHandler.ts`<br>`001_rooms.sql` | Active room timer (every 60s) | 60 BYTEA inserts/hr per room | 1 upsert in-place per room | **High Storage Reduction** | High DB bloat reduction | Add `UNIQUE(room_id)` and `{ onConflict: 'room_id' }`. |
| **P1 (DONE)** | Spaces Proxy Memory & Request Fanout | `routes/spaces.ts`<br>`useRecording.ts` | Scrubbing recording timeline | 50 sequential HTTP requests through server | 1 presigned S3/CDN batch request | **High Bandwidth & Compute** | **90% faster scrub load time** | Generate 15-min presigned S3/CDN URLs; fetch directly in client. |
| **P1** | Shadow Doc Keystroke Full Serialization (DONE) | `services/contributions.ts` | Contributor typing in shadow doc | 2 Redis ops + full doc encode per key | 1 debounced write every 2s | **High (95% Redis write reduction)** | High CPU & event loop relief | Debounce shadow doc Redis persistence by 2,000ms. |
| **P1 (DONE)** | Missing Token Accounting in AI Logs | `routes/ai.ts`<br>`services/aiUsage.ts` | Explain, fix, or test AI call | Hardcoded `1` token logged | `estimateTokens(prompt + text)` | Low Direct Cost | **High Audit Accuracy** | Compute real prompt/response token count before logging. |
| **P2** | Judge0 Polling Overhead (up to 30 polls) (DONE) | `services/judge0.ts`<br>`routes/execute.ts` | User clicks "Run Code" | 1 POST + 10–20 GET polls + 40 Redis ops | 1 synchronous POST (`wait=true`) | **Medium (90% HTTP request reduction)** | **50% faster code execution** | Submit code with `wait=true` and return immediately. |
| **P2 (DONE)** | Sliding Window Redis Overhead (8–10 ops) | `middleware/rateLimit.ts` | Every API HTTP request | 8–10 Redis ops (MULTI sorted set) | 1 atomic Lua script / INCR | **High Redis CPU & RAM reduction** | Lower API latency | Replace ZADD sorted set with atomic Lua token bucket. |
| **P2 (DONE)** | N+1 Supabase & Redis in Leaderboard | `services/collegeCommunity.ts` | User opens College Leaderboard | 50 sequential Redis + 50 DB queries | 1 Redis pipeline + 1 Supabase IN query | **Medium Database Load** | **95% faster leaderboard load** | Use `redis.pipeline()` and `users.select().in('id', userIds)`. |
| **P2** | Monaco Editor Full String Cloning (DONE) | `MonacoEditor.tsx` | Keystroke in editor | `editor.getValue()` clones full text | Access model on-demand via ref | Low | **High Client Memory Relief** | Remove `getValue()` from `onDidChangeModelContent`. |
| **P2** | Discovery Feed College URL Overflow (DONE) | `services/discovery.ts` | "My College" discovery tab | `in('owner_id', 2000_ids)` in URL | Database inner join on `college_members` | Low | **High Bug Fix (Prevents 414)** | Replace array interpolation with relational table filter. |
| **P3 (DONE)** | Duplicate DB Queries across Route Handlers | `routes/rooms.ts`, `reports.ts`, `execute.ts` | Room, report, and execute API calls | 3–5 duplicate room queries per request | 1 consolidated query / Redis cache | **Medium Supabase Query Reduction** | Moderate latency gain | Consolidate room metadata lookups into single query. |
| **P3 (DONE)** | Missing Redis Caching on Gemini Queries | `services/gemini.ts` | Repeat code explain/tests | Full Gemini Flash call on repeat code | Redis SHA-256 cache hit | **Medium LLM Token Reduction** | Instant AI response on hit | Cache deterministic explanations/tests in Redis for 24h. |
| **P3** | Linear O(N) WebSocket Connection Scan | `ws/chatHandler.ts` | WebSocket disconnect | Scans all rooms and clients O(N) | O(1) Map lookup | Low | Event loop efficiency at scale | Store `roomId` on `ws` instance; use `Map<WebSocket, string>`. |
| **P3 (DONE)** | College Leaderboard "Previous Week" Tab | `CollegeLeaderboard.tsx` | User clicks "Previous Week" | Fetches current week (offset 0) | Fetches week with offset -1 | None | **Functional Bug Fix** | Pass offset `-1` to `getWeekString()`. |

---

## 11. Top Cost Risks

Ranked by financial exposure at scale:

1. **DigitalOcean Spaces S3 PUT Bombardment (`yjsHandler.ts`):** 720 PUT operations per active room/hour. At 1,000 active rooms, this generates 720,000 S3 PUT requests per hour (17.2 million PUTs/day), causing severe API rate-limiting and unexpected cloud storage charges.
2. **PostgreSQL Database Storage Bloat (`room_snapshots`):** Inserting full `BYTEA` snapshots every 60 seconds without deduplication or cleanup accumulates hundreds of gigabytes of unindexed binary data in PostgreSQL.
3. **[DONE] Repeated Gemini LLM Calls on Identical Starter Templates:** Classroom and hackathon usage patterns where hundreds of participants click "Explain Code" or "Generate Tests" on identical problem starter templates without response caching.
4. **Keystroke-Driven Shadow Document Redis Overwrites:** Every single keystroke in a contribution request serializes the full Yjs document and calls `redis.ttl()` + `redis.set()`, overwhelming Redis bandwidth and memory.
5. **[DONE] Double Sliding-Window Rate Limiting Operations:** Every HTTP request invokes 8–10 Redis sorted-set operations. At 500 req/sec, Redis processes 5,000 commands/sec solely for throttling.
6. **Judge0 Code Execution Polling Fanout:** 10–20 polling requests per single code run. 100 students running code simultaneously generates 2,000 HTTP requests/minute against Judge0.
7. **[DONE] Spaces Proxy Server Egress & RAM Congestion:** Replaying session recordings streams high-resolution compressed segments through the Express backend rather than directly via CDN or presigned S3 URLs.
8. **Unbounded `SELECT *` on `ai_usage_logs` & `rooms`:** Loading all historical rows into Node.js memory for JavaScript aggregation causes high memory footprints and database connection saturation.
9. **College Leaderboard N+1 Query Multipliers:** 50 sequential Supabase queries + 50 sequential Redis calls per leaderboard page view.
10. **[DONE] Unchecked CP Synchronization Loop:** Sequential single-row updates during nightly CP stats sync holding database connections open for 15+ minutes.

---

## 12. Top 10 Efficiency Improvements

Ranked by **(Impact × Frequency) ÷ Ease of Implementation**:

1. **Increase Recording Flush Interval to 30–60s:**
   * *Impact:* Reduces S3 PUT requests and DB writes by 85–90%.
   * *Ease:* 1-line configuration change in `yjsHandler.ts`.
2. **[DONE] Enable Judge0 `wait=true` Synchronous Submission:**
   * *Impact:* Eliminates 10–20 polling HTTP calls per code run; eliminates Redis execution context stashing.
   * *Ease:* Update Judge0 endpoint URL parameter to `wait=true`.
3. **[DONE] Debounce Shadow Document Redis Persistence:**
   * *Impact:* Reduces Redis writes by 95% during active contribution sessions.
   * *Ease:* Add 2-second debounce wrapper around `shadowDoc.on('update')`.
4. **Batch Leaderboard Redis & DB Queries (Eliminate N+1):**
   * *Impact:* Reduces network round trips from 101 to 2 per leaderboard request.
   * *Ease:* Use `redis.pipeline()` and `users.select().in('id', userIds)`.
5. **[DONE] Fix `room_snapshots` In-Place Upsert:**
   * *Impact:* Stops PostgreSQL table bloat; saves megabytes of `BYTEA` storage per hour.
   * *Ease:* Add `UNIQUE(room_id)` constraint and `{ onConflict: 'room_id' }`.
6. **[DONE] Presigned S3 URLs for Recording Playback:**
   * *Impact:* Eliminates server CPU/RAM streaming bottlenecks; client downloads segments directly with HTTP/2 concurrency.
   * *Ease:* Generate presigned S3 GET URL in `GET /recording/segments`.
7. **[DONE] Cache Deterministic Gemini Explanations in Redis:**
   * *Impact:* Instant response time and 0 LLM token cost for duplicate explanation prompts.
   * *Ease:* Check `cache:ai:explain:{sha256}` before invoking GenAI client.
8. **[DONE] Remove `editor.getValue()` from Keystroke Handler:**
   * *Impact:* Eliminates continuous multi-megabyte string allocations and GC pauses in Monaco Editor.
   * *Ease:* Remove callback from `onDidChangeModelContent`.
9. **[DONE] Consolidate Room Metadata Lookups in Route Handlers:**
   * *Impact:* Reduces database queries per API request by 50–60%.
   * *Ease:* Refactor `verifyOwnership` and route helpers into single joined queries.
10. **[DONE] Simplify Redis Sliding-Window Rate Limiter:**
    * *Impact:* Reduces Redis commands per request from 8–10 to 1 atomic command.
    * *Ease:* Replace MULTI sorted-set logic with Lua token bucket.

---

## 13. Top 10 Bugs & Reliability Risks

1. **[DONE] Challenge WS Missing Authorization (`challengeHandler.ts`):** Any candidate or spectator can spy on or tamper with other candidates' code in real time via `?candidate={id}`.
2. **[DONE] Hardcoded Python Runner in Challenge Test Engine (`challenge.ts`):** All challenge test cases for JS, TS, C++, Java, and Go fail unconditionally because Python is hardcoded.
3. **[DONE] Clerk Webhook 200 on DB Failure (`webhooks.ts`):** Returns HTTP 200 when database insertion fails, preventing Svix retries and permanently stranding user accounts.
4. **[DONE] Recording Buffer Data Loss Race Condition (`recording.ts`):** `redis.del(bufferKey)` following `lrange` permanently discards updates written between the two commands.
5. **[DONE] SSE Stream Chunk Truncation (`AIPanel.tsx`):** `TextDecoder` without line buffering drops JSON tokens split across TCP packets, truncating AI answers.
6. **[DONE] College Discovery Feed URL Overflow (`discovery.ts`):** Passing thousands of student IDs in `.in('owner_id', userIds)` causes HTTP 414 URI Too Long.
7. **[DONE] Invalid Self-Join in Challenge Submissions (`challenge.ts`):** Line 393 contains `challenge_questions!inner(room_id)` self-join syntax error.
8. **[DONE] College Leaderboard "Previous Week" Dead Tab (`CollegeLeaderboard.tsx`):** Clicking "Previous Week" always loads current week due to missing offset parameter.
9. **[DONE] Monaco Editor `requestAnimationFrame` Loop Thrashing (`RoomPage.tsx`):** Passing an inline arrow function to `onTimeChange` restarts the timeline animation loop on every keystroke.
10. **[DONE] `SpectatorDelay` Memory Leak (`spectatorDelay.ts`):** In low-traffic rooms, the buffer is never pruned, retaining all applied updates indefinitely.

---

## 14. Before vs. After Architecture Comparisons

### 14.1 Code Execution Architecture

```text
CURRENT
User action: Clicks "Run Code"
  → POST /api/v1/execute
      → Redis rate limit (4 ops)
      → POST Judge0 /submissions?wait=false
      → Supabase room check (1 DB query)
      → Redis SETEX exec:ctx (1 Redis write)
      → Supabase user/college lookup (3 DB queries)
      → Redis zincrby college activity (2 Redis ops)
      → Returns { token }
  → Client polls GET /api/v1/execute/:token every 500ms (10–20 times)
      → Each poll: Redis rate limit (4 ops) + GET Judge0 (1 HTTP call)
  → On completion:
      → Redis GET exec:ctx + Supabase user lookup + execution_logs INSERT + Redis DEL
TOTAL: ~20 HTTP requests, ~80 Redis ops, 6 DB queries, 10–15s latency

OPTIMIZED
User action: Clicks "Run Code"
  → POST /api/v1/execute
      → Single atomic Redis rate limit check (1 Lua op)
      → POST Judge0 /submissions?wait=true (holds connection for ~1.2s)
      → Single background batch:
          → Supabase execution_logs INSERT + college activity write
      → Returns complete ExecutionResult directly
TOTAL: 1 HTTP request, 1 Redis op, 1 DB query, 1.2s latency (95% reduction)
```

---

### 14.2 Session Recording & Replay Architecture

```text
CURRENT
Recording:
  Every Keystroke → Redis LPUSH + EXPIRE (2 Redis ops/keystroke)
  Every 5 seconds → S3 PUT (.yjs.gz) + Supabase recording_segments INSERT
  (720 S3 PUTs/hr per room!)
Playback:
  User scrubs timeline
  → 50 sequential HTTP requests to /api/v1/spaces/*
  → 50 * 2 Redis rate limit checks (200 ops)
  → 50 Supabase room access queries
  → 50 S3 GetObject streams proxied through Node.js memory
TOTAL: 720 S3 PUTs/hr; 50 sequential proxied streams per scrub

OPTIMIZED
Recording:
  Every Keystroke → In-memory Node.js buffer (0 Redis ops)
  Every 30–60 seconds → Single S3 PUT (.yjs.gz) + Supabase UPSERT
  (60 S3 PUTs/hr per room — 91.6% reduction)
Playback:
  User scrubs timeline
  → 1 API call: GET /api/v1/rooms/:nanoid/recording/segments
  → Server returns segment metadata with 15-minute presigned S3/CDN URLs
  → Browser fetches segments concurrently via HTTP/2 directly from CDN/S3
TOTAL: 0 backend server proxying, 0 rate limit checks on segments, instant parallel download
```

---

### 14.3 College Leaderboard Architecture

```text
CURRENT
User opens Leaderboard:
  → GET /api/v1/colleges/:id/leaderboard
  → Redis ZREVRANGE top 50 users (1 Redis op)
  → Loop 50 times:
      → Redis HGETALL breakdown (50 sequential Redis ops)
      → Supabase SELECT user (50 sequential DB queries)
TOTAL: 51 Redis operations + 50 Supabase HTTP round trips (101 round trips!)

OPTIMIZED
User opens Leaderboard:
  → GET /api/v1/colleges/:id/leaderboard
  → Redis ZREVRANGE top 50 users
  → Redis PIPELINE 50 HGETALLs (1 network round trip)
  → Supabase SELECT * FROM users WHERE id IN (50 userIds) (1 DB query)
TOTAL: 2 Redis operations + 1 Supabase query (3 round trips — 97% reduction)
```

---

## 15. Phased Action Plan & Implementation Order

### Phase A: Critical Bug & Security Fixes (Immediate)
1. **[DONE] Fix Challenge WebSocket Authorization:** In `apps/server/src/ws/challengeHandler.ts`, verify that `role === 'owner'` whenever `candidateId` is provided.
2. **[DONE] Fix Hardcoded Python in Challenge Runner:** In `apps/server/src/services/challenge.ts` and `apps/client/src/pages/ChallengeCandidateView.tsx`, pass the active room/question language to Judge0.
3. **[DONE] Fix Clerk Webhook Retry Mechanism:** In `apps/server/src/routes/webhooks.ts`, return HTTP 500 when `upsertError` occurs.
4. **[DONE] Fix PostgREST Self-Join in Challenge Submissions:** In `apps/server/src/services/challenge.ts` line 393, change `challenge_questions!inner(room_id)` to `*`.
5. **[DONE] Fix Recording Buffer Data Loss:** In `apps/server/src/services/recording.ts`, replace `lrange` + `del` with atomic `RENAME` or an atomic Lua drain script.

### Phase B: Immediate High-Impact Cost Reductions
1. **[DONE] Increase Recording Flush Interval to 30–60s:** In `apps/server/src/ws/yjsHandler.ts`, update `flushInterval` from 5,000ms to 45,000ms.
2. **[DONE] Fix `room_snapshots` Unique Constraint:** Add migration `013_room_snapshots_unique.sql` to enforce `UNIQUE(room_id)` and update `yjsHandler.ts` upsert to target `room_id`.
3. **[DONE] Switch Judge0 to Synchronous `wait=true`:** In `apps/server/src/services/judge0.ts`, update `submitCode` to use `wait=true` and return results directly in `POST /execute`.
4. **[DONE] Debounce Shadow Document Persistence:** In `apps/server/src/services/contributions.ts`, debounce `shadowDoc.on('update')` to write to Redis at most once every 2,000ms.
5. **[DONE] Fix Accurate AI Token Estimation:** In `apps/server/src/routes/ai.ts`, calculate real tokens via `estimateTokens()` for `explain`, `fix`, and `test`.

### Phase C: High-ROI Performance & Efficiency Optimizations
1. **[DONE] Eliminate N+1 Queries in College Leaderboard:** In `apps/server/src/services/collegeCommunity.ts`, pipeline Redis `HGETALL` and batch Supabase `users.select().in()`.
2. **[DONE] Direct S3 Presigned URLs for Playback:** In `apps/server/src/services/recording.ts`, generate presigned GET URLs so the client downloads segments directly from Spaces without proxying.
3. **[DONE] Fix Client SSE Line Buffering in `AIPanel.tsx`:** Maintain an incomplete line buffer across stream reader chunks.
4. **[DONE] Fix Monaco Editor & `RoomPage` Re-render Cascade:** Remove `getValue()` from `onDidChangeModelContent` and memoize `RecordingTimeline` callbacks.
5. **[DONE] Fix Discovery Feed URL Overflow:** In `apps/server/src/services/discovery.ts`, replace the `userIds` array filter with a relational Supabase join.

### Phase D: Medium-Priority Improvements
1. **[DONE] Redis Response Caching for Gemini Explanations:** Cache `explainCode` and `generateTests` responses keyed by SHA-256 code hash for 24 hours.
2. **[DONE] Batch Nightly CP Account Synchronization:** Process CP accounts in concurrent chunks of 10 in `apps/server/src/services/cpClients.ts`.
3. **[DONE] Fix College Leaderboard "Previous Week" Tab:** Pass `-1` offset to `getWeekString` in `CollegeLeaderboard.tsx`.
4. **[DONE] Consolidate Room Verification Queries:** Refactor `verifyOwnership` to fetch room, user, and membership in a single SQL join query.
5. **[DONE] Optimize `SpectatorDelay` Buffer & Intervals:** Clean up applied updates in `SpectatorDelay` when `lastAppliedIndex > 50` and pause ticks when spectators are 0.

### Phase E: Long-Term Architectural Enhancements
1. **[DONE] Lua-Based Token Bucket Rate Limiter:** Replace multi-command sorted-set sliding window with an atomic Redis token-bucket Lua script.
2. **CDN Edge Caching for Public Recording Segments:** Place a Cloudflare / DigitalOcean CDN edge in front of public Spaces segments.
3. **Database Read Replicas & Connection Pooling:** Implement PgBouncer transaction-mode pooling for high-concurrency room sessions.

---

## 16. Verification, Telemetry & Benchmark Plan

| Test / Metric | Objective | Verification Command / Method | Expected Target |
| :--- | :--- | :--- | :--- |
| **S3 PUT Rate Benchmark** | Verify recording flush optimization | Monitor DigitalOcean Spaces metrics during 1-hour active room session | **< 80 PUT requests/hr** (down from 720) |
| **Database Snapshot Storage** | Confirm `room_snapshots` table row count stability | `SELECT COUNT(*), pg_size_pretty(pg_total_relation_size('room_snapshots')) FROM room_snapshots;` | Exactly **1 row per room** (no growth over time) |
| **Judge0 Latency & Request Count** | Verify synchronous execution | Execute code via `POST /api/v1/execute` and monitor Judge0 access logs | **1 single HTTP POST request**; 0 polling GETs |
| **Challenge Security Test** | Verify candidate isolation | Attempt WebSocket connection to `/ws/challenge/:nanoid?candidate=:otherUserId` from non-owner account | **Rejected with HTTP 4003 (Forbidden)** |
| **Multi-Language Challenge Test** | Verify non-Python execution | Submit JavaScript/C++ code to a challenge question | Successfully compiled and executed with **0 SyntaxErrors** |
| **Leaderboard Latency Benchmark** | Measure N+1 query elimination | Benchmark `GET /api/v1/colleges/:id/leaderboard` with 50 entries | Response time **< 45ms** (down from 450ms) |
| **Clerk Webhook Reliability** | Test database failure recovery | Simulate DB error during `POST /api/v1/webhooks/clerk` | Endpoint returns **HTTP 500**; Svix triggers retry |
| **AI Token Tracking Validation** | Confirm accurate token auditing | Call `/api/v1/ai/explain` with 100-line code snippet and check `ai_usage_logs` | `tokens_used` logged as **300–800 tokens** (not `1`) |
| **Client Memory Profiling** | Test Monaco typing memory stability | Chrome DevTools Memory Profiler: record heap during 5 minutes of continuous typing | **Flat memory profile** (no heap spike from `getValue()`) |
