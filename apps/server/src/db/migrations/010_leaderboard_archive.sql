-- Kodepad Migration 010: College Leaderboard Archive
-- Stores historical weekly leaderboard snapshots for long-term analytics.
-- The Redis leaderboard has a 90-day TTL; this table provides permanent storage.
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── College Leaderboard Archive ─────────────────────────────────
-- One row per (college, week, user). Week format: 'YYYY-WW' (ISO week).
CREATE TABLE IF NOT EXISTS college_leaderboard_archive (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  week            TEXT NOT NULL,          -- e.g. '2026-32'
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank            INT NOT NULL,
  score           INT NOT NULL,
  room_create     INT NOT NULL DEFAULT 0,
  contribution_approved INT NOT NULL DEFAULT 0,
  execution_run   INT NOT NULL DEFAULT 0,
  room_join       INT NOT NULL DEFAULT 0,
  archived_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(college_id, week, user_id)
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_archive_college_week
  ON college_leaderboard_archive(college_id, week);

CREATE INDEX IF NOT EXISTS idx_leaderboard_archive_user
  ON college_leaderboard_archive(user_id, week);

-- ─── Archive Job Metadata ───────────────────────────────────────
-- Tracks which (college, week) combos have been archived to avoid duplicates.
CREATE TABLE IF NOT EXISTS leaderboard_archive_job (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  week            TEXT NOT NULL,          -- 'YYYY-WW'
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'completed', 'failed')),
  source          TEXT NOT NULL DEFAULT 'redis' -- 'redis' or 'manual'
                    CHECK (source IN ('redis', 'manual')),
  archived_count  INT NOT NULL DEFAULT 0,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ,
  UNIQUE(college_id, week)
);

CREATE INDEX IF NOT EXISTS idx_archive_job_status
  ON leaderboard_archive_job(status, created_at);