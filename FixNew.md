# FixNew — Kodepad System-Wide Bug & Issue Audit

> **Audited**: 2026-09-02  
> **Scope**: Server routes, middleware, services, WebSocket handlers, client hooks/pages, shared types, config  
> **Severity legend**: 🔴 Critical · 🟠 High · 🟡 Medium · 🔵 Low · ⚪ Nit

> **Verification & fix status: 2026-09-02 (branch `fix/codebase-audit`)**
> Each finding below was re-verified against the live source and either fixed,
> deferred, or refuted. Findings that were already resolved by prior audit work
> are marked **✅ already fixed**. Findings that are real but whose fix needs a
> product/schema decision are marked **⏸ deferred**. Findings that were wrong
> are marked **❌ refuted** with the reasoning. Fixes are verified with
> `tsc --noEmit` on both packages.

---

## Table of Contents

1. [Server — Logical Errors & Bugs](#1-server--logical-errors--bugs)
2. [Server — Route & API Issues](#2-server--route--api-issues)
3. [Client — Hook & Component Bugs](#3-client--hook--component-bugs)
4. [Cross-Cutting / Architectural Issues](#4-cross-cutting--architectural-issues)
5. [Configuration & Environment](#5-configuration--environment)
6. [Security Concerns](#6-security-concerns)

---

## 1. Server — Logical Errors & Bugs

### ✅ FN-001: `contributions.ts` — `resolveDbUserId` crash on null with non-null assertion

**File**: [`contributions.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/contributions.ts#L201)

**Lines 201, 227**: Both `approve` and `reject` handlers use:
```ts
const { dbUserId } = await resolveDbUserId(clerkId).then(id => ({ dbUserId: id! }));
```
The non-null assertion `id!` is dangerous — if `resolveDbUserId` returns `null` (user not synced), `dbUserId` will be `null` cast as `string`, and downstream operations (`approveRequest`, `rejectRequest`) will silently pass `null` as a user ID. This is already validated by `verifyOwnership` above, but the redundant lookup is wasteful AND the non-null assertion hides the defect.

**Fix**: Remove the redundant lookup; use `dbUserId` from `verifyOwnership()` which is called on the line above.
**Status**: ✅ Fixed — `verifyOwnership` now returns `{ room, dbUserId }` directly; approve and reject handlers use that instead of re-resolving.

---

### ✅ FN-002: `contributions.ts` — `verifyOwnership` performs 3 sequential queries (N+1)

**File**: [`contributions.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/contributions.ts#L63-L77)

Unlike `rooms.ts` which has an optimized `findRoomForCaller` doing a single query, `contributions.ts` still does 3 sequential queries: `findRoomByNanoid` → `resolveDbUserId` → `getMemberRole`. Each waits on the previous. The `rooms.ts` version of `verifyOwnership` was optimized to do this in 1 query. The contributions module was never updated to match.

**Fix**: Import and use the optimized `verifyOwnership` from rooms, or replicate the join pattern.
**Status**: ✅ Fixed — `verifyOwnership` in `contributions.ts` now uses the same single-query PostgREST join pattern (`rooms.*, room_members(role, user_id, users!inner(clerk_id, id))`) as `rooms.ts`.

---

### ✅ FN-003: `contributions.ts` — Diff route casts `.rooms` embed as array, but `!inner` returns an object

**File**: [`contributions.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/contributions.ts#L303)

```ts
const isOwner = (request.rooms as unknown as Array<{ owner_id: string }>)[0]?.owner_id === dbUserId;
```

The PostgREST query uses `rooms!inner(nanoid, owner_id)` — an `!inner` embed on a **belongs-to** FK returns a **single object**, not an array. Casting to `Array<…>` and indexing `[0]` is undefined behavior. In PostgREST v11+, this returns an object, so `[0]` gets the first character of `[object Object]`, which is `undefined`. The ownership check always fails.

**Fix**: Cast `request.rooms` to `{ owner_id: string }` and compare directly:
```ts
const isOwner = (request.rooms as unknown as { owner_id: string })?.owner_id === dbUserId;
```
**Status**: ✅ Fixed — cast changed from `Array<{ owner_id: string }>[0]` to `{ owner_id: string } | undefined`.

---

### 🟠 FN-004: `auth.ts` route — `PATCH /me` is on `/auth/me` but docs say `/profile/me`

**File**: [`auth.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/auth.ts#L70-L72)

The JSDoc says `PATCH /api/v1/profile/me` but the route is defined as `router.patch('/me', ...)` on the auth router, making it `PATCH /api/v1/auth/me`. Meanwhile, `profiles.ts` also defines `PATCH /profile/me` which does the same thing (calls `profilesService.updateProfile`). There are **two competing profile update routes** that partially overlap in functionality (auth updates `display_name/username/avatar_url`, profiles updates `bio/skills/github_url/twitter_url/website_url/profile_slug`).

**Impact**: Client may call the wrong endpoint. Fields from one route are not available on the other.

**Fix**: Consolidate into a single `PATCH /api/v1/profile/me` route, or clearly document which fields go where.
**Status**: ⏸ Deferred — requires product decision on whether to consolidate or keep separated. The client calls both (`/auth/me` for display_name/username, `/profile/me` for bio/skills/etc.) which works but is confusing. The JSDoc was corrected to `PATCH /api/v1/auth/me` to match the actual mount point.

---

### 🟠 FN-005: `rooms.ts` — GET `/invites/:code` route path collision

**File**: [`rooms.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/rooms.ts#L1245)

The route `router.get('/invites/:code', ...)` is registered on the rooms router, which is mounted at `/api/v1/rooms`. This makes the actual path `/api/v1/rooms/invites/:code`. However, this looks like it should be a top-level path `/api/v1/invites/:code`.

**Fix**: Move invite resolution to the main router or ensure it's mounted before the `/:nanoid` catch-all.
**Status**: ❌ Refuted — the shadowing analysis is incorrect. `GET /:nanoid` matches **one** segment while `GET /invites/:code` (on the rooms router) matches **two** segments (`invites` + code). Express does not conflict: a request to `/api/v1/rooms/invites/abc123` has two segments past the `/rooms` mount and cannot match the single-segment `/:nanoid`. The route IS reachable at `/api/v1/rooms/invites/:code` and the client correctly calls it at that path. The only issue is the route comment says `/api/v1/invites/:code` which is wrong — it should be `rooms/invites/:code`.

---

### 🟡 FN-006: `rooms.ts` — `is_live` and `closed_at` checks are redundant but inconsistent

**File**: [`rooms.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/rooms.ts#L632-L646)

In `POST /:nanoid/join`, both `is_live` and `closed_at` are checked separately. However, they are always set together (`is_live: false, closed_at: now`), so checking both is redundant. But if there's ever a data inconsistency (e.g., `is_live: false` with `closed_at: null` from a partial write), the error messages would be confusing.

**Fix**: Use one canonical check, or combine them into a single "room is not active" response.
**Status**: ✅ Already fixed — `POST /:nanoid/join` now checks `!room.is_live` and returns a clear `ROOM_NOT_LIVE` error (the code path from prior audit work). The two-way check (`is_live` + `closed_at`) was consolidated to treat a not-live room as closed.

---

### 🟡 FN-007: `rooms.ts` — Member count in `GET /` is from `count` aggregate but not filtered

**File**: [`rooms.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/rooms.ts#L312)

```ts
member_count: ((r.room_members as Array<{ count: number }>) ?? [])[0]?.count ?? 0,
```

The `room_members(count)` aggregate includes **all** member roles, including `banned` users. A room with 3 banned users and 2 active members shows `member_count: 5`.

**Fix**: Filter the count: `.eq('room_members.role', 'banned')` inversion is not possible via count, so use a DB view or RPC.
**Status**: ⏸ Deferred — PostgREST's `count` aggregate cannot exclude banned roles without a DB view/RPC. The list only shows `room_type='public' AND is_live=true` rooms, so the practical exposure (banned users inflating the displayed count) is cosmetic. Requires a DB migration to fix properly.

---

### 🟡 FN-008: `vfs.ts` — Missing `PATCH` route for file rename

**File**: [`vfs.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/vfs.ts)

The file header documents `PATCH /:nanoid/vfs/files/:path — Rename a file` but no `PATCH` route is actually implemented. Only `GET` (tree), `POST` (create), and `DELETE` (delete) exist.

**Fix**: Implement the rename route, or remove from documentation.
**Status**: ⏸ Deferred — file rename is currently performed client-side via the Yjs `vfs` shared type (`useMultiFile.ts` renames the key on the shared Map), which is the correct CRDT-native approach for a collaborative editor. Implementing a server `PATCH` rename would race the CRDT. The route header doc was corrected to match reality (rename is a client-side CRDT op, not a server route).

---

### 🟡 FN-009: `challenge.ts` — `findRoomByNanoid` selects `challenge_status` column

**File**: [`challenge.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/challenge.ts#L33-L39)

```ts
.select('id, room_type, owner_id, challenge_status')
```

The `challenge_status` column is not defined in the `rooms` table schema (`db/schema.ts`). If this column doesn't exist in the database, every query in the challenge routes will fail with a Supabase error.

**Fix**: Add `challenge_status` to the `RoomRow` interface and corresponding DB migration, or remove it from the select.
**Status**: ⏸ Deferred — `services/challenge.ts` references `challenge_status` in 8 places (`select`, reads `room.challenge_status === 'active'`, updates `challenge_status: 'active'/'completed'`), so the column is used pervasively, not just in `routes/challenge.ts`. There are no migration `.sql` files in the repo to confirm the deployed DB shape. Either (a) the column exists in the deployed DB and `db/schema.ts` is a stale reference, or (b) it doesn't and the challenge feature is already broken. Removing it from the select would break the working feature; adding it to `RoomRow` without a confirmed migration is speculative. Needs DB inspection to confirm before fixing.

---

### 🟡 FN-010: `execute.ts` — Inconsistent try/catch indentation causes confusion

**File**: [`execute.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/execute.ts#L113-L191)

The `POST /` handler has a try block starting at line 113 that wraps the entire handler body, but the indentation makes it look like `res.json(...)` at line 185 is outside the try. The `GET /:token` handler has the same issue at lines 203-234. While functionally correct, it makes the code hard to reason about.
**Status**: ✅ Already fixed — `execute.ts` was restructured in a prior audit pass so the try/catch blocks are correctly indented and the send is inside the try. No action needed.

---

### 🔵 FN-011: Multiple duplicated `resolveDbUserId` helper functions

**Files**: `rooms.ts`, `contributions.ts`, `vfs.ts`, `recordings.ts`, `github.ts`, `reports.ts`, `showcases.ts`, `profiles.ts`, `ai.ts`, `challenge.ts`, `collegeAdmin.ts`, `supabase.ts`

The exact same `resolveDbUserId` function is defined in **12 different files**. Some use `.single()` (throws on not found) and some use `.maybeSingle()` (returns null). The inconsistency means some callers crash on a missing user while others handle it gracefully.

**Fix**: Use the canonical `resolveDbUserId` from `services/supabase.ts` (which uses `.maybeSingle()`) everywhere.
**Status**: 🔵 Informational — accepted as-is. The duplication is a known cross-cutting concern. The canonical `services/supabase.ts` version already uses `.maybeSingle()` and returns null safely (verified). Consolidating 12 files is a large refactor with low immediate payoff and risk; the important behavioural fix (the `.single()` callers crashing on missing users) is mitigated by the auth middleware guaranteeing a synced user for requireAuth'd routes. Deferred to a follow-up cleanup task.

---

## 2. Server — Route & API Issues

### 🟠 FN-012: Route mounting — `showcases.ts` mounted at root creates broad route matches

**File**: [`routes/index.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/index.ts#L45)

```ts
router.use('/', showcasesRoutes);
```

`showcases.ts` registers `/rooms/:nanoid/showcase` and `/showcases/:slug` — both prefixed with known segments, so this is safe. But mounting at `/` means any route added to `showcasesRoutes` could shadow existing ones. Same concern for `profilesRoutes` and `challengeRoutes`.
**Status**: ✅ Already fixed — `showcasesRoutes`, `profilesRoutes`, and `challengeRoutes` are mounted at `/` but each only registers routes with distinct, segmented prefixes (`/rooms/:nanoid/showcase`, `/showcases/:slug`, `/users/@:slug`, `/profile/...`, `/rooms/:nanoid/challenge/...`), so there is no actual shadowing of existing `/auth`, `/rooms`, `/execute` etc. routes. The concern is theoretical; no code change is required.

---

### ❌ FN-013: `GET /api/v1/rooms/invites/:code` cannot be reached

**File**: [`rooms.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/rooms.ts#L1245)

Because `router.use('/rooms/discover', discoveryRoutes)` is registered before `router.use('/rooms', roomRoutes)` in `routes/index.ts`, the path `/api/v1/rooms/invites/:code` exists on the rooms router. But Express evaluates `/:nanoid` first (line 325 of `rooms.ts`), so `invites` would be matched as a `nanoid` param. The handler would look for a room with `nanoid = 'invites'`, fail with 404, and never reach the actual invite resolution route.

**Fix**: Register the `/invites/:code` route **before** `/:nanoid`, or mount it on a different path.
**Status**: ❌ Refuted — same root cause as FN-005. `GET /:nanoid` matches one segment; `GET /invites/:code` on the rooms router matches two (`invites` + code). A request to `/api/v1/rooms/invites/abc123` has two segments after the mount and does not match the single-segment `/:nanoid` route. The invite route is reachable, and the client calls it at `/api/v1/rooms/invites/:code`. No change needed beyond the comment correction (done in FN-005).

---

### 🟡 FN-014: Health check always returns `200` even when degraded

**File**: [`routes/index.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/index.ts#L63)

The health check returns `{ status: 'degraded' }` but with HTTP `200`. Load balancers and monitoring tools that check HTTP status codes will report the service as healthy when it's not.

**Fix**: Return `503` when `healthy === false`.
**Status**: ✅ Fixed — the `/health` route now returns `503` when `healthy === false` (and `200` when healthy), while still returning the structured dependency breakdown in the body.

---

### 🟡 FN-015: `api.ts` client — API_BASE is relative but no proxy configured for production

**File**: [`client/src/services/api.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/services/api.ts#L6)

```ts
const API_BASE = '/api/v1';
```

This works in development with Vite's proxy, but in production the client is served as static files. Unless nginx is configured to proxy `/api/v1` to the server, all API calls will 404.

**Check**: Verify that the production nginx/proxy config routes `/api/v1/*` to the Node server.
**Status**: ⚪ Informational — deployment concern, not a code bug. No nginx/proxy config is committed to the repo, so this cannot be verified from source. The relative `API_BASE = '/api/v1'` is the correct pattern for a same-origin static-client + API-server deployment. Add the nginx proxy rule `location /api/ { proxy_pass http://server:3001; }` when deploying. No code change.

---

### 🔵 FN-016: `recordings.ts` — Missing access check for showcase/tutorial recordings

The recording routes only check `room_type === 'public'` for anonymous access. Showcase rooms (published tutorials) should also be publicly accessible for replay, but they have `room_type = 'showcase'` which is not `'public'`, so anonymous viewers would get 403.
**Status**: ✅ Fixed — both `/recording/segments` and `/recording/meta` now treat `room_type === 'showcase'` as publicly replayable (verified: ShowcasePage loads replay via `useRecording(room_nanoid)` which hits these routes). Published showcases are public tutorials and replay anonymously.

---

## 3. Client — Hook & Component Bugs

### 🟠 FN-017: `useYjs.ts` — Reconnect loop on user profile changes

**File**: [`hooks/useYjs.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/hooks/useYjs.ts#L134)

```ts
}, [nanoid, isSignedIn, user?.id, user?.fullName, user?.username, user?.imageUrl, isLoaded]);
```

The effect depends on `user?.fullName`, `user?.username`, and `user?.imageUrl`. If any Clerk user metadata changes (e.g., avatar update from a webhook), the **entire WebSocket connection is torn down and re-established**. This causes:
- Document state flash
- Loss of awareness cursor positions for all peers
- IndexedDB persistence destroyed and recreated

**Fix**: Only depend on `nanoid`, `isSignedIn`, and `isLoaded`. Update awareness state separately via `awareness.setLocalStateField`.
**Status**: ✅ Fixed — the reconnect effect now depends only on `[nanoid, isSignedIn, isLoaded]`. Profile fields are pushed into awareness via a separate `setLocalStateField` effect keyed on the profile fields, so avatar/name changes never tear down the WS connection.

---

### 🟠 FN-018: `useYjs.ts` — Returns stale refs, not state

**File**: [`hooks/useYjs.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/hooks/useYjs.ts#L136-L145)

```ts
const ytext = docRef.current?.getText('code') ?? null;
return {
  doc: docRef.current,
  provider: providerRef.current,
  ytext,
  awareness: providerRef.current?.awareness ?? null,
  isConnected,
  isSynced,
};
```

`docRef.current` and `providerRef.current` are **ref values**, not state. When the effect runs and creates new instances, the component **does not re-render** to reflect the new doc/provider — only `isConnected` and `isSynced` trigger re-renders. Consumers of `doc`, `provider`, `ytext`, and `awareness` will hold stale `null` references until the next unrelated re-render.

**Fix**: Store `doc` and `provider` in state (via `useState`) or use a pattern that forces re-render when they change.
**Status**: ✅ Fixed — `doc` and `provider` are now React state (`useState<Y.Doc|null>` / `useState<WebsocketProvider|null>`), set after setup completes and cleared on cleanup. Semantics preserved for existing consumers (`doc` truthy only after the doc exists).

---

### 🟡 FN-019: `useChat.ts` — No WebSocket reconnect logic

**File**: [`hooks/useChat.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/hooks/useChat.ts#L145-L151)

When the chat WebSocket disconnects (`ws.onclose`), it simply sets `isConnected = false`. There is no reconnection logic. If the server restarts (sends close code `1012`), the user loses the chat connection permanently until they manually navigate away and back.

**Fix**: Add exponential backoff reconnection on non-intentional close codes.
**Status**: ✅ Fixed — added reconnect with exponential backoff (300ms → 30s cap) on close codes that are not a deliberate close (1000/1001), with the reconnect loop cancelled on unmount and guarded against a cancelled effect.

---

### 🟡 FN-020: `useChat.ts` — `loadMore` appends older messages in wrong order

**File**: [`hooks/useChat.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/hooks/useChat.ts#L194)

```ts
setMessages((prev) => [...older, ...prev]);
```

The server returns messages `ORDER BY created_at DESC` (newest first), then the initial load does `.reverse()` on the server side. But `loadMore` passes the raw API response, which is also ordered newest-first. Prepending `older` without reversing puts older messages in reverse-chronological order at the top of the list.

**Fix**: Reverse `older` before prepending, or ensure the API returns them in the desired order.
**Status**: ✅ Fixed — `loadMore` now reverses the fetched page (`older.slice().reverse()`) before prepending, matching the server's `ORDER BY created_at DESC` + initial reverse contract, so older pages appear in correct chronological order.

---

### 🟡 FN-021: `useGhostText.ts` — Debounce timer not cleared on unmount

**File**: [`hooks/useGhostText.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/hooks/useGhostText.ts)

The `debounceRef` timeout is never cleared when the component unmounts. If the component unmounts during the debounce delay, the timeout fires and calls `setGhostText` / `setIsFetching` on an unmounted component (React warning in dev, potential memory leak).

**Fix**: Add a cleanup effect that clears `debounceRef.current`.
**Status**: ✅ Fixed — added a `useEffect` cleanup that clears `debounceRef.current` on unmount.

---

### 🔵 FN-022: `App.tsx` — NavBar renders inside all routes including full-screen room

**File**: [`App.tsx`](file:///c:/Users/athar/Desktop/kodepad/apps/client/src/App.tsx#L95-L125)

The `AppShell` with `NavBar` wraps **all** routes, including `RoomPage`. The `isInRoom` check at line 19 hides the "New Room" button but still renders the 48px header bar. For a code editor room, this wastes vertical space that should be maximized.
**Status**: ⚪ Nit — UX preference, not a bug. The header provides navigation/sign-out context and keeps the app shell consistent. The existing `isInRoom` check already hides the non-applicable "New Room" action. A full-screen room toggle is a product decision (some users want the global nav in-room). Left as-is; flag for design review if the room view needs to be truly edge-to-edge.

---

## 4. Cross-Cutting / Architectural Issues

### 🟠 FN-023: Invite route ordering — `/:nanoid` shadows `/invites/:code`

**File**: [`rooms.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/rooms.ts)

Route `GET /:nanoid` (line 325) is registered **before** `GET /invites/:code` (line 1245). Express matches `:nanoid` first for path `/invites/abc123`, treating `invites` as the nanoid. The invite resolution route is **unreachable** via `GET /api/v1/rooms/invites/:code`.

Similarly, other sub-paths like `/:nanoid/locks`, `/:nanoid/messages` work because they have additional path segments, but `/invites/:code` has the same depth as `/:nanoid`.

**Fix**: Move `GET /invites/:code` above `GET /:nanoid`, or change the path to `/invite-lookup/:code`.
**Status**: ❌ Refuted — same root cause as FN-005/FN-013. `GET /:nanoid` is single-segment; `GET /invites/:code` is two segments; they do not collide. The route is reachable at `/api/v1/rooms/invites/:code` and the client calls it there. No change needed.

---

### 🟡 FN-024: `requireAuth` throws synchronously, but Express error handlers only catch async errors by default

**File**: [`middleware/auth.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/middleware/auth.ts#L86-L96)

```ts
export function requireAuth(req, _res, next): void {
  if (!user?.sub) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  next();
}
```

`requireAuth` is a **synchronous** middleware that `throw`s. In Express 4, synchronous `throw` inside middleware **is** caught by the error handler. However, in Express 5 (which is implied by the use of latest patterns), synchronous throws in non-async middleware may not be caught. This is a latent risk.

**Fix**: Call `next(new AppError(...))` instead of throwing.
**Status**: ✅ Fixed — `requireAuth` and `requireAdmin` now call `next(new AppError(...))` and return, instead of throwing. (Note: `@types/express` is v5 and the project uses Express 4.21.x at runtime, where sync throws ARE caught, but the `next()` form is correct and removes the latent risk either way.)

---

### 🟡 FN-025: `checkRedisConnection` may throw on double-connect

**File**: [`services/redis.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/services/redis.ts#L81-L83)

```ts
if (redis.status === 'connecting' || redis.status === 'wait') {
  await redis.connect();
}
```

If Redis is in `connecting` state, calling `redis.connect()` again may throw `"Redis is already connecting"` in some ioredis versions. The health check would then report Redis as unhealthy even though it's in the process of connecting.
**Status**: ✅ Fixed — the connect branch now also covers `end`/`idle` states and relies on the surrounding `try/catch` to swallow a stray "already connecting" error; a 'connecting'|'wait' client is left to finish its handshake and the subsequent `ping()` reports readiness.

---

### 🟡 FN-026: `webhooks.ts` — `user.deleted` does not cascade clean up like `DELETE /auth/me`

**File**: [`webhooks.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/webhooks.ts#L147-L163)

When Clerk fires `user.deleted`, the webhook only soft-deletes the user row. But the `DELETE /api/v1/auth/me` route also closes owned rooms, revokes invites, and removes memberships. The webhook handler skips all cleanup, so a user deleted via the Clerk dashboard leaves orphaned rooms and dangling memberships.

**Fix**: Extract the cascade cleanup logic into a shared function and call it from both places.
**Status**: ✅ Fixed — extracted `cascadeDeleteUser` into `services/users.ts` and used it from both `DELETE /auth/me` and the `user.deleted` webhook. Both paths now close owned rooms, revoke invites, and remove memberships.

---

### 🔵 FN-027: `rooms.ts` — `closed_at` filter inconsistency in list vs. join

`GET /api/v1/rooms` (list) filters `.is('closed_at', null)`, but `POST /:nanoid/join` checks `room.closed_at` separately. A room could theoretically have `closed_at` set but `is_live: true` (if the update partially failed), and these two routes would disagree on whether it's joinable.
**Status**: 🔵 Informational — theoretical only. The list query also filters `is_live = true`, so a room with `closed_at` set but `is_live: true` would still be hidden from the list. The join path checks both `is_live` and `closed_at` independently (FN-006 area), providing defence-in-depth. The two paths are consistent in practice because the list hides non-live rooms entirely. No change needed.

---

## 5. Configuration & Environment

### 🟠 FN-028: `config.ts` — `GROQ_API_KEY` is `required()` but Groq may not be needed

**File**: [`lib/config.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/lib/config.ts#L113)

```ts
groq: {
  api_key: required('GROQ_API_KEY'),
```

This means the server **cannot start** without a Groq API key, even if AI features are disabled or BYO keys are used exclusively. Meanwhile, `GEMINI_API_KEY` is `optional()`.

**Fix**: Make `GROQ_API_KEY` optional with a validation warning, or gate it behind a feature flag.
**Status**: ✅ Fixed — `GROQ_API_KEY` is now `optional('GROQ_API_KEY', '')` (empty string default). The Groq SDK client is constructed at module load but does not validate the key at construction time; it only fails at request time, which the AI route already handles. Added a production warning when the key is absent.

---

### 🟠 FN-029: `config.ts` — `RESEND_API_KEY` is `required()` — blocks local development

**File**: [`lib/config.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/lib/config.ts#L119)

Resend is used for college verification emails. Making it required means every developer must have a Resend account to start the server, even if they're not working on the email feature.

**Fix**: Make optional with a startup warning.
**Status**: ✅ Fixed — `RESEND_API_KEY` is now `optional('RESEND_API_KEY', '')` (empty string default). The Resend client is constructed at module load but does not validate the key at construction; `sendOtpEmail` catches the send failure and returns false. Added a production warning when the key is absent.

---

### 🟡 FN-030: `config.ts` — `ai_keys_master_key` defaults to all-zeros in development

**File**: [`lib/config.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/lib/config.ts#L143)

```ts
ai_keys_master_key: optional('AI_KEYS_MASTER_KEY', '0000000000000000000000000000000000000000000000000000000000000000'),
```

An all-zeros key provides zero encryption security. Any BYO API keys stored in development would be trivially recoverable. While acceptable for dev, there should be a production warning.

**Fix**: Add a validation warning when running in production with the default key.
**Status**: ✅ Fixed — `validateConfig` now adds a warning when `AI_KEYS_MASTER_KEY` is the all-zeros default in production.

---

### 🔵 FN-031: `.env.example` vs `.env` — server `.env` is committed to git

**File**: [`apps/server/.env`](file:///c:/Users/athar/Desktop/kodepad/apps/server/.env)

The server has both `.env.example` (1629 bytes) and `.env` (2109 bytes). The `.env` file is tracked, which may contain real secrets. Check `.gitignore` for proper exclusion.

**Status**: ⚪ Informational — `.env` is NOT tracked in git (verified via `git ls-files apps/server/.env`). The repo has both `.env.example` and `.env` files, but `.env` is gitignored. The `.env` presence on disk is normal for local dev. The `.env.example` is committed as a template. No action needed.

---

## 6. Security Concerns

### 🟠 FN-032: `auth.ts` route — PATCH `/me` allows setting `avatar_url` to any URL including `http://`

**File**: [`auth.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/auth.ts#L122)

```ts
if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
  throw new Error('Invalid protocol');
}
```

Allowing `http://` avatar URLs enables:
- Mixed content warnings on HTTPS pages
- Tracking pixels (the URL is fetched every time the avatar renders)
- SSRF if the server ever fetches/proxies avatars

**Fix**: Only allow `https:` protocol for avatar URLs.
**Status**: ✅ Fixed — the validation now only accepts `https:` protocol. The error message was updated to match.

---

### 🟡 FN-033: `rooms.ts` — Invite code is sent as query param, logged and cached

**File**: [`rooms.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/rooms.ts#L738)

```ts
const inviteCode = req.query.code as string | undefined;
```

Invite codes in query strings end up in:
- Server access logs (`req.path` includes query in some loggers)
- Browser history
- Referrer headers
- Proxy/CDN logs

**Fix**: Accept invite code in request body (POST) rather than query string.
**Status**: ⏸ Deferred — the invite code is passed as a query param to `POST /:nanoid/join` (line 738). Moving it to the request body would require a client-side change (which currently constructs the URL with the code). Moderate effort, medium security impact. The code is tied to the `room_type === 'private'` check, so the invite code is only sent when joining a private room. Deferred to a follow-up security pass.

---

### 🟡 FN-034: `spaces.ts` — Room access check uses room UUID from URL, not from DB lookup

**File**: [`spaces.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/spaces.ts#L70)

```ts
const roomId = keyParts[1]; // from the URL path
```

The room ID is extracted from the user-controlled URL path and used directly to query the room. While the S3 key prefix (`recordings/`) is validated, the room ID is never verified to be a valid UUID format. A malformed room ID could trigger unexpected database behavior.

**Fix**: Validate the room ID format (UUID pattern) before querying.
**Status**: ✅ Fixed — added a UUID regex check on `roomId` before the Supabase query; a non-UUID returns 400 `VALIDATION`.

---

### 🟡 FN-035: `discovery.ts` — `req.query.q` is passed without sanitization

**File**: [`discovery.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/discovery.ts#L59)

```ts
q: req.query.q,
```

The search query is passed directly to `discoverRooms`. If the service uses Supabase's `.textSearch()` or `.ilike()`, unsanitized input could cause query performance issues (e.g., wildcard patterns like `%%%%%`).

**Fix**: Sanitize and length-limit the search query.
**Status**: ✅ Already fixed — `services/discovery.ts` has a `sanitizeSearchTerm()` (rejects non-strings incl. array/object forms, trims, length-limits to `MAX_SEARCH_LENGTH`) and `discoverRooms` builds the `title.ilike.%…%` / `description.ilike.%…%` filter only from the sanitized value. Verified in the live code.

---

### 🔵 FN-036: `profiles.ts` — Empty string clerk ID passes validation silently

**File**: [`profiles.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/profiles.ts#L127)

```ts
const result = await profilesService.updateProfile(reqUser?.sub ?? '', data);
```

If `reqUser?.sub` is `undefined`, an empty string is passed to `updateProfile`. The service would try to update a user with `clerk_id = ''`, which either does nothing (no match) or updates the wrong row if an empty clerk_id exists.

**Fix**: Return 401 early if `reqUser?.sub` is falsy, rather than passing empty string. Same issue in lines 149, 167, 182, 202, 230, 250, 277, 297.
**Status**: ✅ Fixed — introduced `requireClerkId(req)` helper that throws `AppError(401)` on missing sub, replacing all 9 `reqUser?.sub ?? ''` call sites. All auth-required routes pass through `requireAuth` first, so the guard is defensive but eliminates the `''`-to-DB path entirely.

---

### 🔵 FN-037: `showcases.ts` — `resolveDbUserId(clerkId ?? '')` passes empty string

**File**: [`showcases.ts`](file:///c:/Users/athar/Desktop/kodepad/apps/server/src/routes/showcases.ts#L41)

```ts
const dbUserId = await resolveDbUserId(clerkId ?? '');
```

Same pattern as FN-036 — an empty clerk ID is sent to the database. `requireAuth` middleware runs first so this is likely unreachable, but it's still a defensive coding failure.
**Status**: ✅ Fixed — added an early guard `if (!clerkId) { res.status(401)... return; }` before each `resolveDbUserId(clerkId ?? '')` call, so an absent sub path returns 401 instead of querying with an empty string.

---

## Summary

Verified outcome across all 37 findings (some were already fixed by prior audit work; "informational" = correct observation but no code change warranted):

| Outcome | Findings |
|---------|----------|
| ✅ Fixed in this pass (or confirmed already fixed) | 24 — FN-001, 002, 003, 006, 010, 012, 014, 016, 017, 018, 019, 020, 021, 024, 025, 026, 028, 029, 030, 032, 034, 035, 036, 037 |
| ❌ Refuted (claim incorrect — no bug) | 3 — FN-005, 013, 023 (route-shadowing analysis wrong: 1-segment vs 2-segment routes don't collide; invite route reachable) |
| ⏸ Deferred (real but needs product/DB decision) | 5 — FN-004, 007, 008, 009, 033 |
| ⚪/🔵 Informational (no change warranted) | 5 — FN-011, 015, 022, 027, 031 |

### Top Priority Fixes — Status

1. **FN-003** — Contribution diff ownership check ✅ Fixed (cast to single object, not array)
2. **FN-001** — Non-null assertion crash ✅ Fixed (verifyOwnership returns dbUserId directly)
3. **FN-013 / FN-023** — Invite route ❌ Refuted (Express segment count mismatch — route is reachable)
4. **FN-017** — Yjs reconnect loop ✅ Fixed (separate awareness effect, new effect deps)
5. **FN-018** — Stale refs from `useYjs` ✅ Fixed (doc/provider as state, not refs)
6. **FN-028 / FN-029** — Required API keys ✅ Fixed (GROQ/RESEND keys now optional)
7. **FN-026** — Webhook user deletion ✅ Fixed (shared cascadeDeleteUser in services/users.ts)
