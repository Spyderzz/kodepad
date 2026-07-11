-- Kodepad Migration 002: Contribution Flow
-- Creates tables for contribution requests, contributor stats,
-- and adds contribution_threshold to rooms

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS contribution_threshold INTEGER NOT NULL DEFAULT 3;

-- ─── Contribution Requests ──────────────────────────────

CREATE TABLE IF NOT EXISTS contribution_requests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id         UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  requester_id    UUID NOT NULL REFERENCES users(id),
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'merged')),
  message         TEXT NOT NULL DEFAULT '',
  shadow_redis_key TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  decided_at      TIMESTAMPTZ,
  decided_by      UUID REFERENCES users(id),
  merged_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_contrib_room_status ON contribution_requests(room_id, status);
CREATE INDEX IF NOT EXISTS idx_contrib_requester ON contribution_requests(requester_id);

-- ─── Contributor Stats ─────────────────────────────────

CREATE TABLE IF NOT EXISTS contributor_stats (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id         UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id),
  approved_count  INTEGER NOT NULL DEFAULT 0,
  rejected_count  INTEGER NOT NULL DEFAULT 0,
  UNIQUE(room_id, user_id)
);

-- ─── File Metadata (VFS) ───────────────────────────────

CREATE TABLE IF NOT EXISTS file_metadata (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  language    TEXT NOT NULL DEFAULT 'plaintext',
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, path)
);

CREATE INDEX IF NOT EXISTS idx_file_metadata_room ON file_metadata(room_id);
