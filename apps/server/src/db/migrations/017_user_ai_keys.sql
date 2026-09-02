-- Migration 017: BYO AI Keys Storage (Encrypted at Rest)

CREATE TABLE IF NOT EXISTS user_ai_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'gemini')),
  encrypted_key TEXT NOT NULL,       -- Base64 JSON: { iv, authTag, ciphertext }
  key_hint TEXT NOT NULL,            -- e.g. "sk-...a1b2" for UI display
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_provider UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_user_ai_keys_user_id ON user_ai_keys(user_id);

-- Enable RLS and add service_role_all policy (matches Migration 016 pattern)
ALTER TABLE user_ai_keys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_all ON user_ai_keys;
CREATE POLICY service_role_all ON user_ai_keys FOR ALL TO service_role USING (true) WITH CHECK (true);
