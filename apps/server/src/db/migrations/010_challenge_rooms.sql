-- Kodepad Migration 010: Challenge Rooms
-- Question bank, candidate sessions, submissions + room challenge columns.
-- Safe for repeated runs (idempotent via IF NOT EXISTS).

-- ─── Challenge questions bank (per room) ─────────────────────────
CREATE TABLE IF NOT EXISTS challenge_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  question_index INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,       -- Markdown challenge statement
  starter_code TEXT DEFAULT '',    -- Starter code template
  test_cases JSONB DEFAULT '[]',   -- [{input, expected_output, hidden}]
  time_limit_seconds INT,           -- Per-question time limit (null = room-level timer)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(room_id, question_index)
);

CREATE INDEX IF NOT EXISTS idx_challenge_questions_room
  ON challenge_questions(room_id, question_index);

-- ─── Candidate session ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS challenge_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  current_question_index INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE(room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_challenge_sessions_room ON challenge_sessions(room_id);

-- ─── Candidate submissions (per question) ───────────────────────
CREATE TABLE IF NOT EXISTS challenge_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES challenge_sessions(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES challenge_questions(id),
  code TEXT NOT NULL,
  passed_tests INT NOT NULL DEFAULT 0,
  total_tests INT NOT NULL DEFAULT 0,
  execution_time_ms INT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_challenge_submissions_session ON challenge_submissions(session_id);

-- ─── Extend rooms table for challenge mode ──────────────────────
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS challenge_timer_end TIMESTAMPTZ;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS challenge_started_at TIMESTAMPTZ;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS challenge_status TEXT
  CHECK (challenge_status IN ('pending', 'active', 'completed')) DEFAULT 'pending';