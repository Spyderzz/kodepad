# Phase 1: Core Collaboration & Execution — Implementation Plan

**Phase goal:** Ship a working browser-based real-time collaborative coding environment where authenticated users can create rooms, edit code together, execute code, spectate with delay, and chat.

**47 v1 requirements** | **8 sub-plans** | **Target: 10–12 weeks**

---

## 1. Architecture Overview

### System Architecture

```
┌──────────────────────────────────────────────────────────┐
│                    Client (React 19 + Vite 6)             │
│  ┌─────────┐ ┌──────────┐ ┌────────┐ ┌───────────────┐  │
│  │ Monaco  │ │ Yjs      │ │ Chat   │ │ Execution     │  │
│  │ Editor  │ │ (y-ws)   │ │ (WS)   │ │ Panel (SSE?)  │  │
│  └────┬────┘ └────┬─────┘ └───┬────┘ └───────┬───────┘  │
│       │           │           │              │           │
│       └───────────┼───────────┼──────────────┘           │
│                   │           │                          │
│                   ▼           ▼                          │
│              WebSocket    HTTP/SSE                       │
└───────────────────┼───────────┼──────────────────────────┘
                    │           │
┌───────────────────┼───────────┼──────────────────────────┐
│      Server (Express + WS, single port)                  │
│  ┌────────────────┴─────┬─────┴────────────────────┐     │
│  │   ws Router          │   HTTP Router            │     │
│  │   ┌──────────────┐   │   ┌──────────────┐      │     │
│  │   │ Yjs Relay    │   │   │ Room CRUD     │      │     │
│  │   │ (y-websocket)│   │   │ AUTH routes   │      │     │
│  │   ├──────────────┤   │   │ Judge0 Proxy  │      │     │
│  │   │ Chat Handler │   │   │ AI (SSE)      │      │     │
│  │   │ (custom)     │   │   │ Profile       │      │     │
│  │   └──────┬───────┘   │   └──────┬────────┘      │     │
│  └──────────┼────────────┼─────────┼───────────────┘     │
│             │            │         │                      │
│  ┌──────────▼────────────▼─────────▼──────────────────┐  │
│  │  Services Layer                                     │  │
│  │  ┌────────────┐ ┌──────────┐ ┌──────────────────┐  │  │
│  │  │ Supabase   │ │ Redis    │ │ Judge0 Proxy     │  │  │
│  │  │ (persist)  │ │ (cache,  │ │ (auth'd relay)   │  │  │
│  │  │            │ │  rate    │ │                  │  │  │
│  │  │            │ │  limit,  │ │ Groq SDK (AI)    │  │  │
│  │  │            │ │  pub/sub)│ │                  │  │  │
│  │  └────────────┘ └──────────┘ └──────────────────┘  │  │
│  └─────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────┘
```

### Key Architecture Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Server transport | Single port (Express + WS via `http.createServer`) | One PM2 process, simpler deployment, one port to open |
| Spectator delay | Server-side FIFO buffer per room | Delays both doc + awareness; no side-channel leak |
| Chat transport | WebSocket (same server as Yjs) | Reuse connection, low latency |
| AI transport | SSE (HTTP, not WS) | Separate from CRDT traffic, no competition for bandwidth |
| Yjs persistence | y-indexeddb (client) + Supabase snapshots (server) | Two-tier: browser cache for fast reload, server for durability |
| Language state | Dropdown selector (Phase 1) | Single-file editing; file tree deferred to Phase 2 |
| Execution isolation | Judge0 via authenticated proxy | Never expose Judge0 API directly; Docker network isolation |

### Monorepo Structure

```
kodepad/
├── apps/
│   ├── client/                        # React + Vite + Tailwind 4
│   │   ├── src/
│   │   │   ├── components/            # Reusable UI components
│   │   │   │   ├── ui/               # Primitives (Button, Input, etc.)
│   │   │   │   ├── editor/           # Monaco wrapper, ghost text
│   │   │   │   ├── chat/             # Chat panel, message, reactions
│   │   │   │   ├── execution/        # Run button, output panel
│   │   │   │   ├── room/             # Room settings, member list, invite
│   │   │   │   ├── layout/           # App shell, sidebar, topbar
│   │   │   │   └── auth/             # Sign-in buttons, profile menu
│   │   │   ├── pages/                # Route-level pages
│   │   │   │   ├── HomePage.tsx
│   │   │   │   ├── CreateRoomPage.tsx
│   │   │   │   ├── RoomPage.tsx
│   │   │   │   ├── ProfilePage.tsx
│   │   │   │   └── NotFoundPage.tsx
│   │   │   ├── hooks/                # Custom React hooks
│   │   │   │   ├── useYjs.ts
│   │   │   │   ├── useChat.ts
│   │   │   │   ├── useJudge0.ts
│   │   │   │   ├── useGhostText.ts
│   │   │   │   ├── useRoom.ts
│   │   │   │   └── useSpectatorDelay.ts
│   │   │   ├── services/             # API clients
│   │   │   │   ├── api.ts            # Axios/fetch wrapper
│   │   │   │   ├── ws.ts             # WebSocket connection manager
│   │   │   │   └── sse.ts            # SSE client for AI
│   │   │   ├── lib/                  # Utilities
│   │   │   │   ├── clerk.ts          # Clerk client init
│   │   │   │   └── constants.ts
│   │   │   ├── App.tsx               # Root component + router
│   │   │   ├── main.tsx              # Entry point
│   │   │   └── index.css             # Tailwind imports + globals
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   ├── tailwind.config.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   │
│   └── server/                        # Express + TypeScript
│       ├── src/
│       │   ├── routes/               # HTTP route handlers
│       │   │   ├── auth.ts           # GET /me, PATCH /profile
│       │   │   ├── rooms.ts          # CRUD + invite + locks
│       │   │   ├── execute.ts        # Judge0 proxy
│       │   │   ├── ai.ts             # Ghost text SSE
│       │   │   └── index.ts          # Router aggregation
│       │   ├── middleware/
│       │   │   ├── auth.ts           # Clerk JWT validation
│       │   │   ├── rateLimit.ts      # Redis token-bucket
│       │   │   └── errorHandler.ts   # Global error handler
│       │   ├── ws/
│       │   │   ├── index.ts          # WS server setup, connection router
│       │   │   ├── yjsHandler.ts     # Yjs document relay + awareness
│       │   │   ├── chatHandler.ts    # Real-time chat over WS
│       │   │   └── spectatorDelay.ts # FIFO buffer per room
│       │   ├── services/
│       │   │   ├── supabase.ts       # Supabase client + queries
│       │   │   ├── redis.ts          # Redis client + helpers
│       │   │   ├── judge0.ts         # Judge0 API proxy logic
│       │   │   ├── groq.ts           # Groq SDK for ghost text
│       │   │   └── clerk.ts          # Clerk SDK + webhook verify
│       │   ├── db/
│       │   │   └── schema.ts         # Supabase table types
│       │   ├── lib/
│       │   │   ├── logger.ts         # Winston logger
│       │   │   └── config.ts         # Env config loader
│       │   └── index.ts             # Server entry point (http.createServer)
│       ├── tsconfig.json
│       └── package.json
│
├── packages/
│   └── shared/                        # Shared types across apps
│       ├── src/
│       │   └── types.ts              # Room, User, Message, etc.
│       └── package.json
│
├── docker-compose.yml                 # PostgreSQL 17, Redis 7.4, Judge0 CE
├── docker-compose.judge0.yml           # Judge0 CE services (separate for isolation)
├── .env.example                        # Environment template
├── .eslintrc.cjs                       # Shared ESLint config
├── .prettierrc                         # Shared Prettier config
├── package.json                        # Root workspace config (npm workspaces)
└── README.md
```

### Supabase Schema (Phase 1)

```sql
-- Users synced from Clerk webhook
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_id      TEXT UNIQUE NOT NULL,
  email         TEXT,
  username      TEXT UNIQUE,
  display_name  TEXT,
  avatar_url    TEXT,
  created_at    TIMESTAMPTZ DEFAULT now(),
  deleted_at    TIMESTAMPTZ          -- soft-delete
);

CREATE INDEX idx_users_clerk_id ON users(clerk_id);

-- Rooms
CREATE TABLE rooms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nanoid          TEXT UNIQUE NOT NULL,      -- short URL-safe ID
  title           TEXT NOT NULL,
  description     TEXT DEFAULT '',
  room_type       TEXT NOT NULL CHECK (room_type IN ('public','private','college','challenge','showcase')),
  language        TEXT DEFAULT 'javascript',
  tags            TEXT[] DEFAULT '{}',
  is_live         BOOLEAN DEFAULT true,
  owner_id        UUID REFERENCES users(id) ON DELETE CASCADE,
  spectator_delay INTEGER DEFAULT 7 CHECK (spectator_delay >= 5 AND spectator_delay <= 60),
  created_at      TIMESTAMPTZ DEFAULT now(),
  closed_at       TIMESTAMPTZ
);

CREATE INDEX idx_rooms_nanoid ON rooms(nanoid);
CREATE INDEX idx_rooms_owner ON rooms(owner_id);
CREATE INDEX idx_rooms_live ON rooms(is_live) WHERE is_live = true;

-- Room members (role assignments)
CREATE TABLE room_members (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id   UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id   UUID REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('owner','collaborator','spectator','banned')),
  joined_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(room_id, user_id)
);

CREATE INDEX idx_members_room ON room_members(room_id);

-- Room invite links
CREATE TABLE room_invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  code       TEXT UNIQUE NOT NULL,          -- short code for URL
  created_by UUID REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  max_uses   INTEGER DEFAULT 0,             -- 0 = unlimited
  use_count  INTEGER DEFAULT 0,
  revoked    BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_invites_code ON room_invites(code);

-- Line-range locks
CREATE TABLE line_locks (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  start_line INTEGER NOT NULL,
  end_line   INTEGER NOT NULL,
  lock_type  TEXT NOT NULL CHECK (lock_type IN ('hard','soft')),
  created_at TIMESTAMPTZ DEFAULT now(),
  CHECK (start_line <= end_line)
);

CREATE INDEX idx_locks_room ON line_locks(room_id);

-- Chat messages
CREATE TABLE messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_messages_room_time ON messages(room_id, created_at DESC);

-- Message reactions
CREATE TABLE message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  UNIQUE(message_id, user_id, emoji)
);

-- Room Yjs snapshots (for persistence)
CREATE TABLE room_snapshots (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     UUID REFERENCES rooms(id) ON DELETE CASCADE,
  ydoc_state  BYTEA NOT NULL,                -- Yjs binary state
  created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_snapshots_room ON room_snapshots(room_id, created_at DESC);
```

---

## 2. Implementation Plans (Ordered)

### Plan 1.1 — Project Scaffold & Infrastructure

**Requirements:** INFRA-01, INFRA-02, INFRA-03, INFRA-04, INFRA-05, INFRA-06
**Dependencies:** None (foundation)
**Target:** Week 1

**Implementation Steps:**

1. **Initialize monorepo with npm workspaces**
   - Root `package.json` with workspaces: `apps/*`, `packages/*`
   - `.npmrc` for strict engine checks (Node 22+)
   - Root `tsconfig.base.json` with strict TypeScript config

2. **Create `packages/shared`**
   - `tsconfig.json` extending base
   - `src/types.ts` with all Phase 1 type definitions (Room, User, Member, Message, etc.)
   - `package.json` with `"main": "src/types.ts"`

3. **Create `apps/server`**
   - Express 4.21.x + TypeScript 5.7
   - `http.createServer(app)` in `src/index.ts`
   - Winston logger setup
   - `.env` config loader (dotenv)
   - Health check route `GET /api/v1/health`
   - Global error handler middleware
   - CORS configuration (allow client origin)
   - `tsconfig.json` with path aliases (`@/` → `src/`)

4. **Create `apps/client`**
   - Vite 6 + React 19 + TypeScript 5.7
   - Tailwind 4 integration
   - React Router v7 setup with routes
   - Vite proxy config (API calls to server)
   - Basic App shell with loading/error states
   - `tsconfig.json` with path aliases

5. **Docker Compose setup**
   - `docker-compose.yml`: PostgreSQL 17 + Redis 7.4
   - `docker-compose.judge0.yml`: Judge0 CE 1.13.1 (separate for isolation)
   - Health checks for all services
   - Volume mounts for persistence
   - `.env.example` with all required vars
   - `scripts/wait-for-services.sh` startup helper

6. **Dev tooling**
   - ESLint flat config (shared)
   - Prettier config
   - Vitest setup with sample test
   - `tsx` for dev server runner (hot reload)
   - NPM scripts: `dev`, `build`, `test`, `lint`, `format`

7. **PM2 config** — `ecosystem.config.cjs` for production

**Verification:**
- [ ] `npm run dev` starts both server and client
- [ ] `GET /api/v1/health` returns 200
- [ ] `docker compose up` starts Postgres + Redis
- [ ] Shared types importable from both apps
- [ ] ESLint + Prettier pass on all files

---

### Plan 1.2 — Authentication

**Requirements:** AUTH-01 through AUTH-10
**Dependencies:** Plan 1.1
**Target:** Week 2

**Implementation Steps:**

1. **Clerk backend integration**
   - Install `@clerk/backend` SDK
   - JWT middleware: validate Clerk JWTs via `clerkClient.verifyToken()`
   - Attach `req.user = { sub, email }` to request context
   - Webhook handler for `user.created` → upsert into Supabase `users` table
   - Webhook signature verification (Clerk webhook secret)
   - Clerk webhook endpoint: `POST /api/v1/webhooks/clerk` (raw body, Svix verification)

2. **Clerk frontend integration**
   - Install `@clerk/react` SDK
   - `<ClerkProvider>` wrapping app
   - GitHub OAuth + Google OAuth + email/password sign-up buttons
   - Clerk `<SignIn />` and `<SignUp />` components (styled to match Kodepad theme)
   - Session token auto-refresh: set up `__session` token with 55-min refresh timer
   - `<Authenticated>` / `<SignedOut>` wrappers for conditional rendering

3. **Auth routes**
   - `GET /api/v1/auth/me` — return current user profile (from DB, not just Clerk)
   - `PATCH /api/v1/profile/me` — update display_name, username, avatar_url
   - `DELETE /api/v1/auth/me` — soft-delete account, optional data export (returns JSON dump)

4. **Anonymous spectator support**
   - Session-based UUID in localStorage for anonymous users
   - No `req.user` on anonymous requests → limited to public room spectating
   - Persistent "Sign up" CTA badge in toolbar

**Verification:**
- [ ] Sign in with GitHub OAuth works end-to-end
- [ ] Sign in with Google OAuth works end-to-end
- [ ] Email/password sign-up creates Clerk user + webhook upserts to Supabase
- [ ] JWT middleware rejects invalid/expired tokens
- [ ] `GET /api/v1/auth/me` returns user profile
- [ ] Account soft-delete sets `deleted_at` and returns data export
- [ ] Anonymous users get UUID cookie and can access public rooms

---

### Plan 1.3 — Room System

**Requirements:** ROOM-01 through ROOM-13
**Dependencies:** Plan 1.2 (auth for ownership)
**Target:** Week 3

**Implementation Steps:**

1. **Room CRUD routes**
   - `POST /api/v1/rooms` — create room (title, type, optional description/language/tags)
     - Generate nanoid for URL-safe room ID
     - Auto-assign creator as `owner` in `room_members`
     - ENFORCE: authenticated user required
   - `GET /api/v1/rooms/:nanoid` — get room details (with member count)
   - `PATCH /api/v1/rooms/:nanoid` — update room settings (owner only)
   - `DELETE /api/v1/rooms/:nanoid` — soft-delete (owner only)
   - `POST /api/v1/rooms/:nanoid/close` — close room, save final snapshot (owner only)

2. **Join/leave flows**
   - `POST /api/v1/rooms/:nanoid/join` — join room as spectator (or collaborator per invite)
     - Anonymous allowed for public rooms
     - Check ban list
     - For private rooms: require valid invite code
   - `POST /api/v1/rooms/:nanoid/leave` — remove self from room_members

3. **Role management**
   - `PATCH /api/v1/rooms/:nanoid/members/:userId` — change role (owner only)
   - `DELETE /api/v1/rooms/:nanoid/members/:userId` — kick user (owner only)
   - Ban tracking: role = `banned`

4. **Invite links**
   - `POST /api/v1/rooms/:nanoid/invites` — generate invite (7-day expiry, optional max_uses)
   - `GET /api/v1/invites/:code` — resolve invite: validate expiry, max_uses, revoked
   - Client-side: room creation shows invite link in a copy toast

5. **Line-range locks**
   - `POST /api/v1/rooms/:nanoid/locks` — create lock (owner only)
   - `DELETE /api/v1/rooms/:nanoid/locks/:lockId` — remove lock (owner only)
   - `GET /api/v1/rooms/:nanoid/locks` — get all locks for room
   - Enforcement: locks sent to Yjs relay, editor disallows edits in locked ranges

**Verification:**
- [ ] Room creation writes to Supabase and returns nanoid
- [ ] Room retrieval by nanoid returns full details
- [ ] Join/leave updates room_members correctly
- [ ] Owner role management (role change, kick, ban) enforces ownership check
- [ ] Invite link validates expiry, max_uses, revoked
- [ ] Line locks created, retrieved, deleted
- [ ] Private rooms require invite for access
- [ ] Error states: room not found, not authorized, banned

---

### Plan 1.4 — Yjs CRDT Sync

**Requirements:** CRDT-01 through CRDT-12
**Dependencies:** Plan 1.3 (rooms for scoping)
**Target:** Weeks 4–5

**Implementation Steps:**

1. **Embedded WebSocket server**
   - In `server/src/index.ts`: attach `ws.Server` to `http.createServer(app)`
   - Connection routing: path-based (`/ws/room/:nanoid`) to different handlers
   - Upgrade handler validates room exists and user is member

2. **Yjs document relay (y-websocket integration)**
   - Install `y-websocket` server-side utilities
   - Each room gets a `Y.Doc` instance on the server
   - `setupWSConnection()` for basic relay with awareness
   - Room-scoped: one WS server instance, per-room Y.Doc pool
   - Server-side Y.Doc syncs awareness updates between clients in same room

3. **Awareness protocol**
   - Yjs awareness state per user: cursor position, selection ranges, username, color
   - Each user gets a consistent color assigned on room join
   - Awareness updates broadcast to all other room participants (immediate for collaborators)

4. **Spectator delay buffer** (server-enforced)
   - Per-room FIFO buffer storing incoming Yjs updates + awareness snapshots
   - "Spectator cursor" advances at real-time speed minus configured delay
   - Two broadcast paths:
     - **Immediate channel:** Collaborators receive updates instantly
     - **Delayed channel:** Spectators receive updates from buffer at `now - delay`
   - Both document state AND awareness data go through delay (no side-channel leak)
   - On spectator join: send current YDoc snapshot, then buffer catch-up to `now - delay`

5. **Client-side Yjs integration**
   - `useYjs` hook: connect to room WS, create `Y.Doc`, bind to Monaco via `y-monaco`
   - `y-websocket` provider on client side
   - `y-indexeddb` persistence for browser-local caching (code survives refresh)
   - Awareness state published with user info

6. **Line-range lock enforcement** in editor
   - Yjs relay sends lock metadata to clients
   - Monaco editor decorations mark locked ranges (shaded)
   - Editor blocks edits within locked ranges (content change guard)

7. **Monaco Editor integration**
   - `@monaco-editor/react` wrapper
   - Binding `y-monaco` `MonacoBinding` to sync editor state with Yjs
   - Theme: Kodepad custom theme (dark), font-size 14, minimap off by default
   - Language mode synced from room settings (via dropdown)

8. **Concurrent editing tests**
   - Playwright test: 3+ browser instances editing same room simultaneously
   - Assert: all editors converge to same document state
   - Assert: no cursor/awareness data corruption

**Verification:**
- [ ] Two browsers editing same room see each other's changes in real-time (< 50ms p95)
- [ ] Cursors and selections visible with color coding
- [ ] Spectator sees delayed version (7s default) with indicator
- [ ] Line-range locks block editing and show visual shading
- [ ] Document survives page refresh (y-indexeddb client restore)
- [ ] Playwright concurrency test passes with 3 simultaneous editors
- [ ] Awareness leak test: window of delayed tab shows no future data
- [ ] Error states: WS disconnect → reconnect with state recovery

---

### Plan 1.5 — In-Room Chat

**Requirements:** CHAT-01, CHAT-02, CHAT-03
**Dependencies:** Plan 1.3 (rooms), Plan 1.4 (WS infrastructure)
**Target:** Week 5 (parallel with 1.6)

**Implementation Steps:**

1. **WebSocket chat messages**
   - Custom WS message type: `chat:message` with payload `{ roomId, content }`
   - Message broadcast to all room members (including spectators for read-only)
   - Server persists message to Supabase `messages` table
   - Message includes user info (username, avatar_url) from sender's awareness state

2. **Message history**
   - On room join: load latest 50 messages from Supabase
   - Infinite scroll: load older messages as user scrolls up (offset-based pagination)
   - Real-time new messages pushed via WebSocket

3. **Emoji reactions**
   - Custom WS message type: `chat:reaction` with payload `{ messageId, emoji }`
   - Quick-reaction buttons: 👍 ❤️ 😂 🎉 🔥 🚀 👏 😢
   - Toggle: clicking same emoji removes reaction
   - Reactions persisted to `message_reactions` table

4. **Chat UI components**
   - Message list with auto-scroll to bottom for new messages
   - Markdown code blocks with syntax highlighting
   - Message timestamp with relative formatting
   - Anonymous users: read-only, no send button
   - Message input: Enter to send, Shift+Enter for newline

**Verification:**
- [ ] Messages appear in real-time for all room participants
- [ ] Message history loads latest 50 on join, infinite scroll for older
- [ ] Emoji reactions add/remove in real-time
- [ ] Markdown code blocks render with syntax highlighting
- [ ] Anonymous users see messages but cannot send
- [ ] Messages persisted in Supabase, survive page refresh

---

### Plan 1.6 — Code Execution (Judge0 CE)

**Requirements:** EXEC-01 through EXEC-07
**Dependencies:** Plan 1.1 (Docker Compose)
**Target:** Week 5 (parallel with 1.5)

**Implementation Steps:**

1. **Docker Compose for Judge0 CE**
   - `docker-compose.judge0.yml` with services:
     - `judge0-server` (pinned v1.13.1)
     - `judge0-workers` (pinned v1.13.1)
     - `judge0-db` (PostgreSQL for Judge0's internal use)
     - `judge0-redis` (Redis for Judge0's queue)
   - Separate Docker network `judge0-net` (isolated from app network)
   - Non-privileged mode, no host network access
   - Resource limits: CPU (1 core), memory (512 MB)

2. **Judge0 proxy service**
   - `POST /api/v1/execute` — submit code for execution
     - Body: `{ language, code, stdin? }`
     - Maps language string to Judge0 language_id
     - Returns submission `token`
   - `GET /api/v1/execute/:token` — poll for result
     - Returns: `{ stdout, stderr, exit_code, time, memory, status }`
   - Authenticated proxy (never expose Judge0 API directly)
   - CORS only from app domain

3. **Rate limiting**
   - Redis token-bucket rate limiter per user
   - Rate limits (configurable via env):
     - Free: 10 executions/min per user
     - Display current limits in UI
   - `X-RateLimit-Remaining` header on execution responses
   - Rate limit exceeded → 429 with retry-after

4. **Supported languages (10+)**
   Map language strings to Judge0 language IDs:
   - python → 71 (Python 3.12)
   - cpp → 54 (C++ 20)
   - java → 62 (Java 21)
   - javascript → 93 (Node.js 22)
   - typescript → 94 (TypeScript 5.7+)
   - go → 60 (Go 1.22)
   - rust → 73 (Rust 1.78)
   - ruby → 72 (Ruby 3.3)
   - php → 68 (PHP 8.3)
   - csharp → 51 (C# 12)

5. **Execution output panel (frontend)**
   - Run button + language selector in editor toolbar
   - Collapsible bottom panel shows: stdout, stderr, exit code, execution time
   - Stderr shown in red tint when non-empty
   - Auto-opens on run, dismissible by user
   - Loading state while execution in progress
   - Error state for execution failure / rate limit exceeded

**Verification:**
- [ ] Judge0 CE starts in isolated Docker network
- [ ] Python, C++, Java, JS, TS, Go, Rust, Ruby, PHP, C# all execute and return output
- [ ] Judge0 API never directly accessible from app network
- [ ] Rate limits enforced (429 response)
- [ ] Execution output displays inline in editor panel
- [ ] All room participants can execute independently
- [ ] Error state: Judge0 unavailable → graceful error message

---

### Plan 1.7 — AI Ghost Text (Groq)

**Requirements:** AI-01, AI-02, AI-03
**Dependencies:** Plan 1.8 (editor UI shell)
**Target:** Week 7

**Implementation Steps:**

1. **Groq SDK integration**
   - Install `groq-sdk` (Node.js)
   - Server-side route: `POST /api/v1/ai/complete`
     - Body: `{ contextBefore, contextAfter, language }`
     - Calls Groq's `llama3-70b-8192` (or recommended fast model) for code completion
     - Returns: `{ completion: string }`
   - Response via SSE (Server-Sent Events): stream tokens if possible, otherwise single response

2. **AI request management**
   - Request queuing: queue completions per user, process one at a time
   - Response caching: cache completion by `(contextBefore.substring(-200), language)` hash (LRU, 1000 entries)
   - Rate limiting: N requests/minute per user (configurable)

3. **Ghost text UI integration**
   - Trigger: typing pause > 300ms — debounce on keystroke, then send completion request
   - Ghost text rendered as inline faded text (low opacity) in Monaco after cursor
   - GitHub Copilot-style: lighter color, same font, after cursor position
   - Tab key → accept ghost text (insert into document)
   - Continue typing → dismiss ghost text
   - Both single-line and multi-line block completions

4. **Monaco Editor ghost text decoration**
   - Use `editor.createDecorationsCollection` for ghost text rendering
   - Ghost text range: `{ startLineNumber, startColumn, endLineNumber, endColumn, isGhost: true }`
   - Inline CSS for ghost styling: `opacity: 0.4, pointer-events: none`
   - Clear ghost on: Tab (accept), any new keystroke (dismiss), Escape (dismiss)

**Verification:**
- [ ] Ghost text appears after ~300ms typing pause
- [ ] Tab accepts ghost text and inserts into document
- [ ] Continued typing dismisses ghost text
- [ ] Both single-line and multi-line completions work
- [ ] Cached completions return instantly (no API call)
- [ ] Rate limits enforced

---

### Plan 1.8 — Frontend UI Shell & Integration

**Requirements:** All remaining UX integration
**Dependencies:** Plans 1.2–1.7 (all features for full integration)
**Target:** Weeks 6–8

**Implementation Steps:**

1. **App shell and routing**
   - React Router setup:
     - `/` → HomePage (discover feed placeholder)
     - `/create` → CreateRoomPage
     - `/room/:nanoid` → RoomPage
     - `/profile` → ProfilePage
     - `*` → NotFoundPage
   - Top navigation bar with: logo, search placeholder, user menu (signed in) / sign-in button (signed out)
   - Loading state: skeleton screens for each page
   - Error boundary: page-level error fallback

2. **HomePage**
   - Hero area with app name + "Create Room" CTA
   - Simple room listing (placeholder — full discovery in Phase 2)
   - Public rooms list fetched from `GET /api/v1/rooms`
   - Empty state: "No rooms yet — be the first to create one!"
   - Loading state: skeleton cards

3. **CreateRoomPage**
   - Single-page form
   - Required: title input, room type selector (cards with descriptions)
   - Optional: description textarea, language dropdown, tags input
   - Submit button → POST /api/v1/rooms → redirect to room
   - Room type selector: card-based, with descriptions per type:
     - Public: "Anyone can discover and join"
     - Private: "Invite-only, not listed"
     - College: "College-verified members only" (disabled in Phase 1)
     - Challenge: "Timer + interview mode" (disabled in Phase 1)
     - Showcase: "Published tutorial" (disabled in Phase 1)

4. **RoomPage (the main view)**
   - VS Code-style layout:
     - **Top bar:** Room title, language selector, run button, room settings gear, spectator count, invite link (copy button), user avatar/menu
     - **Main area:** Monaco Editor with filename displayed above
     - **Right sidebar (resizable):** Chat panel
     - **Bottom panel (collapsible):** Execution output
   - Room state management: `useRoom` hook combining Yjs, chat, execution
   - Cursor decorations for each collaborator (colored cursors, names)
   - Spectator mode: editor read-only, delay indicator (animated ring/bar showing lag)

5. **Spectator view**
   - Same layout as collaborator but editor is read-only
   - Animated delay indicator (circular progress ring or horizontal bar counting down)
   - Text: "Live +7s" or "Delayed by 7 seconds"
   - Persistent "Sign up to edit" badge in toolbar
   - No run button (spectators can execute independently per D-17)

6. **Room settings panel**
   - Slide-out panel or modal accessible to owner only
   - Editable: title, description, tags, spectator delay slider (5-60s), is_live toggle
   - Member list with role badges, role change dropdowns, kick button
   - Line-range lock management UI (add/remove locks)
   - Danger zone: close room button

7. **Invite link flow**
   - Auto-generate invite on room creation
   - Copy button in top bar with brief toast "Link copied!"
   - Invite link format: `https://kodepad.app/join/:code`
   - Join page resolves invite code → redirect to room

8. **ProfilePage**
   - Display user info: avatar, username, email, display_name
   - Edit form: display_name, username
   - Account deletion with confirmation dialog
   - Data export button

9. **Loading, empty, error & edge case states**

   | Component | Loading | Empty | Error | Edge Case |
   |-----------|---------|-------|-------|-----------|
   | RoomPage | Skeleton editor + sidebar skeleton | N/A | "Room not found" / "Connection lost" with reconnect button | Room closed → read-only final state |
   | Chat | Spinner in sidebar | "No messages yet — start the conversation!" | "Chat unavailable" with retry | Super-long message (>2000 chars) |
   | Execution output | Pulse animation on output area | "Run your code to see output here" | Judge0 error / timeout / rate limit | Long-running execution (>30s) |
   | HomePage | Skeleton room cards | "No rooms yet — create one!" | "Couldn't load rooms" with retry | N/A |
   | CreateRoom | Submit button disabled + spinner | N/A | "Failed to create room" with form preservation | Language dropdown: 10+ options with search |
   | Profile | Skeleton form | N/A | "Failed to load profile" | Deleted account → 404 |
   | Editor | Loading overlay on mount | N/A | Unsaved changes warning on leave | Large file (>5000 lines) — only first 5000 loaded |
   | Spectator | Skeleton with delay indicator | N/A | "Room is offline" | Anonymous reconnection after tab refresh |

**Verification:**
- [ ] All pages render with correct loading, empty, error, and edge case states
- [ ] Navigation between pages works (React Router)
- [ ] Room view integrates editor + chat + execution + awareness
- [ ] Spectator view shows delayed content with indicator
- [ ] Responsive layout works on desktop (1920x1080) and tablet (1024x768)
- [ ] All interactive elements have hover and focus states
- [ ] Keyboard navigation works (Tab through controls)
- [ ] Accessible: ARIA labels on all interactive elements

---

## 3. Implementation Order & Parallelism

```
Week 1:    Plan 1.1 (Scaffold)
              │
Week 2:    Plan 1.2 (Auth) ─────────────────┐
              │                              │
Week 3:    Plan 1.3 (Rooms) ────────────┐    │
              │                         │    │
Week 4-5:  Plan 1.4 (CRDT) ────────┐    │    │
              │                    │    │    │
Week 5:    Plan 1.5 (Chat) ────┐   │    │    │
              │                │   │    │    │
Week 5:    Plan 1.6 (Judge0) ──┤   │    │    │
              │                │   │    │    │
Week 6-7:  Plan 1.8 (UI Shell & Integration)  │
              │                │              │
Week 7:    Plan 1.7 (Ghost Text) ─────────────┘
              │
Week 8-10: Testing, Polish, Bug Fixes
```

**Critical path:** 1.1 → 1.2 → 1.3 → 1.4 → 1.8
**Parallelizable:** 1.5 (Chat) + 1.6 (Judge0) after 1.3
**Depends on UI:** 1.7 (Ghost Text) after 1.8

### Recommended Implementation Strategy

Use **worktrees** (`use_worktrees: true` in config) for plans that can run in parallel:
- Worktree A: Critical path (1.1 → 1.2 → 1.3 → 1.4)
- Worktree B: Plan 1.5 (Chat) — starts after Plan 1.3
- Worktree C: Plan 1.6 (Judge0) — starts after Plan 1.1
- Merge worktrees into main branch as each plan completes

---

## 4. Verification & Testing Strategy

### Test Types

| Type | Tool | Target | Coverage |
|------|------|--------|----------|
| Unit | Vitest | Services, middleware, utilities | 80%+ on business logic |
| Integration | Vitest + Supertest | Route handlers, middleware | Key auth + room flows |
| E2E | Playwright | Full user flows (auth → create room → edit → execute) | Critical paths |
| Concurrent | Playwright | 3+ simultaneous Yjs editors | CRDT convergence |
| Security | Manual + automated | JWT validation, rate limiting, Judge0 isolation | ASVS Level 1 |

### Key Test Scenarios

1. **Auth flow:** Sign up → verify webhook → create room → see room in listing
2. **Collaborative edit:** 2 users edit same file → both see changes → cursors visible
3. **Spectator delay:** Open 2 tabs (collaborator + spectator) → spectator sees delayed state
4. **Code execution:** Write Python code → run → see output in bottom panel
5. **Chat:** Send message → appears for all → add emoji reaction → all see it
6. **Line locks:** Owner locks lines → collaborator cannot edit locked range
7. **Room management:** Owner kicks user → kicked user cannot rejoin
8. **Anonymous flow:** Open room in incognito → see delayed editor → cannot edit → see sign-up CTA
9. **CRDT persistence:** Edit code → refresh page → code restored from y-indexeddb
10. **Rate limiting:** Rapid-fire execution requests → 429 after limit

---

## 5. Security Considerations (ASVS Level 1)

| Area | Measure |
|------|---------|
| Clerk JWT | Verify with `clerkClient.verifyToken()`, reject expired/invalid |
| Webhook | Verify Clerk webhook signatures (Svix) |
| Room authz | All room mutations check ownership/role server-side |
| Judge0 isolation | Private Docker network, non-privileged, no exposed ports |
| Rate limiting | Redis token bucket on execution + AI endpoints |
| Input sanitization | Sanitize room name, chat content (no XSS via Monaco) |
| CORS | Restrict to known client origins |
| Yjs updates | Validate message size (max 5MB per Yjs update) |
| Anonymous IDs | UUID in localStorage, no PII attached |
| Data export | User downloads own data as JSON; no access to others' data |

---

## 6. Open Questions (Resolved)

These decisions were captured in the Phase 1 context discussion (01-CONTEXT.md) and are settled:

- ✅ **Spectator delay:** Server-side FIFO buffer, not timestamp-based
- ✅ **Spectator join:** Full state snapshot + buffer catch-up, not replay
- ✅ **Delay indicator:** Animated countdown-style, not static badge
- ✅ **Delay control:** Room owner only, set at creation + adjustable
- ✅ **Editor layout:** VS Code-style (editor + right sidebar + bottom panel)
- ✅ **Anonymous flow:** Gated by room type; public rooms allow spectating
- ✅ **Execution output:** Bottom panel, auto-open on run, replace only
- ✅ **Chat interactions:** Enter to send, Shift+Enter newline; quick-reaction emoji buttons
- ✅ **Ghost text:** Inline faded (Copilot-style), pause-based trigger, Tab to accept
- ✅ **Room creation:** Single-page form, title + type required, auto-redirect
- ✅ **Anonymous sign-up CTA:** Persistent subtle badge in toolbar

---

*Plan generated: 2026-07-10*
*Phase: 1 — Core Collaboration & Execution*
*Requirements covered: 47/47 ✓*
