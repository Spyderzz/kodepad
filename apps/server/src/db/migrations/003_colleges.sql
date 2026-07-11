-- Kodepad Migration 003: College Verification
-- Student-initiated .edu email verification via Resend OTP
-- Institution registration deferred to Phase 3

-- ─── Colleges Registry ─────────────────────────────────

CREATE TABLE IF NOT EXISTS colleges (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  domain          TEXT NOT NULL UNIQUE,
  logo_url        TEXT,
  student_count   INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'active', 'rejected')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_colleges_domain ON colleges(domain);
CREATE INDEX IF NOT EXISTS idx_colleges_status ON colleges(status);

-- ─── Verification Codes (OTP) ─────────────────────────

CREATE TABLE IF NOT EXISTS verification_codes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL,
  code          TEXT NOT NULL,
  college_id    UUID REFERENCES colleges(id),
  attempts      INTEGER NOT NULL DEFAULT 0,
  expires_at    TIMESTAMPTZ NOT NULL,
  verified_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vc_email_code ON verification_codes(email, code);

-- ─── College-enrollments ─────────────────────────────

CREATE TABLE IF NOT EXISTS college_members (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id      UUID NOT NULL REFERENCES colleges(id),
  user_id         UUID NOT NULL REFERENCES users(id),
  verified_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(college_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_cm_college ON college_members(college_id);
CREATE INDEX IF NOT EXISTS idx_cm_user ON college_members(user_id);

-- ─── Add college_verified_at to users ─────────────────

ALTER TABLE users ADD COLUMN IF NOT EXISTS college_verified_at TIMESTAMPTZ;
