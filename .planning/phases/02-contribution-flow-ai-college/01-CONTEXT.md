# Phase 2: Contribution Flow, AI & College — Context

**Gathered:** 2026-07-11
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver Kodepad's signature contribution flow (shadow doc → diff review → approve/reject → merge), add AI code assistance via Gemini Flash, implement student college verification, and build room discovery. Multi-file editing (VFS) is the foundational dependency.

**~20 v2 requirements** across: Multi-File Editor (MULTI-01, MULTI-02), Contribution Flow (CONTRIB-01–06), AI Code Assistance (AI-04–07), College Verification (COLLEGE-01–05), GitHub Import (GITHUB-01), Room Discovery (ROOM-14, ROOM-15).

**~8–10 week target** for all 6 plans.
</domain>

<locked_decisions>
## Implementation Decisions (Discussed & Locked)

### D-01: Implementation Order
The dependency-safe order: **2.1 → 2.2 → 2.3 → 2.4 → 2.5 → 2.6**
- 2.1 Multi-File Editor (foundation — blocks 2.2 and 2.5)
- 2.2 Contribution/Approval Flow (signature feature, depends on 2.1 VFS)
- 2.3 AI Code Assistance (independent, adjacient to Phase 1 Groq work)
- 2.4 College Verification (independent — student-only flow)
- 2.5 GitHub Import (needs 2.1 VFS for file tree population)
- 2.6 Room Discovery (mostly independent, uses existing room data)

Rationale: Build a strong dependency chain. VFS first since it blocks two downstream plans. Contribution Flow second as it's the signature Kodepad feature. The independent plans (AI, College) slot in after, then GitHub Import uses VFS, then Discovery finishes.

### D-02: Yjs VFS Data Model
**YMap of YTexts** on the room's YDoc:
- `roomYDoc.getMap('vfs')` → YMap<string, YText>
  - Keys: relative file paths (e.g., `"src/main.ts"`, `"index.html"`)
  - Values: YText instances for CRDT-synced file content
- File metadata (language, dirty state, created_at) stored in a separate YMap (`roomYDoc.getMap('vfs-meta')`) or persisted server-side in Supabase
- File tree is a lazy-loaded walk of the VFS YMap keys
- Each open file tab gets its own Monaco Editor model bound to its YText via y-monaco

Rationale: Natural CRDT merge per file, no sync issues. YMap of YTexts is the standard Yjs multi-file pattern documented in yjs/y-monaco examples.

### D-03: AI Model — New @google/genai SDK
Add the official `@google/genai` SDK alongside the existing Groq setup:
- `@google/genai` v1.5.x for Gemini Flash (free tier)
- Three new SSE-streaming endpoints:
  - `POST /api/v1/ai/explain` — explain selected code
  - `POST /api/v1/ai/fix` — suggest fix for bug/error
  - `POST /api/v1/ai/test` — generate unit tests
- All responses streamed via SSE (same infrastructure as Phase 1 ghost text)
- Rate limited separately from Groq (Gemini has its own quotas)
- AI-generated code gets amber gutter icon (Yjs `ai-marker` attribute) + tooltip
- Groq remains dedicated to latency-critical ghost text autocomplete only

Rationale: Gemini Flash is the right model for explain/fix/test where latency is less critical (300ms–1s TTFT is acceptable). Keeping Groq reserved for sub-100ms ghost text.

### D-04: College Verification — Student-Initiated Only
Phase 2 implements **Track B only** (student-initiated verification):
- Student submits .edu email address
- Resend sends OTP to that email
- Student enters OTP → verified
- `users.college_verified_at` timestamp set on success
- College-scoped rooms gated by verification status
- Institution-initiated registration (Track A: DNS proof) **deferred to Phase 3**

Rationale: Student-initiated OTP covers 90% of the use case for Phase 2. Institution flow adds DNS verification complexity and admin dashboard that can wait for Phase 3's college community features.

### D-05: Discovery Feed — Full Trending Algorithm
Redis sorted set approach:
- `ZINCRBY room:trending {score} {roomId}` on activity events (joins, messages, reactions)
- Score decays over time (60s activity window)
- `ZREVRANGE room:trending 0 19` for top 20
- Tabs: Live Now (ZREVRANGE by score), Trending (ZREVRANGE by score), My College (filtered by college_id if user is verified)
- Filters: `?language=`, `?college_id=`, `?q=` (search query)
- 60s refresh interval for trending scores
- Endpoint: `GET /api/v1/rooms/discover`

Rationale: Redis sorted sets are the natural fit for trending algorithms. Simple to implement, performant, and Redis is already in the stack for Phase 1.
</locked_decisions>

<deferred>
## Deferred to Phase 3

- Institution-initiated college registration (DNS domain proof)
- Platform admin approval/rejection UI for colleges
- Weekly coding leaderboards
- College events (workshops, challenges, hackathons)
</deferred>

<canonical_refs>
## Canonical References

### Project Foundation
- `.planning/PROJECT.md` — Project vision, core value, business context, key decisions
- `.planning/REQUIREMENTS.md` — Full requirements spec (v1–v4)
- `.planning/ROADMAP.md` — Phase structure, goals, success criteria, plan outlines for all phases

### Phase 1 Decisions (already implemented)
- `.planning/phases/01-core-collaboration-execution/01-CONTEXT.md` — Phase 1 decisions (spectator delay, editor layout, anonymous flow, etc.)
- Phase 1 implementation: `apps/server/src/routes/rooms.ts`, `apps/server/src/ws/`, `apps/client/src/components/`, `apps/client/src/pages/`

### Existing Code Assets for Phase 2
- **Shared types:** `packages/shared/src/types.ts` — Room, User, Member, WSMessage types extendable for new features
- **SSE infrastructure:** `apps/server/src/routes/ai.ts` — existing ghost text SSE endpoint pattern to replicate
- **Yjs/WS infrastructure:** `apps/server/src/ws/yjsHandler.ts` — Y.Doc per room, awareness, spectator delay
- **Supabase client:** `apps/server/src/services/supabase.ts` — existing DB access pattern
- **Redis client:** `apps/server/src/services/redis.ts` — existing cache/pub-sub pattern (for trending)
- **Auth middleware:** `apps/server/src/middleware/auth.ts` — requireAuth/optionalAuth for new routes
</canonical_refs>

---

*Phase: 2-Contribution Flow AI & College*
*Context gathered: 2026-07-11*
