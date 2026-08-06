-- Kodepad Migration 006: College Community (Leaderboards & Events)
-- Creates tables for college weekly leaderboards and events management
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── College Events ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS college_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  event_type      TEXT NOT NULL CHECK (event_type IN ('workshop', 'challenge', 'hackathon')),
  starts_at       TIMESTAMPTZ NOT NULL,
  ends_at         TIMESTAMPTZ NOT NULL,
  capacity        INT,
  room_nanoid     TEXT, -- linked challenge/showcase room nanoid
  created_by      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_college_events_college ON college_events(college_id);
CREATE INDEX IF NOT EXISTS idx_college_events_time ON college_events(starts_at, ends_at);

-- ─── Event Registrations ─────────────────────────────────────

CREATE TABLE IF NOT EXISTS event_registrations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id        UUID NOT NULL REFERENCES college_events(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  registered_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_event_registrations_event ON event_registrations(event_id);
CREATE INDEX IF NOT EXISTS idx_event_registrations_user ON event_registrations(user_id);

-- ─── College Admins ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS college_admins (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(college_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_college_admins_college ON college_admins(college_id);
CREATE INDEX IF NOT EXISTS idx_college_admins_user ON college_admins(user_id);

-- ─── Add admin_id to colleges for reference (optional, but useful) ────
-- The admins table is the source of truth; this is a denormalized helper

ALTER TABLE colleges ADD COLUMN IF NOT EXISTS admin_id UUID REFERENCES users(id);