// ============================================================
// Kodepad — Supabase Schema Reference (Phase 1.3)
//
// This file serves as the authoritative TypeScript representation
// of the Supabase PostgreSQL schema. Run the SQL in a migration
// to create the tables.
//
// Migration SQL:
// apps/server/src/db/migrations/001_rooms.sql
// ============================================================

/**
 * ─── rooms ─────────────────────────────────────────────────
 *
 * ```sql
 * CREATE TABLE rooms (
 *   id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   nanoid         TEXT NOT NULL UNIQUE,
 *   title          TEXT NOT NULL DEFAULT 'Untitled Room',
 *   description    TEXT NOT NULL DEFAULT '',
 *   room_type      TEXT NOT NULL DEFAULT 'public'
 *                    CHECK (room_type IN ('public','private','college','challenge','showcase')),
 *   language       TEXT NOT NULL DEFAULT 'python',
 *   tags           TEXT[] NOT NULL DEFAULT '{}',
 *   is_live        BOOLEAN NOT NULL DEFAULT true,
 *   owner_id       UUID NOT NULL REFERENCES users(id),
 *   spectator_delay INTEGER NOT NULL DEFAULT 0,
 *   created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
 *   closed_at      TIMESTAMPTZ
 * );
 *
 * CREATE INDEX idx_rooms_nanoid ON rooms(nanoid);
 * CREATE INDEX idx_rooms_owner  ON rooms(owner_id);
 * CREATE INDEX idx_rooms_live_public ON rooms(is_live, room_type)
 *   WHERE is_live = true AND room_type = 'public';
 * ```
 */
export interface RoomRow {
  id: string;
  nanoid: string;
  title: string;
  description: string;
  room_type: 'public' | 'private' | 'college' | 'challenge' | 'showcase';
  language: string;
  tags: string[];
  is_live: boolean;
  owner_id: string;
  spectator_delay: number;
  created_at: string;
  closed_at: string | null;
}

/**
 * ─── room_members ──────────────────────────────────────────
 *
 * ```sql
 * CREATE TABLE room_members (
 *   id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   room_id   UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 *   user_id   UUID NOT NULL REFERENCES users(id),
 *   role      TEXT NOT NULL DEFAULT 'spectator'
 *               CHECK (role IN ('owner','collaborator','spectator','banned')),
 *   joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 *   UNIQUE(room_id, user_id)
 * );
 *
 * CREATE INDEX idx_rm_room ON room_members(room_id);
 * CREATE INDEX idx_rm_user ON room_members(user_id);
 * ```
 */
export interface RoomMemberRow {
  id: string;
  room_id: string;
  user_id: string;
  role: 'owner' | 'collaborator' | 'spectator' | 'banned';
  joined_at: string;
}

/**
 * ─── room_invites ─────────────────────────────────────────
 *
 * ```sql
 * CREATE TABLE room_invites (
 *   id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 *   code       TEXT NOT NULL UNIQUE,
 *   created_by UUID NOT NULL REFERENCES users(id),
 *   expires_at TIMESTAMPTZ NOT NULL,
 *   max_uses   INTEGER NOT NULL DEFAULT 0,
 *   use_count  INTEGER NOT NULL DEFAULT 0,
 *   revoked    BOOLEAN NOT NULL DEFAULT false,
 *   created_at TIMESTAMPTZ NOT NULL DEFAULT now()
 * );
 *
 * CREATE INDEX idx_invites_code ON room_invites(code);
 * ```
 */
export interface RoomInviteRow {
  id: string;
  room_id: string;
  code: string;
  created_by: string;
  expires_at: string;
  max_uses: number;
  use_count: number;
  revoked: boolean;
  created_at: string;
}

/**
 * ─── line_locks ────────────────────────────────────────────
 *
 * ```sql
 * CREATE TABLE line_locks (
 *   id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 *   room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 *   user_id    UUID NOT NULL REFERENCES users(id),
 *   start_line INTEGER NOT NULL,
 *   end_line   INTEGER NOT NULL,
 *   lock_type  TEXT NOT NULL DEFAULT 'soft'
 *                CHECK (lock_type IN ('hard', 'soft')),
 *   created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 *   CHECK (start_line <= end_line)
 * );
 *
 * CREATE INDEX idx_locks_room ON line_locks(room_id);
 * ```
 */
export interface LineLockRow {
  id: string;
  room_id: string;
  user_id: string;
  start_line: number;
  end_line: number;
  lock_type: 'hard' | 'soft';
  created_at: string;
}

// ─── Helper query shapes returned by Supabase joins ──────────

export interface RoomWithMembersCount extends RoomRow {
  room_members: Array<{ count: number }>;
}

export interface RoomMemberWithUser extends RoomMemberRow {
  users: {
    id: string;
    username: string | null;
    display_name: string | null;
    avatar_url: string | null;
  } | null;
}

// ─── Contribution tables ──────────────────────────────────

export interface ContributionRequestRow {
  id: string;
  room_id: string;
  requester_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'merged';
  message: string;
  shadow_redis_key: string | null;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decided_by: string | null;
  merged_at: string | null;
}

export interface ContributorStatsRow {
  id: string;
  room_id: string;
  user_id: string;
  approved_count: number;
  rejected_count: number;
}

// ─── VFS ──────────────────────────────────────────────────

export interface FileMetadataRow {
  id: string;
  room_id: string;
  path: string;
  language: string;
  created_by: string | null;
  created_at: string;
}

// ─── Colleges & Verification ─────────────────────────────

export interface College {
  id: string;
  name: string;
  domain: string;
  logo_url: string | null;
  student_count: number;
  status: 'pending' | 'active' | 'rejected';
  created_at: string;
}

export interface VerificationCodeRow {
  id: string;
  email: string;
  code: string;
  college_id: string | null;
  attempts: number;
  expires_at: string;
  verified_at: string | null;
  created_at: string;
}

export interface CollegeMemberRow {
  id: string;
  college_id: string;
  user_id: string;
  verified_at: string;
}

// ─── Session Recording ──────────────────────────────────────────

export interface RecordingSegmentRow {
  id: string;
  room_id: string;
  segment_index: number;
  start_timestamp: string;
  end_timestamp: string;
  spaces_object_key: string;
  update_count: number;
  compressed_size_bytes: number;
  created_at: string;
}

// ─── College Community ──────────────────────────────────────────

export interface CollegeEventRow {
  id: string;
  college_id: string;
  title: string;
  description: string;
  event_type: 'workshop' | 'challenge' | 'hackathon';
  starts_at: string;
  ends_at: string;
  capacity: number | null;
  room_nanoid: string | null;
  created_by: string;
  created_at: string;
}

export interface EventRegistrationRow {
  id: string;
  event_id: string;
  user_id: string;
  registered_at: string;
}

export interface CollegeAdminRow {
  id: string;
  college_id: string;
  user_id: string;
  created_at: string;
}
