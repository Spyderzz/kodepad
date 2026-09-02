-- Migration 016: Comprehensive Indexing, FK Optimization, Dead Table Cleanup, and RLS Hardening

-- ============================================================================
-- 1. Dead Table Removal
-- ============================================================================
DROP TABLE IF EXISTS room_activity CASCADE;
DROP TABLE IF EXISTS line_locks CASCADE;

-- ============================================================================
-- 2. Foreign Key Indexes (Eliminate unindexed FK sequential scans)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_room_invites_created_by ON room_invites(created_by);
CREATE INDEX IF NOT EXISTS idx_message_reactions_user ON message_reactions(user_id);
CREATE INDEX IF NOT EXISTS idx_contrib_decided_by ON contribution_requests(decided_by);
CREATE INDEX IF NOT EXISTS idx_contributor_stats_user ON contributor_stats(user_id);
CREATE INDEX IF NOT EXISTS idx_file_metadata_created_by ON file_metadata(created_by);
CREATE INDEX IF NOT EXISTS idx_colleges_admin ON colleges(admin_id);
CREATE INDEX IF NOT EXISTS idx_verification_codes_college ON verification_codes(college_id);
CREATE INDEX IF NOT EXISTS idx_college_events_created_by ON college_events(created_by);
CREATE INDEX IF NOT EXISTS idx_execution_logs_room ON execution_logs(room_id);
CREATE INDEX IF NOT EXISTS idx_showcases_created_by ON showcases(created_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_challenge_submissions_question ON challenge_submissions(question_id);
CREATE INDEX IF NOT EXISTS idx_recording_segments_room_idx ON recording_segments(room_id, segment_index ASC);

-- ============================================================================
-- 3. High-Frequency Query & Partial Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_users_profile_slug ON users(profile_slug) WHERE profile_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_room_members_user_role ON room_members(user_id, role);
CREATE INDEX IF NOT EXISTS idx_active_verification_codes ON verification_codes(email, code, expires_at) WHERE verified_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_challenge_sessions_active ON challenge_sessions(room_id, user_id) WHERE is_active = true;

-- ============================================================================
-- 4. Row Level Security (RLS) Policy Setup
-- ============================================================================
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
          AND table_name NOT IN ('_migrations')
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS service_role_all ON %I;', tbl);
        EXECUTE format('CREATE POLICY service_role_all ON %I FOR ALL TO service_role USING (true) WITH CHECK (true);', tbl);
    END LOOP;
END $$;
