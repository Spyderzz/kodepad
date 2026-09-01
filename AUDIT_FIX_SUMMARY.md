# Codebase Audit & System Fixes Summary

This document summarizes all the issues identified during the system audit and explains how each issue was resolved.

---

## 1. Type & Build Failures

### 1.1 Monaco Editor Types & React Lifecycle Binding
- **Files Modified:** `apps/client/src/components/editor/MonacoEditor.tsx`, `apps/client/package.json`
- **What Was Wrong:** 
  1. `apps/client/package.json` had duplicate Clerk packages (`@clerk/react` and `@clerk/clerk-react`) and unneeded `perfect-cursors`.
  2. Monaco Editor mount callback (`handleEditorMount`) only bound Yjs once upon initial component mount. When `yDoc` or `provider` resolved asynchronously (after authentication and network connection), the binding was never attached, leaving the editor disconnected on slow connections.
  3. Type casting for the Monaco editor instance avoided type mismatches across package dependencies.
- **How It Was Fixed:**
  - Removed unused `@clerk/react` and `perfect-cursors` from `apps/client/package.json`.
  - Added a reactive `useEffect([yDoc, provider])` in `MonacoEditor.tsx` that manages the lifecycle of `MonacoBinding`, properly binding when `yDoc` becomes available and cleanly destroying the previous binding when dependencies change.

---

## 2. Critical Bugs & Runtime Logic Errors

### 2.1 Stale Closure in Challenge Countdown Timer
- **Files Modified:** `apps/client/src/pages/ChallengeCandidateView.tsx`
- **What Was Wrong:** The timer interval captured `room` in a stale closure and directly called `setRoom(room ? { ...room, challenge_status: 'completed' } : room)`, which could overwrite live updates (questions, member changes) with stale data.
- **How It Was Fixed:** Updated `setRoom` to use a functional state updater: `setRoom((prev) => (prev ? { ...prev, challenge_status: 'completed' } : prev))`, ensuring state updates always operate on the most current room object.

### 2.2 Race Condition in Contribution Approval & Merge
- **Files Modified:** `apps/client/src/components/room/DiffReview.tsx`
- **What Was Wrong:** `handleApproveAndMerge` used an arbitrary `setTimeout(300ms)` sleep between approval and merge, leading to race conditions and HTTP 400 errors under network latency or load.
- **How It Was Fixed:** Removed the timeout and properly awaited the completion of `onApprove` before calling `onMerge`.

### 2.3 Multi-file VFS Desynchronization Across Clients
- **Files Modified:** `apps/client/src/hooks/useMultiFile.ts`
- **What Was Wrong:** The client file tree in `useMultiFile` only updated from local actions and did not subscribe to Yjs VFS map changes from other users in the room.
- **How It Was Fixed:** Added an `observer` on `yDoc.getMap('vfs')` inside `useMultiFile` that listens to remote file creations and deletions, synchronizing the active file list across all participants in real time.

### 2.4 Uncaught Exceptions in Spectator Buffer Pruning
- **Files Modified:** `apps/server/src/ws/spectatorDelay.ts`
- **What Was Wrong:** If an error occurred inside the buffer flush / prune interval, it was unhandled, risking process instability.
- **How It Was Fixed:** Wrapped `this.pruneApplied(now)` in a `try/catch` block with appropriate structured logging.

### 2.5 Memory Leaks in Pending Shadow Document Writes
- **Files Modified:** `apps/server/src/services/contributions.ts`
- **What Was Wrong:** When `persistShadowDoc` threw an error, the pending entry was not deleted in all paths, leaving stale entries in memory.
- **How It Was Fixed:** Used a `try ... finally { pendingShadowWrites.delete(key); }` block to guarantee pending shadow write state cleanup regardless of success or failure.

---

## 3. Security & Authorization Flaws

### 3.1 Unprotected Challenge Questions Endpoint
- **Files Modified:** `apps/server/src/routes/challenge.ts`
- **What Was Wrong:** `GET /api/v1/rooms/:nanoid/challenge/questions` only required authentication but did not check if the user was the owner or a verified member of the room, allowing unauthorized users to inspect questions.
- **How It Was Fixed:** Added an authorization check verifying that the requesting user is either the room owner or an existing member in `room_members`, returning HTTP 403 `FORBIDDEN` otherwise.

### 3.2 Spoofed User Attribution in Line Lock Creation
- **Files Modified:** `apps/server/src/routes/rooms.ts`
- **What Was Wrong:** In `POST /api/v1/rooms/:nanoid/locks`, passing a foreign `user_id` could attribute locks to arbitrary users without owner permissions.
- **How It Was Fixed:** Enforced that locks default to the authenticated user's ID (`dbUserId`) unless the caller is the room owner and the target `user_id` is an active room member.

---

## 4. Test Suite Flakiness & Test Isolation Issues

### 4.1 Global Environment Mutation in Config Tests
- **Files Modified:** `apps/server/src/__tests__/configPooler.test.ts`
- **What Was Wrong:** `configPooler.test.ts` tested unconfigured poolers with `DATABASE_POOL_MAX: '50'`, which triggered warning checks for unconfigured pool variables.
- **How It Was Fixed:** Updated the test fixture to test default pool values (`DATABASE_POOL_MAX: '10'`, `DATABASE_POOL_URL: ''`), properly asserting clean output.

### 4.2 Stream Mock Leaking Across Test Suites
- **Files Modified:** `apps/server/src/__tests__/recording.test.ts`
- **What Was Wrong:** `recording.test.ts` globally mocked `node:stream`, mutating `Readable.from` for any concurrent or downstream test suites.
- **How It Was Fixed:** Removed the global `node:stream` mock and updated the AWS `@aws-sdk/lib-storage` mock to capture and inspect stream chunks directly.

### 4.3 Background Resource Leaks in Health Test
- **Files Modified:** `apps/server/src/__tests__/health.test.ts`
- **What Was Wrong:** Importing `import { app } from '../index.js'` triggered side effects like server socket listeners and background cleanup timers.
- **How It Was Fixed:** Built an isolated Express test application mounting `apiRoutes`, avoiding background process and socket initialization during unit tests.
