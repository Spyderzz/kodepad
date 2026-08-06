// ============================================================
// Kodepad — Shared Types (Phase 1: Core Collaboration & Execution)
// ============================================================

// ─── User & Auth ─────────────────────────────────────────────

export interface User {
  id: string;
  clerk_id: string;
  email: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface UserProfileUpdate {
  display_name?: string;
  username?: string;
  avatar_url?: string;
}

export interface UserClaims {
  sub: string;   // Clerk user ID
  email: string;
}

// ─── Rooms ───────────────────────────────────────────────────

export type RoomType = 'public' | 'private' | 'college' | 'challenge' | 'showcase';

export interface Room {
  id: string;
  nanoid: string;
  title: string;
  description: string;
  room_type: RoomType;
  language: string;
  tags: string[];
  is_live: boolean;
  owner_id: string;
  spectator_delay: number;
  created_at: string;
  closed_at: string | null;
}

export interface RoomCreateRequest {
  title: string;
  room_type: RoomType;
  description?: string;
  language?: string;
  tags?: string[];
}

export interface RoomUpdateRequest {
  title?: string;
  description?: string;
  tags?: string[];
  is_live?: boolean;
  room_type?: RoomType;
  language?: string;
  spectator_delay?: number;
}

export interface RoomWithMeta extends Room {
  member_count: number;
  owner: Pick<User, 'id' | 'username' | 'display_name' | 'avatar_url'>;
}

// ─── Room Members ────────────────────────────────────────────

export type MemberRole = 'owner' | 'collaborator' | 'spectator' | 'banned';

export interface RoomMember {
  id: string;
  room_id: string;
  user_id: string;
  role: MemberRole;
  joined_at: string;
}

export interface RoomMemberWithUser extends RoomMember {
  user: Pick<User, 'id' | 'username' | 'display_name' | 'avatar_url'>;
}

export interface RoleChangeRequest {
  user_id: string;
  role: Exclude<MemberRole, 'owner'>;
}

// ─── Invites ─────────────────────────────────────────────────

export interface RoomInvite {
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

export interface InviteCreateRequest {
  expires_in_days?: number;   // default 7
  max_uses?: number;          // 0 = unlimited
}

export interface InviteInfo extends RoomInvite {
  room: Pick<Room, 'title' | 'nanoid'>;
}

// ─── Line Locks ──────────────────────────────────────────────

export type LockType = 'hard' | 'soft';

export interface LineLock {
  id: string;
  room_id: string;
  user_id: string;
  start_line: number;
  end_line: number;
  lock_type: LockType;
  created_at: string;
}

export interface LineLockCreateRequest {
  user_id: string;
  start_line: number;
  end_line: number;
  lock_type: LockType;
}

export interface LineLockWithUser extends LineLock {
  user: Pick<User, 'id' | 'username' | 'display_name'>;
}

// ─── Chat ────────────────────────────────────────────────────

export interface ChatMessage {
  id: string;
  room_id: string;
  user_id: string | null;
  content: string;
  created_at: string;
}

export interface ChatMessageWithUser extends ChatMessage {
  user: Pick<User, 'id' | 'username' | 'display_name' | 'avatar_url'> | null;
  reactions: MessageReaction[];
}

export interface MessageReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
}

export interface ChatSendPayload {
  room_id: string;
  content: string;
}

export interface ChatReactionPayload {
  message_id: string;
  emoji: string;
}

// ─── Code Execution ──────────────────────────────────────────

export type SupportedLanguage =
  | 'python'
  | 'cpp'
  | 'java'
  | 'javascript'
  | 'typescript'
  | 'go'
  | 'rust'
  | 'ruby'
  | 'php'
  | 'csharp';

export const LANGUAGE_DISPLAY_NAMES: Record<SupportedLanguage, string> = {
  python: 'Python 3.12',
  cpp: 'C++ 20',
  java: 'Java 21',
  javascript: 'JavaScript (Node.js 22)',
  typescript: 'TypeScript 5.7',
  go: 'Go 1.22',
  rust: 'Rust 1.78',
  ruby: 'Ruby 3.3',
  php: 'PHP 8.3',
  csharp: 'C# 12',
};

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  'python', 'cpp', 'java', 'javascript', 'typescript',
  'go', 'rust', 'ruby', 'php', 'csharp',
];

export const JUDGE0_LANGUAGE_IDS: Record<SupportedLanguage, number> = {
  python: 71,
  cpp: 54,
  java: 62,
  javascript: 93,
  typescript: 94,
  go: 60,
  rust: 73,
  ruby: 72,
  php: 68,
  csharp: 51,
};

export interface ExecutionRequest {
  language: SupportedLanguage;
  code: string;
  stdin?: string;
  room_nanoid?: string;
}

export interface ExecutionResult {
  stdout: string | null;
  stderr: string | null;
  exit_code: number | null;
  time: string | null;      // CPU time (seconds)
  memory: number | null;    // Memory used (KB)
  status: string;
  token: string;
}

export interface ExecutionStatus {
  token: string;
  status: 'processing' | 'completed' | 'error';
  result?: ExecutionResult;
}

// ─── AI ──────────────────────────────────────────────────────

export interface GhostTextRequest {
  context_before: string;
  context_after: string;
  language: string;
  cursor_line: number;
  cursor_column: number;
}

export interface GhostTextResponse {
  completion: string;
  cached: boolean;
}

// ─── WebSocket Messages ─────────────────────────────────────

export type WSMessageType =
  | 'chat:message'
  | 'chat:reaction'
  | 'awareness:update'
  | 'room:user_joined'
  | 'room:user_left'
  | 'room:role_changed'
  | 'room:lock_updated'
  | 'room:spectator_delay_changed'
  | 'contribution:requested'
  | 'contribution:approved'
  | 'contribution:rejected'
  | 'contribution:merged'
  | 'error';

export interface WSMessage<T = unknown> {
  type: WSMessageType;
  payload: T;
  timestamp: string;
}

export interface ChatWSMessage {
  message: ChatMessageWithUser;
}

export interface ChatReactionWSMessage {
  message_id: string;
  emoji: string;
  user_id: string;
  action: 'add' | 'remove';
}

export interface UserPresenceEvent {
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: MemberRole;
}

// ─── API Responses ───────────────────────────────────────────

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiError;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    total: number;
    offset: number;
    limit: number;
  };
}

// ─── Clerk Webhooks ─────────────────────────────────────────

export interface ClerkWebhookEvent {
  data: {
    id: string;
    email_addresses: Array<{ email_address: string }>;
    username?: string;
    first_name?: string;
    last_name?: string;
    image_url?: string;
    created_at: number;
  };
  object: 'event';
  type: 'user.created' | 'user.updated' | 'user.deleted';
}

// ─── Yjs / Collaboration ────────────────────────────────────

export interface AwarenessState {
  user_id: string;
  username: string;
  display_name: string;
  color: string;
  cursor: CursorState | null;
}

export interface CursorState {
  line: number;
  column: number;
  selection: SelectionRange | null;
}

export interface SelectionRange {
  start_line: number;
  start_column: number;
  end_line: number;
  end_column: number;
}

// ─── Spectator Delay ─────────────────────────────────────────

export interface SpectatorState {
  delay_seconds: number;
  is_live: boolean;
  remaining_ms: number;      // ms until spectator catches up
  total_delay_ms: number;
}

// ─── Contributions ──────────────────────────────────────────

export type ContributionStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'merged';

export interface ContributionRequest {
  id: string;
  room_id: string;
  requester_id: string;
  status: ContributionStatus;
  message: string;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decided_by: string | null;
  merged_at: string | null;
}

export interface ContributionRequestWithUser extends ContributionRequest {
  requester: Pick<User, 'id' | 'username' | 'display_name' | 'avatar_url'>;
}

export interface ContributionCreateRequest {
  message?: string;
}

export interface ContributorStats {
  id: string;
  room_id: string;
  user_id: string;
  approved_count: number;
  rejected_count: number;
}

export interface ContributionDiff {
  main_state_base64: string;
  shadow_state_base64: string;
}

export interface WSContributionEvent {
  type: 'contribution:requested' | 'contribution:approved' | 'contribution:rejected' | 'contribution:merged';
  payload: {
    request_id: string;
    room_nanoid: string;
    requester_id: string;
    requester_name: string;
    status: ContributionStatus;
    message?: string;
  };
}

// ─── VFS (Virtual File System) ─────────────────────────────

export interface VfsFile {
  id: string;
  room_id: string;
  path: string;
  language: string;
  created_by: string | null;
  created_at: string;
}

export interface CreateFileRequest {
  path: string;
  language?: string;
}

// ─── College Verification ───────────────────────────────

export interface College {
  id: string;
  name: string;
  domain: string;
  logo_url: string | null;
  student_count: number;
  status: 'pending' | 'active' | 'rejected';
  created_at: string;
}

export interface VerificationRequest {
  email: string;
}

export interface VerificationConfirmPayload {
  email: string;
  code: string;
}

export interface VerifiedCollegeInfo {
  college: College;
  verified_at: string;
}

// ─── Room Discovery ─────────────────────────────────────────

export type DiscoverTab = 'live' | 'trending' | 'my_college' | 'tutorials';

export interface DiscoverQuery {
  tab?: DiscoverTab;
  language?: string;
  college_id?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface DiscoverRoom extends RoomWithMeta {
  trending_score?: number;
  activity_score?: number;
}

// ─── GitHub Import ─────────────────────────────────────────

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  owner: string;
  description: string | null;
  language: string | null;
  default_branch: string;
  private: boolean;
  updated_at: string;
}

export interface GitHubTreeNode {
  path: string;
  type: 'tree' | 'blob';
  size?: number;
}

export interface ImportRepoRequest {
  repo_url: string;
  branch?: string;
}

// ─── Config / Env ────────────────────────────────────────────

// ─── Session Recording ──────────────────────────────────────────

export interface RecordingSegment {
  segment_index: number;
  start_timestamp: string;
  end_timestamp: string;
  spaces_object_key: string;
  update_count: number;
  compressed_size_bytes: number;
}

export interface RecordingMeta {
  total_segments: number;
  total_updates: number;
  duration_ms: number;
  started_at: string | null;
  ended_at: string | null;
}

// ─── College Community (Phase 3.3) ──────────────────────────────

export type CollegeEventType = 'workshop' | 'challenge' | 'hackathon';

export interface CollegeEvent {
  id: string;
  college_id: string;
  title: string;
  description: string;
  event_type: CollegeEventType;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
  room_nanoid: string | null;
  created_by: string;
  created_at: string;
}

export interface EventRegistration {
  id: string;
  event_id: string;
  user_id: string;
  registered_at: string;
}

export interface CollegeAdmin {
  id: string;
  college_id: string;
  user_id: string;
  created_at: string;
}

export interface CollegeLeaderboardEntry {
  rank: number;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  score: number;
  breakdown: {
    room_create: number;
    contribution_approved: number;
    execution_run: number;
    room_join: number;
  };
}

export interface CollegeLeaderboardResponse {
  week: string; // YYYY-WW format
  college_id: string;
  entries: CollegeLeaderboardEntry[];
  your_rank?: CollegeLeaderboardEntry;
}

export interface CreateEventRequest {
  title: string;
  description?: string;
  event_type: CollegeEventType;
  starts_at: string;
  ends_at: string;
  capacity?: number;
  room_nanoid?: string;
}

export interface UpdateEventRequest extends Partial<CreateEventRequest> {
  id: string;
}

export interface CollegeEventsQuery {
  upcoming?: boolean;
  past?: boolean;
  event_type?: CollegeEventType;
  limit?: number;
  offset?: number;
}

export interface ServerConfig {
  port: number;
  node_env: string;
  client_origin: string;

  clerk: {
    secret_key: string;
    publishable_key: string;
    webhook_secret: string;
  };

  supabase: {
    url: string;
    anon_key: string;
    service_role_key: string;
  };

  redis: {
    url: string;
  };

  judge0: {
    url: string;
    auth_token: string;
    rate_limit_per_min: number;
    timeout: number;
  };

  groq: {
    api_key: string;
    model: string;
    rate_limit_per_min: number;
  };

  resend: {
    api_key: string;
  };

  github: {
    token: string;
    client_id: string;
    client_secret: string;
  };

  gemini: {
    api_key: string;
    free_model: string;
    pro_model: string;
    rate_limit_per_min: number;
  };

  admin: {
    clerk_ids: string[];
  };

  spaces: {
    region: string;
    bucket: string;
    access_key: string;
    secret_key: string;
    cdn_url: string;
  };
}
