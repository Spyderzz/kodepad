-- Kodepad Migration 005: Session Recording & Replay
-- Creates recording_segments table for indexing session recordings
-- stored in DigitalOcean Spaces.
--
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── Recording Segments Index ────────────────────────────────

CREATE TABLE IF NOT EXISTS recording_segments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id             UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  segment_index       INT NOT NULL,
  start_timestamp     TIMESTAMPTZ NOT NULL,
  end_timestamp       TIMESTAMPTZ NOT NULL,
  spaces_object_key   TEXT NOT NULL,
  update_count        INT NOT NULL,
  compressed_size_bytes INT NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, segment_index)
);

CREATE INDEX IF NOT EXISTS idx_recording_segments_room_time
  ON recording_segments(room_id, start_timestamp);
