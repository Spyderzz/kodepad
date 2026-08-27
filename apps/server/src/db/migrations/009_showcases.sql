-- Kodepad Migration 009: Showcase Mode
-- Published recordings as tutorials with step annotations
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── Published Showcases ──────────────────────────────────────
-- One showcase per room (enforced by UNIQUE(room_id))

CREATE TABLE IF NOT EXISTS showcases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_by UUID NOT NULL REFERENCES users(id),
  is_published BOOLEAN NOT NULL DEFAULT false,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_showcases_slug ON showcases(slug);
CREATE INDEX IF NOT EXISTS idx_showcases_room ON showcases(room_id);

-- ─── Showcase Annotations (step markers on the timeline) ────────
-- Tied to recording segments for precise seeking

CREATE TABLE IF NOT EXISTS showcase_annotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  showcase_id UUID NOT NULL REFERENCES showcases(id) ON DELETE CASCADE,
  segment_index INT NOT NULL,
  timestamp_offset_ms BIGINT NOT NULL, -- ms from recording start
  label TEXT NOT NULL,
  markdown TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_showcase_annotations_showcase ON showcase_annotations(showcase_id);