# Research: Room System (Plan 1.3) — Gap Analysis

**Date:** 2026-07-11
**Analyzed by:** Plan 1.3 orchestrator

## Overview

Plan 1.3 (Room System) is already heavily implemented in the active branch `gsd/phase-01-core-collaboration-execution`. This document identifies what's complete and what remains.

## ✅ Already Implemented

### Backend Routes (`apps/server/src/routes/rooms.ts` — 1126 lines)
| Route | Status | Notes |
|-------|--------|-------|
| `POST /api/v1/rooms` | ✅ Complete | Creates room, auto-inserts owner as member |
| `GET /api/v1/rooms` | ✅ Complete | Lists public live rooms with member count |
| `GET /api/v1/rooms/:nanoid` | ✅ Complete | Returns room + members with user details |
| `PATCH /api/v1/rooms/:nanoid` | ✅ Complete | Owner-only field updates with validation |
| `DELETE /api/v1/rooms/:nanoid` | ✅ Complete | Soft-delete (sets closed_at, is_live=false) |
| `POST /api/v1/rooms/:nanoid/close` | ✅ Complete | Final snapshot placeholder, sets closed |
| `POST /api/v1/rooms/:nanoid/join` | ✅ Complete | Checks banned, invite for private, anonymous support |
| `POST /api/v1/rooms/:nanoid/leave` | ✅ Complete | Removes member record |
| `PATCH /.../members/:userId` | ✅ Complete | Role change (owner only, can't change owner's role) |
| `DELETE /.../members/:userId` | ✅ Complete | Ban member (can't ban owner) |
| `POST /.../invites` | ✅ Complete | Creates invite with expiry, max_uses |
| `GET /api/v1/invites/:code` | ✅ Complete | Resolves invite with validation |
| `GET /.../locks` | ✅ Complete | Lists line locks with user details |
| `POST /.../locks` | ✅ Complete | Creates lock with overlap detection |
| `DELETE /.../locks/:lockId` | ✅ Complete | Removes lock |
| `GET /.../messages` | ✅ Complete | Chat history with reactions |

### Database Schema
| Component | Status | Location |
|-----------|--------|----------|
| `rooms` table | ✅ Complete | `scripts/init-db.sql` + `schema.ts` |
| `room_members` table | ✅ Complete | Same |
| `room_invites` table | ✅ Complete | Same |
| `line_locks` table | ✅ Complete | Same |
| `messages` table | ✅ Complete | Same |
| `message_reactions` table | ✅ Complete | Same |

### Frontend Pages
| Page | Status | Notes |
|------|--------|-------|
| `CreateRoomPage.tsx` | ✅ Complete | Card-based room type selector, all fields |
| `HomePage.tsx` | ✅ Complete | Live room grid with skeleton/empty/error states |
| `RoomPage.tsx` | ✅ Complete | Full layout: topbar, editor, chat sidebar, output panel |

### Frontend Components
| Component | Status |
|-----------|--------|
| `ChatPanel.tsx` | ✅ Complete |
| `MonacoEditor.tsx` | ✅ Complete |
| `ExecutionPanel.tsx` | ✅ Complete |
| `LanguageSelector.tsx` | ✅ Complete |
| `RunButton.tsx` | ✅ Complete |

### Shared Types
| Type | Status |
|------|--------|
| Room, RoomType, RoomCreateRequest, RoomUpdateRequest, RoomWithMeta | ✅ Complete |
| RoomMember, MemberRole, RoomMemberWithUser, RoleChangeRequest | ✅ Complete |
| RoomInvite, InviteCreateRequest, InviteInfo | ✅ Complete |
| LineLock, LockType, LineLockCreateRequest, LineLockWithUser | ✅ Complete |
| ChatMessage, ChatMessageWithUser, ChatSendPayload | ✅ Complete |
| WSMessage types (room events) | ✅ Complete |
| AwarenessState, SpectatorState | ✅ Complete |

## 🔍 Gaps Remaining

### Missing: Dedicated Migration File
- **What:** SQL migration at `apps/server/src/db/migrations/001_rooms.sql`
- **Current state:** SQL lives in `scripts/init-db.sql` — works for Docker but isn't structured as a numbered migration
- **Fix:** Create `migrations/` directory with numbered SQL files

### Missing: Backend Tests
- **What:** Integration/E2E tests for all room CRUD, membership, invite, lock routes
- **Current state:** Only `auth.test.ts` exists
- **Expected pattern:** Follow `apps/server/src/__tests__/auth.test.ts` convention

### Missing: Redis Spectator Count Caching
- **What:** The roadmap specifies Redis INCR/DECR for spectator counts flushed to DB every 30s
- **Current state:** `member_count` returned via SQL COUNT — works but doesn't scale

### Missing: WebSocket Room Events
- **What:** Real-time broadcasts for `room:user_joined`, `room:user_left`, `room:role_changed`
- **Current state:** WS message types defined in shared types but no handler in `ws/`

### Missing: Frontend Invite Resolution
- **What:** A landing page that resolves invite links and redirects to the room
- **Current state:** `GET /api/v1/invites/:code` exists but no frontend route `/join/:code`

### Missing: Frontend Join Flow UX
- **What:** Room page should handle invite-required private rooms properly (show invite dialog)
- **Current state:** Room always tries to join; no invite code entry UX

### Missing: Frontend Room Settings / Member Management
- **What:** Owner-only UI for managing members (role changes, kick/ban) and room settings
- **Current state:** API supports it but no frontend panels

### Missing: Frontend Locks Management UI
- **What:** Owner UI to create/remove line-range locks
- **Current state:** API supports it but no frontend panels

## Recommendations

1. **Add migration file** — low effort, high value for dev workflow
2. **Add route tests** — medium effort, critical for reliability
3. **Add invite resolution page** — low effort, needed for private room flow to work
4. **Add room settings/member management UI** — medium effort, needed for owner workflows
5. **WS room events + Redis caching** — defer to Plan 1.4 (Yjs CRDT Sync) since they bridge rooms + real-time
