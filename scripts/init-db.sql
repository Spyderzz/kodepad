-- Kodepad Phase 1 — Database Initialization
-- Run automatically by PostgreSQL on first container start

-- ─── Extensions ─────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─── Users (synced from Clerk webhook) ──────────────────

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_id      TEXT UNIQUE NOT NULL,
  email         TEXT,
  username      TEXT UNIQUE,
  display_name  TEXT,
  avatar_url    TEXT,
  created_at    TIMESTAMPTZ DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_users_clerk_id ON users(clerk_id);

-- ─── Rooms ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS rooms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nanoid          TEXT UNIQUE NOT NULL,
  title           TEXT NOT NULL,
  description     TEXT DEFAULT '',
  room_type       TEXT NOT NULL CHECK (room_type IN ('public', 'private', 'college', 'challenge', 'showcase')),
  language        TEXT DEFAULT 'javascript',
  tags            TEXT[] DEFAULT '{}',
  is_live         BOOLEAN DEFAULT true,
  owner_id        UUID REFERENCES users(id) ON DELETE CASCADE,
  spectator_delay INTEGER DEFAULT 7 CHECK (spectator_delay >= 5 AND spectator_delay <= 60),
  created_at      TIMESTAMPTZ DEFAULT now(),
  closed_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_rooms_nanoid ON rooms(nanoid);
CREATE INDEX IF NOT EXISTS idx_rooms_owner ON rooms(owner_id);
CREATE INDEX IF NOT EXISTS idx_rooms_live ON rooms(is_live) WHERE is_live = true;

-- ─── Room Members ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS room_members (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id   UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id   UUID REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('owner', 'collaborator', 'spectator', 'banned')),
  joined_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_members_room ON room_members(room_id);
CREATE INDEX IF NOT EXISTS idx_members_user ON room_members(user_id);

-- ─── Room Invites ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS room_invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  code       TEXT UNIQUE NOT NULL,
  created_by UUID REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  max_uses   INTEGER DEFAULT 0,
  use_count  INTEGER DEFAULT 0,
  revoked    BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invites_code ON room_invites(code);

-- ─── Line Locks ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS line_locks (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  start_line INTEGER NOT NULL,
  end_line   INTEGER NOT NULL,
  lock_type  TEXT NOT NULL CHECK (lock_type IN ('hard', 'soft')),
  created_at TIMESTAMPTZ DEFAULT now(),
  CHECK (start_line <= end_line)
);

CREATE INDEX IF NOT EXISTS idx_locks_room ON line_locks(room_id);

-- ─── Chat Messages ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_room_time ON messages(room_id, created_at DESC);

-- ─── Message Reactions ─────────────────────────────────

CREATE TABLE IF NOT EXISTS message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  UNIQUE(message_id, user_id, emoji)
);

-- ─── Yjs Room Snapshots ───────────────────────────────

CREATE TABLE IF NOT EXISTS room_snapshots (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     UUID REFERENCES rooms(id) ON DELETE CASCADE,
  ydoc_state  BYTEA NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_snapshots_room ON room_snapshots(room_id, created_at DESC);

-- ─── Room Activity (for trending/duration tracking) ────

CREATE TABLE IF NOT EXISTS room_activity (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  metadata   JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_room_time ON room_activity(room_id, created_at DESC);
