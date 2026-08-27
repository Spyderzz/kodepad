-- Kodepad Migration 007: Execution Logs & Profile Extensions
-- Creates execution_logs for profile stats plus user profile columns.
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── Execution Logs ──────────────────────────────────────────────
-- Records every completed code execution for profile stats
-- (PROFILE-01 "Executions run" stat). Written from GET /execute/:token.

CREATE TABLE IF NOT EXISTS execution_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id         UUID REFERENCES rooms(id) ON DELETE SET NULL,
  language        TEXT NOT NULL,
  code            TEXT NOT NULL,
  stdout          TEXT,
  stderr          TEXT,
  exit_code       INT,
  cpu_time_ms     INT,
  memory_kb       INT,
  status          TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_execution_logs_user_time
  ON execution_logs(user_id, created_at DESC);

-- ─── User Profile Extensions ────────────────────────────────────

ALTER TABLE users ADD COLUMN IF NOT EXISTS bio          TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_slug  TEXT UNIQUE;  -- @username public slug
ALTER TABLE users ADD COLUMN IF NOT EXISTS skills        TEXT[] DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_url    TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS twitter_url   TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS website_url   TEXT DEFAULT '';

-- ─── CP Account Links ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS user_cp_accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform        TEXT NOT NULL CHECK (platform IN ('codeforces', 'leetcode', 'codechef')),
  handle          TEXT NOT NULL,
  rating          INT,
  max_rating      INT,
  solved_count    INT,
  last_synced_at  TIMESTAMPTZ,
  verified        BOOLEAN NOT NULL DEFAULT false,
  UNIQUE(user_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_cp_accounts_user ON user_cp_accounts(user_id);

-- ─── Portfolio Items (max 5 per user) ──────────────────────────

CREATE TABLE IF NOT EXISTS portfolio_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type            TEXT NOT NULL CHECK (type IN ('room', 'repo', 'external')),
  title           TEXT NOT NULL,
  description     TEXT DEFAULT '',
  url             TEXT NOT NULL,
  thumbnail_url   TEXT,
  position        INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_portfolio_user ON portfolio_items(user_id);