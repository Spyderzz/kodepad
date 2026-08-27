-- Kodepad Migration 008: AI Usage Logs + User Tier
-- Creates ai_usage_logs for AI transparency reports + user tier for Pro gating
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── User Tier (Pro gating for AI-09, Phase 4 upgrade flow) ──────

ALTER TABLE users ADD COLUMN IF NOT EXISTS tier TEXT NOT NULL DEFAULT 'free'
  CHECK (tier IN ('free', 'pro'));

-- ─── AI Usage Logs ──────────────────────────────────────────────
-- Records every AI feature usage per session for transparency reports

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id         UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id),
  feature         TEXT NOT NULL CHECK (feature IN ('ghost_text', 'explain', 'fix', 'test', 'implement')),
  language        TEXT NOT NULL DEFAULT 'plaintext',
  tokens_used     INT NOT NULL DEFAULT 0,
  accepted        BOOLEAN,                    -- NULL = unknown, true = accepted, false = dismissed
  context_info    JSONB,                      -- {char_count?, error_message?, code_hash?}
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_room ON ai_usage_logs(room_id);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user ON ai_usage_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage_logs(created_at);