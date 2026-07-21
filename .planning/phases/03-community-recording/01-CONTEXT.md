# Phase 3: Community & Recording — Context

**Gathered:** 2026-07-19
**Status:** Ready for planning

<domain>
## Phase Boundary

Add session recording with replay, public profiles, college community features (leaderboards, events), challenge rooms, and AI transparency reporting. Build on the completed Phase 1 (core collaboration + execution) and Phase 2 (contribution flow, AI assistance, college verification, GitHub import, discovery).

**13 v3 requirements** across: Recording (RECORD-01–04), College (COLLEGE-06–07), Profile (PROFILE-01–03), AI (AI-08–09), Room (ROOM-16).

**Tech stack:** Same as Phases 1–2 — Node.js/Express, React/Vite/Tailwind, Yjs + y-websocket, Supabase (PostgreSQL), Redis, Clerk, Judge0 CE, Groq, Gemini. Add: DigitalOcean Spaces (S3-compatible) for recording storage, PDF generation for AI reports.

**Duration:** 6–8 weeks
</domain>

<decisions>
## Implementation Decisions (to be made during discussion)

### Session Recording & Replay (Plan 3.1)

**RECORD-01:** Automatic session recording via Yjs event sourcing
- **Option A (Append-only log in Supabase):** Persist every Yjs update (`Uint8Array`) as a row in `session_updates` table with `room_id`, `timestamp`, `update_data`, `origin_user_id`. Replay filters by timestamp range and applies updates to a fresh Y.Doc.
  - Pros: Native SQL queries for time-range filtering, transactional with room data, no extra infra
  - Cons: Storage grows fast — needs compression/partitioning

- **Option B (DigitalOcean Spaces object storage):** Write updates to append-only log files in Spaces (compressed batches every N updates every N seconds). Index in Supabase (`recording_segments` with `room_id`, `start_ts`, `end_ts`, `object_key`, `update_count`).
  - Pros: Cheap object storage, decouples write path from DB, natural for replay streaming
  - Cons: More complex — need segment indexing, partial reads for timeline scrubbing

- **Option C (Hybrid — Recommended):** Buffer updates in Redis for N seconds, batch-write compressed segments to Spaces, persist segment index in Supabase. Supabase table `recording_segments` maps time ranges → Spaces keys. Replay loads relevant segments.
  - Pros: Best of both — fast writes via Redis buffer, cheap storage via Spaces, indexed replay
  - Cons: More moving parts

**RECORD-02:** Timeline scrubbing
- Server endpoint: `GET /api/v1/rooms/:nanoid/recording/segments?from_ts=&to_ts=` returns segment list
- Client loads segments progressively, replays into a fresh Y.Doc for the "playback" view
- UI: Timeline slider with play/pause, speed controls (0.5x, 1x, 2x, 4x), snapshot markers

**RECORD-03:** DigitalOcean Spaces
- Create Space + CDN endpoint
- Store as compressed `.yjs` binary chunks (Yjs binary format + gzip)
- TTL policy for cleanup of abandoned recordings

**RECORD-04:** Showcase mode
- Published recordings get a `showcase` flag + public slug
- Read-only viewer with step annotations (author adds markers at timestamps with labels)
- Shareable URL: `/showcase/:slug`

---

### Showcase Mode (Plan 3.2)

- Separate viewer component (no editor, just replay + annotations)
- Annotation data stored in `showcase_annotations` (room_id, segment_index, timestamp, label, markdown)
- Public access via slug, no auth required

---

### College Community (Plan 3.3)

**COLLEGE-06:** Weekly leaderboards
- Scoring: coding time in college rooms + contributions approved + rooms created + executions run
- Redis sorted set per college per week: `college:leaderboard:{college_id}:{year}-{week}`
- Recalculate nightly via cron, or incrementally on activity events
- Endpoint: `GET /api/v1/colleges/:id/leaderboard?week=`

**COLLEGE-07:** College events
- Event types: workshop, challenge, hackathon
- CRUD for college admins
- Registration with capacity limits
- Event rooms linked to events (room_type='challenge' for challenge events)
- Endpoint: `GET /api/v1/colleges/:id/events`, `POST /api/v1/colleges/:id/events` (admin)

---

### Public Profiles & Portfolios (Plan 3.4)

**PROFILE-01:** Public profile page
- Username slug: `/@username`
- Shows: avatar, display name, bio, coding stats (total rooms, contributions approved, execs run, languages used)
- Skills: inferred from language usage + manual tags
- Linked CP accounts: Codeforces/LeetCode/CodeChef handles (stored, not auto-verified)

**PROFILE-02:** CP handle linking
- User adds handle + platform
- Backend fetches stats via public APIs (CF, LC, CC) on save + nightly refresh
- Display on profile with "verified" badge if fetch succeeds

**PROFILE-03:** Portfolio pins
- Up to 5 items: rooms, GitHub repos, external URLs
- Drag-drop reorder
- Display on profile with thumbnail/preview

---

### AI Transparency Reports (Plan 3.5)

**AI-08:** Per-session AI generation report
- Track: ghost text accepted, AI explanations requested, fixes suggested, tests generated
- Aggregate per session: total tokens, completions accepted %, files touched
- PDF generation (pdf-lib or Puppeteer) on demand
- Export endpoint: `GET /api/v1/rooms/:nanoid/ai-report?format=pdf` (owner/professor only)

**AI-09:** AI implement code from comment (Gemini Pro, Pro tier only)
- New endpoint: `POST /api/v1/ai/implement` (SSE stream)
- Input: comment text, surrounding code context, language
- Output: diff/patch to apply
- Feature-gated by user tier (Free vs Pro)

---

### Challenge Rooms (Plan 3.6)

**ROOM-16:** Interview/classroom challenge mode
- Room template: room_type='challenge', pre-loaded question bank, timer
- Owner sees all candidates' live typing (split view or tabbed)
- Candidate sees only challenge statement + editor
- Execution tracked per candidate
- Question bank: JSON array of {id, title, description, starter_code, tests, time_limit}
- Results export for reviewer

---

## Existing Infrastructure to Leverage

| Component | Path | Notes |
|-----------|------|-------|
| Shared Types | `packages/shared/src/types.ts` | Add: Recording, Showcase, Profile, CollegeEvent, Challenge types |
| Yjs Handler | `apps/server/src/ws/yjsHandler.ts` | Hook for recording updates; spectator delay already implemented |
| Supabase Client | `apps/server/src/services/supabase.js` | Add recording_segments, showcases, profiles, college_events tables |
| Redis Client | `apps/server/src/services/redis.js` | Trending, leaderboards, recording buffer |
| Auth Middleware | `apps/server/src/middleware/auth.ts` | requireAuth, optionalAuth, requireAdmin — extend for college_admin |
| AI Routes | `apps/server/src/routes/ai.ts` | SSE streaming pattern for AI-09 |
| Contributions | `apps/server/src/services/contributions.js` | Shadow doc pattern reusable for challenge candidates |
| Discovery | `apps/server/src/routes/discovery.ts` | Filter pattern reusable for college leaderboards |
| College Service | `apps/server/src/services/college.js` | Verification flow; extend for leaderboards/events |

---

## Database Schema Extensions Needed

```sql
-- Recording segments (index into DigitalOcean Spaces)
CREATE TABLE recording_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id),
  segment_index INT NOT NULL,
  start_timestamp TIMESTAMPTZ NOT NULL,
  end_timestamp TIMESTAMPTZ NOT NULL,
  spaces_object_key TEXT NOT NULL,
  update_count INT NOT NULL,
  compressed_size_bytes INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, segment_index)
);

-- Published showcases
CREATE TABLE showcases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Showcase annotations (step markers)
CREATE TABLE showcase_annotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  showcase_id UUID NOT NULL REFERENCES showcases(id) ON DELETE CASCADE,
  segment_index INT NOT NULL,
  timestamp_offset_ms BIGINT NOT NULL, -- ms from recording start
  label TEXT NOT NULL,
  markdown TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- User profiles (extends users table)
ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_slug TEXT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS skills TEXT[] DEFAULT '{}';

-- CP account links
CREATE TABLE user_cp_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('codeforces', 'leetcode', 'codechef')),
  handle TEXT NOT NULL,
  rating INT,
  max_rating INT,
  solved_count INT,
  last_synced_at TIMESTAMPTZ,
  verified BOOLEAN NOT NULL DEFAULT false,
  UNIQUE(user_id, platform)
);

-- Portfolio items
CREATE TABLE portfolio_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('room', 'repo', 'external')),
  title TEXT NOT NULL,
  description TEXT,
  url TEXT NOT NULL, -- room nanoid, repo URL, or external URL
  thumbnail_url TEXT,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- College events
CREATE TABLE college_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN ('workshop', 'challenge', 'hackathon')),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  capacity INT,
  room_nanoid TEXT, -- linked challenge room
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Event registrations
CREATE TABLE event_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES college_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(event_id, user_id)
);

-- Challenge rooms
CREATE TABLE challenge_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  question_index INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  starter_code TEXT,
  test_cases JSONB, -- [{input, expected_output, hidden}]
  time_limit_seconds INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, question_index)
);

-- AI usage tracking (per session)
CREATE TABLE ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id),
  user_id UUID NOT NULL REFERENCES users(id),
  feature TEXT NOT NULL CHECK (feature IN ('ghost_text', 'explain', 'fix', 'test', 'implement')),
  tokens_used INT NOT NULL DEFAULT 0,
  accepted BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- User tier for Pro gating (add to users)
ALTER TABLE users ADD COLUMN IF NOT EXISTS tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'pro'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_status TEXT;
```

---

## DigitalOcean Spaces Setup

- Space name: `kodepad-recordings` (or per-env)
- Region: same as Droplet (e.g., `nyc3`, `sgp1`)
- CDN endpoint for public showcases
- CORS config for browser uploads
- Lifecycle rule: delete segments older than 90 days for non-published recordings

---

## Frontend Components Needed

| Component | Plan | Notes |
|-----------|------|-------|
| RecordingTimeline | 3.1 | Slider, play/pause, speed, segment loading |
| RecordingPlayer | 3.1 | Read-only Monaco + replay engine |
| ShowcaseViewer | 3.2 | Public page, annotations sidebar |
| ProfilePage | 3.4 | `/@username`, stats, CP links, portfolio |
| ProfileSettings | 3.4 | Edit bio, skills, CP handles, portfolio pins |
| CollegeLeaderboard | 3.3 | Weekly tabs, scoring breakdown |
| CollegeEvents | 3.3 | Admin CRUD, registration UI |
| ChallengeRoom | 3.6 | Timer, question list, split view for interviewer |
| AIReportExport | 3.5 | PDF generation trigger + download |

---

## API Endpoints to Add

| Method | Path | Plan | Auth |
|--------|------|------|------|
| GET | /api/v1/rooms/:nanoid/recording/segments | 3.1 | room member |
| GET | /api/v1/rooms/:nanoid/recording/meta | 3.1 | room member |
| POST | /api/v1/rooms/:nanoid/showcase | 3.2 | owner |
| GET | /api/v1/showcase/:slug | 3.2 | public |
| PATCH | /api/v1/showcase/:slug | 3.2 | owner |
| GET | /api/v1/users/@:username | 3.4 | public |
| PATCH | /api/v1/profile/me | 3.4 | auth |
| POST | /api/v1/profile/cp-accounts | 3.4 | auth |
| GET | /api/v1/profile/cp-accounts | 3.4 | auth |
| POST | /api/v1/profile/portfolio | 3.4 | auth |
| PATCH | /api/v1/profile/portfolio/:id | 3.4 | auth |
| GET | /api/v1/colleges/:id/leaderboard | 3.3 | college member |
| GET | /api/v1/colleges/:id/events | 3.3 | college member |
| POST | /api/v1/colleges/:id/events | 3.3 | college admin |
| POST | /api/v1/colleges/:id/events/:eventId/register | 3.3 | college member |
| POST | /api/v1/rooms/:nanoid/challenge/questions | 3.6 | owner |
| GET | /api/v1/rooms/:nanoid/ai-report | 3.5 | owner/professor |
| POST | /api/v1/ai/implement | 3.9 | auth (Pro) |
</decisions>

<canonical_refs>
## Canonical References

### Project Foundation
- `.planning/PROJECT.md` — Project vision, core value, business context, key decisions
- `.planning/REQUIREMENTS.md` — Full requirements spec (v1–v4)
- `.planning/ROADMAP.md` — Phase structure, goals, success criteria, plan outlines

### Phase 1 Decisions (implemented)
- `.planning/phases/01-core-collaboration-execution/01-CONTEXT.md` — Spectator delay, editor layout, anonymous flow, etc.
- Phase 1 implementation: `apps/server/src/routes/rooms.ts`, `apps/server/src/ws/`, `apps/client/src/components/`, `apps/client/src/pages/`

### Phase 2 Decisions (implemented)
- `.planning/phases/02-contribution-flow-ai-college/01-CONTEXT.md` — Shadow docs, SSE pattern, college verification, discovery
- Phase 2 implementation: `apps/server/src/routes/contributions.ts`, `apps/server/src/routes/ai.ts`, `apps/server/src/routes/colleges.ts`, `apps/server/src/routes/github.ts`, `apps/server/src/routes/discovery.ts`

### Existing Code Assets for Phase 3
- **Yjs/WS infrastructure:** `apps/server/src/ws/yjsHandler.ts` — Y.Doc per room, awareness, spectator delay (hook for recording)
- **SSE infrastructure:** `apps/server/src/routes/ai.ts` — Ghost text + Gemini streaming pattern
- **Supabase client:** `apps/server/src/services/supabase.js` — DB access pattern
- **Redis client:** `apps/server/src/services/redis.js` — Trending, leaderboards, recording buffer
- **Auth middleware:** `apps/server/src/middleware/auth.ts` — requireAuth, optionalAuth, requireAdmin (add requireCollegeAdmin)
- **College service:** `apps/server/src/services/college.js` — Verification flow; extend for leaderboards/events
- **Contribution service:** `apps/server/src/services/contributions.js` — Shadow doc pattern (reuse for challenge rooms)
- **Shared types:** `packages/shared/src/types.ts` — Extend with Phase 3 types
</canonical_refs>

<deferred>
## Deferred to Phase 4

- **EXEC-08:** WebContainers integration (in-browser Node.js)
- **GITHUB-02:** Private repo import (Pro tier)
- **AI-10:** Pro AI features (Gemini Pro: code generation, security scanning)
- **BILLING-01 to BILLING-04:** Stripe Checkout, Pro gating, grace period, rate limit tiers

Note: AI-09 (implement from comment) is Phase 3 but requires Pro tier gating (BILLING). Implement endpoint in Phase 3, gate behind tier check — full billing in Phase 4.
</deferred>

---

*Phase: 3-Community & Recording*
*Context gathered: 2026-07-19*