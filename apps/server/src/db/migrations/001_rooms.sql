-- Kodepad Migration 001: Room System
-- Creates all room-related tables: rooms, room_members, room_invites, line_locks
-- and dependent chat tables: messages, message_reactions
--
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── Rooms ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS rooms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nanoid          TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  room_type       TEXT NOT NULL DEFAULT 'public'
                    CHECK (room_type IN ('public','private','college','challenge','showcase')),
  language        TEXT NOT NULL DEFAULT 'python',
  tags            TEXT[] NOT NULL DEFAULT '{}',
  is_live         BOOLEAN NOT NULL DEFAULT true,
  owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spectator_delay INTEGER NOT NULL DEFAULT 7
                    CHECK (spectator_delay >= 5 AND spectator_delay <= 60),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_rooms_nanoid ON rooms(nanoid);
CREATE INDEX IF NOT EXISTS idx_rooms_owner ON rooms(owner_id);
CREATE INDEX IF NOT EXISTS idx_rooms_live_public
  ON rooms(is_live, room_type)
  WHERE is_live = true AND room_type = 'public';

-- ─── Room Members ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS room_members (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id   UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'spectator'
              CHECK (role IN ('owner','collaborator','spectator','banned')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_room_members_room ON room_members(room_id);
CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members(user_id);

-- ─── Room Invites ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS room_invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  code       TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  max_uses   INTEGER NOT NULL DEFAULT 0,
  use_count  INTEGER NOT NULL DEFAULT 0,
  revoked    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_room_invites_code ON room_invites(code);

-- ─── Line Locks ────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS line_locks (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_line INTEGER NOT NULL,
  end_line   INTEGER NOT NULL,
  lock_type  TEXT NOT NULL DEFAULT 'soft'
               CHECK (lock_type IN ('hard', 'soft')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_valid_range CHECK (start_line <= end_line)
);

CREATE INDEX IF NOT EXISTS idx_line_locks_room ON line_locks(room_id);

-- ─── Messages (chat) ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_room_time
  ON messages(room_id, created_at DESC);

-- ─── Message Reactions ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  UNIQUE(message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_message_reactions_message ON message_reactions(message_id);

-- ─── Room Snapshots (Yjs persistence) ─────────────────────

CREATE TABLE IF NOT EXISTS room_snapshots (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ydoc_state  BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_room_snapshots_room_time
  ON room_snapshots(room_id, created_at DESC);
