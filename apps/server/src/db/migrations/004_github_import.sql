-- Kodepad Migration 004: GitHub Import
-- Adds GitHub columns to rooms and creates token storage table.

-- ─── GitHub columns on rooms ─────────────────────────────

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS github_repo_url TEXT;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS github_repo_branch TEXT DEFAULT 'main';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS github_repo_sha TEXT;

-- ─── GitHub Tokens (encrypted) ──────────────────────────

CREATE TABLE IF NOT EXISTS github_tokens (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_token  TEXT NOT NULL,
  scope         TEXT NOT NULL DEFAULT 'public_repo',
  key_version   INTEGER NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_github_tokens_user ON github_tokens(user_id);
