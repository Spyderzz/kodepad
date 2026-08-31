-- Kodepad Migration 012: Atomic OTP attempt accounting
--
-- Confirming a code used to read `attempts`, compare, then write `attempts + 1`
-- from the application. Two requests arriving together both read the same value
-- and both write the same increment, so the five-attempt cap counted rounds of
-- guessing rather than guesses — parallel requests brought a six-digit code well
-- inside reach.
--
-- PostgREST cannot express `attempts = attempts + 1` in an update body, so the
-- increment lives here. A single UPDATE takes a row lock, which makes concurrent
-- callers serialize and each receive a distinct attempt number.

CREATE OR REPLACE FUNCTION consume_otp_attempt(p_code_id UUID)
RETURNS INTEGER
LANGUAGE sql
AS $$
  UPDATE verification_codes
     SET attempts = attempts + 1
   WHERE id = p_code_id
     -- An already-verified code consumes nothing: the caller gets NULL and
     -- treats it as spent.
     AND verified_at IS NULL
  RETURNING attempts;
$$;

-- Only the server ever calls this. Leaving the default PUBLIC grant in place
-- would let any PostgREST caller burn another account's attempts if they ever
-- learned a code id.
REVOKE EXECUTE ON FUNCTION consume_otp_attempt(UUID) FROM PUBLIC;

DO $$
BEGIN
  -- Supabase's PostgREST roles. Guarded so the migration still runs against a
  -- plain Postgres instance (local Docker, CI) where they do not exist.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION consume_otp_attempt(UUID) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION consume_otp_attempt(UUID) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION consume_otp_attempt(UUID) TO service_role;
  END IF;
END
$$;

-- The confirm path looks up the newest unverified code for an address on every
-- attempt; the existing (email, code) index does not serve it.
CREATE INDEX IF NOT EXISTS idx_vc_email_created
  ON verification_codes(email, created_at DESC)
  WHERE verified_at IS NULL;
