# Phase 3: Community & Recording — Plan

**Status:** Planning Complete — Ready for implementation
**Duration:** 6–8 weeks
**Estimated total effort:** ~61 days across 6 plans

---

## Implementation Order

The dependency-safe execution order:

| # | Plan | Dependencies | Effort | Priority |
|---|------|-------------|--------|----------|
| 3.1 | Session Recording & Replay | Phase 1 Yjs + Redis + Judge0 infra | ~13 days | 🥇 |
| 3.2 | Showcase Mode | **3.1** (recording data) | ~7 days | 🥈 |
| 3.4 | Public Profiles & Portfolios | Phase 1 User auth | ~9.5 days | 🥈 |
| 3.3 | College Community | **2.4** (college verification) | ~8.5 days | 🥉 |
| 3.5 | AI Transparency Reports | Phase 2 AI markers + Gemini | ~6.5 days | 🥉 |
| 3.6 | Challenge Rooms | Phase 1 Room + Yjs + Execution | ~16 days | 🥉 (largest) |

**Why this order:**
1. **3.1 (Recording)** is the technical foundation — it hooks into the Yjs on('update') pipeline early to capture data from all sessions going forward. Done first, everything else has recording history.
2. **3.2 (Showcase)** depends on 3.1's recorded segments — publish recording as tutorial.
3. **3.4 (Profiles)** has no dependencies beyond Phase 1 — can run in parallel with 3.1/3.2.
4. **3.3 (College Community)** builds on Phase 2's college verification — independent.
5. **3.5 (AI Reports)** depends on AI infrastructure from Phase 2 — can run after or in parallel.
6. **3.6 (Challenge Rooms)** is the largest and most complex — best tackled last with full context of the pattern set.

---

## Requirements Covered

| # | Requirement | Plan |
|---|-------------|------|
| ✅ | RECORD-01: Automatic session recording (append-only Yjs log) | 3.1 |
| ✅ | RECORD-02: Timeline scrubbing in session replay | 3.1 |
| ✅ | RECORD-03: Recordings in DigitalOcean Spaces | 3.1 |
| ✅ | RECORD-04: Showcase mode — publish recording as tutorial | 3.2 |
| ✅ | COLLEGE-06: Weekly coding leaderboards per college | 3.3 |
| ✅ | COLLEGE-07: College events (workshops, challenges, hackathons) | 3.3 |
| ✅ | PROFILE-01: Public profile with coding stats | 3.4 |
| ✅ | PROFILE-02: CP account linking (Codeforces/LeetCode/CodeChef) | 3.4 |
| ✅ | PROFILE-03: Pin up to 5 portfolio items | 3.4 |
| ✅ | AI-08: AI-generation report export as PDF | 3.5 |
| ✅ | AI-09: AI implement code from comment (Pro tier) | 3.5 |
| ✅ | ROOM-16: Challenge rooms (interview mode + timer) | 3.6 |

**Total: 13/13 Phase 3 requirements covered** ✅

---

## New Dependencies

### New npm Packages
| Package | Plan | Purpose |
|---------|------|---------|
| `@aws-sdk/client-s3` | 3.1 | DigitalOcean Spaces SDK (S3-compatible) |
| `pdf-lib` | 3.5 | Lightweight PDF generation (no headless browser) |

### Infrastructure
| Resource | Plan | Purpose |
|----------|------|---------|
| DigitalOcean Space | 3.1 | Recording segment object storage |
| Spaces CDN | 3.2 | Public serving of showcase recordings |
| DO Spaces Access Keys | 3.1 | API credentials for upload/download |

### Supabase Migrations
| Table | Plan | Purpose |
|-------|------|---------|
| `recording_segments` | 3.1 | Index of Spaces objects per session |
| `showcases` | 3.2 | Published showcase metadata |
| `showcase_annotations` | 3.2 | Step markers on timeline |
| `user_cp_accounts` | 3.4 | Linked CP handles + stats |
| `portfolio_items` | 3.4 | Pinned portfolio entries |
| `college_events` | 3.3 | Event CRUD |
| `event_registrations` | 3.3 | Event capacity tracking |
| `college_admins` | 3.3 | College admin roles |
| `ai_usage_logs` | 3.5 | AI usage per session |
| `challenge_questions` | 3.6 | Question bank |
| `challenge_sessions` | 3.6 | Candidate tracking |
| `challenge_submissions` | 3.6 | Submission history |
| `users` columns (bio, slug, etc.) | 3.4 | Profile extensions |
| `rooms` columns (challenge fields) | 3.6 | Timer + status |

---

## New Frontend Pages

| Route | Component | Plan |
|-------|-----------|------|
| `/showcase/:slug` | `ShowcasePage` | 3.2 |
| `/@:username` | `ProfilePage` | 3.4 |
| `/settings/profile` | `ProfileSettingsPage` | 3.4 |
| `/room/:nanoid/challenge/interviewer` | `ChallengeInterviewerView` | 3.6 |
| `/room/:nanoid/challenge/candidate` | `ChallengeCandidateView` | 3.6 |

---

## State Changes from Phase 2 → Phase 3

| Aspect | Phase 2 Entry | Phase 3 Entry |
|--------|---------------|---------------|
| Frontend components | 12 | +11 (total: ~23) |
| Server routes | 8 route files | +6 (recordings, showcases, collegeCommunity, profiles, reports, challenge) |
| Services | ~15 | +7 (recording, spaces, showcase, profiles, cpClients, collegeCommunity, challenge) |
| DB tables | ~10 | +10 |
| npm packages | ~30 | +2 |
| Infrastructure | PostgreSQL + Redis + Judge0 | + DigitalOcean Spaces |

---

## Execution Guidance

### For each plan implementation:
1. Always read the relevant plan `.md` + Phase 3 context file first
2. Run Supabase migrations before deploying route changes
3. Handle all component states: loading, empty, error, edge cases
4. Follow existing code patterns (auth middleware, SSE streaming, Yjs hooks)
5. Add shared types to `packages/shared/src/types.ts` before using in routes/components
6. Wire new routes into `apps/server/src/routes/index.ts`

---

*Phase 3 plan created: 2026-07-19*