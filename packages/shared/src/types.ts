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

export type AiProvider = 'gemini' | 'groq' | 'openrouter' | 'openai' | 'anthropic';

export type ByoProvider = 'openai' | 'anthropic' | 'gemini';

export interface UserAiKeyDto {
  id: string;
  provider: ByoProvider;
  key_hint: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SaveAiKeyRequest {
  provider: ByoProvider;
  api_key: string;
}

export interface AiProviderStatusDto {
  pooled_providers: Array<{ name: AiProvider; available: boolean; model: string }>;
  byo_keys: UserAiKeyDto[];
}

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
  /**
   * Id of the `ai_usage_logs` row this completion was recorded under, for the
   * client to report an acceptance against. Null when the request carried no
   * `room_nanoid`, so there is no room to attribute the usage to.
   */
  log_id?: string | null;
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
  | 'challenge:started'
  | 'challenge:timer_tick'
  | 'challenge:candidate_joined'
  | 'challenge:submission'
  | 'challenge:completed'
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

/**
 * Per-user awareness payload broadcast over the Yjs awareness protocol.
 * This is the shape set by both the server (yjsHandler) and clients.
 */
export interface AwarenessUser {
  name: string;
  color: string;
  avatar_url: string;
  is_owner: boolean;
  is_spectator: boolean;
  user_id: string | null;
}

export interface AwarenessState {
  user: AwarenessUser | null;
  cursor?: CursorState | null;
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

/**
 * Yjs update origin — tracked by the CRDT for undo/redo scoping.
 * Can be a string (transaction name), an object (transaction originator),
 * or null. Opaque to Kodepad; we only serialize it for recording replay.
 */
export type YjsUpdateOrigin = string | Record<string, unknown> | null;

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

  /**
   * Number of reverse-proxy hops in front of the server, passed to Express's
   * `trust proxy`. Rate limiting keys anonymous callers by `req.ip`, which
   * resolves to the proxy's own address unless this is set — collapsing every
   * client into a single bucket.
   */
  trust_proxy: number;

  /** Per-identity request ceilings, in requests per minute. */
  rate_limit: {
    global_per_min: number;
    sensitive_per_min: number;
    proxy_per_min: number;
    webhook_per_min: number;
  };

  clerk: {
    secret_key: string;
    publishable_key: string;
    webhook_secret: string;
  };

  supabase: {
    url: string;
    anon_key: string;
    service_role_key: string;

    /**
     * PostgREST endpoint reads may be served from. Defaults to `url`, so an
     * unconfigured deployment sends every query to the primary exactly as before.
     * Point it at a read replica to move the read-only surfaces off the primary —
     * only paths that tolerate replication lag are routed here.
     */
    read_url: string;
  };

  /**
   * Direct Postgres access. Application queries go over PostgREST; this covers the
   * SQL surface that cannot — and the pooler in front of it.
   */
  database: {
    /**
     * Transaction-mode pooler URI (PgBouncer, or Supabase's pooler on 6543). Empty
     * disables the pool: nothing connects, and the SQL helpers refuse to run.
     */
    pool_url: string;
    /** Server connections this process may hold through the pooler. */
    pool_max: number;
    /** How long an idle pooled connection is kept before it is released. */
    pool_idle_ms: number;
    /** Client-side query deadline. `services/pgPool.ts` explains why not `statement_timeout`. */
    query_timeout_ms: number;
    /** How long to wait for the pooler to hand over a connection. */
    connect_timeout_ms: number;
  };

  redis: {
    url: string;
  };

  sentry: {
    dsn: string;
    traces_sample_rate: number;
  };

  newrelic: {
    license_key: string;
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
    from_email?: string;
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

  openrouter: {
    api_key: string;
    assist_model: string;
    complete_model: string;
    rate_limit_per_min: number;
  };

  ai_keys_master_key: string;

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

  mcp: {
    enabled: boolean;
    github_enabled: boolean;
    context7_enabled: boolean;
    context7_url: string;
    connect_timeout_ms: number;
    max_context_tokens: number;
    max_tool_rounds: number;
    tool_call_timeout_ms: number;
    tool_budget_ms: number;
    max_tool_response_tokens: number;
    /** Health check interval for remote servers. 0 = disabled. */
    health_check_interval_ms: number;
    /** Max tool calls per user per minute. */
    user_tool_rate_limit: number;
    /** Allow room owners to register their own MCP servers (HTTP/SSE only). */
    allow_user_servers: boolean;
    /** Max user-registered servers per room. */
    max_user_servers: number;
    /** Comma-separated hostnames that user-registered servers can connect to. Empty = no connections allowed. */
    allowed_hosts: string[];
  };
}

// ─── MCP Tool Host (Phase 5) ──────────────────────────────────────

export type McpTransportType = 'in-process' | 'stdio' | 'sse' | 'http';

export type McpServerHealth = 'ready' | 'connecting' | 'failed' | 'disabled';

export interface McpServerStatus {
  name: string;
  transport: McpTransportType;
  health: McpServerHealth;
  tool_count: number;
  endpoint?: string;
  last_error?: string;
}

export interface McpToolInvocation {
  server: string;
  tool: string;
  summary: string;
  duration_ms: number;
  cached: boolean;
  ok: boolean;
  result_bytes: number;
}

export interface AiToolFrame {
  tool: {
    server: string;
    name: string;
    label: string;
    phase: 'start' | 'done' | 'error' | 'cached' | 'reasoning';
    seq: number;
    duration_ms?: number;
  };
}

export interface AiContextFrame {
  context: {
    tools_used: McpToolInvocation[];
    rounds: number;
    tool_ms: number;
    truncated: boolean;
    budget_exhausted: boolean;
    context_tokens_used: number;
  };
}

export interface McpContextStatus {
  enabled: boolean;
  servers: McpServerStatus[];
  tools: Array<{ name: string; server: string; description: string }>;
  limits: {
    max_tool_rounds: number;
    tool_budget_ms: number;
    max_tool_response_tokens: number;
  };
}

// ─── Enterprise MCP Server Registry (Phase 5.8) ──────────────────────

export interface RoomMcpOverride {
  name: string;
  url: string;
  transport: 'http' | 'sse';
  enabled: boolean;
}

export interface McpRegistryStatus {
  room_servers: Array<{
    name: string;
    url: string;
    transport: string;
    healthy: boolean;
    tool_count: number;
    last_error?: string;
  }>;
  limits: {
    max_servers: number;
    allowed_hosts: string[];
  };
}

// ─── Profile & Portfolio (Phase 3.4) ──────────────────────────────

export type CpPlatform = 'codeforces' | 'leetcode' | 'codechef';

export type PortfolioItemType = 'room' | 'repo' | 'external';

export interface CpAccount {
  id: string;
  user_id: string;
  platform: CpPlatform;
  handle: string;
  rating: number | null;
  max_rating: number | null;
  solved_count: number | null;
  last_synced_at: string | null;
  verified: boolean;
}

export interface PortfolioItem {
  id: string;
  user_id: string;
  type: PortfolioItemType;
  title: string;
  description: string;
  url: string;
  thumbnail_url: string | null;
  position: number;
  created_at: string;
}

export interface PublicProfile {
  user: Pick<User, 'id' | 'username' | 'display_name' | 'avatar_url' | 'created_at'>;
  bio: string;
  skills: string[];
  github_url: string;
  twitter_url: string;
  website_url: string;
  cp_accounts: CpAccount[];
  portfolio: PortfolioItem[];
  stats: {
    rooms_created: number;
    contributions_approved: number;
    executions_run: number;
    languages_used: string[];
    college: Pick<College, 'id' | 'name'> | null;
    member_since: string;
  };
}

export interface ProfileUpdateRequest {
  bio?: string;
  skills?: string[];
  github_url?: string;
  twitter_url?: string;
  website_url?: string;
  profile_slug?: string;
}

export interface LinkCpAccountRequest {
  platform: CpPlatform;
  handle: string;
}

export interface PortfolioItemCreateRequest {
  type: PortfolioItemType;
  title: string;
  description?: string;
  url: string;
  thumbnail_url?: string;
}

export interface PortfolioItemUpdateRequest extends Partial<PortfolioItemCreateRequest> {
  id: string;
}

export interface ReorderPortfolioRequest {
  item_ids: string[];
}

export interface ExecutionLog {
  id: string;
  user_id: string;
  room_id: string | null;
  language: string;
  code: string;
  stdout: string | null;
  stderr: string | null;
  exit_code: number | null;
  cpu_time_ms: number | null;
  memory_kb: number | null;
  status: string;
  created_at: string;
}

// ─── AI Usage & Transparency Reports (Phase 3.5) ─────────────────────

export type AiFeature = 'ghost_text' | 'explain' | 'fix' | 'test' | 'implement';

export interface AiUsageLog {
  id: string;
  room_id: string;
  user_id: string;
  feature: AiFeature;
  language: string;
  tokens_used: number;
  accepted: boolean | null;
  context_info: Record<string, unknown> | null;
  created_at: string;
}

export interface AiSessionReport {
  room_id: string;
  room_title: string;
  from_ts: string;
  to_ts: string;
  total_tokens: number;
  total_calls: number;
  accepted_percent: number;
  features: Array<{
    name: AiFeature;
    count: number;
    tokens: number;
    accepted_percent: number;
  }>;
  languages: Record<string, number>;
  ai_code_blocks: Array<{
    start_line: number;
    end_line: number;
    language: string;
    code: string;
    generated_at: string;
  }>;
  /** Absent when no generation in the window used tools. */
  context_sources?: {
    total_tool_calls: number;
    cached_calls: number;
    total_tool_ms: number;
    /** Grouped and counted, most-used first. */
    by_source: Array<{
      server: string;
      tool: string;
      calls: number;
      /** Distinct redacted targets — file paths, library names. Capped at 20. */
      targets: string[];
    }>;
  };
}

export interface AiReportPdfRequest {
  format: 'json' | 'pdf';
}

// ─── Showcase Mode (Phase 3.2) ────────────────────────────────────

export interface Showcase {
  id: string;
  room_id: string;
  slug: string;
  title: string;
  description: string;
  created_by: string;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
}

export interface ShowcaseAnnotation {
  id: string;
  showcase_id: string;
  segment_index: number;
  timestamp_offset_ms: number;
  label: string;
  markdown: string;
  created_at: string;
}

export interface ShowcaseWithAnnotations extends Showcase {
  annotations: ShowcaseAnnotation[];
  room_title?: string;
  room_nanoid?: string;
}

export interface CreateShowcaseRequest {
  title: string;
  description?: string;
}

export interface UpdateShowcaseRequest {
  title?: string;
  description?: string;
  is_published?: boolean;
}

export interface CreateAnnotationRequest {
  segment_index: number;
  timestamp_offset_ms: number;
  label: string;
  markdown?: string;
}

// ─── Challenge Rooms (Phase 3.6) ──────────────────────────────────

export type ChallengeStatus = 'pending' | 'active' | 'completed';

export interface TestCase {
  input: string;
  expected_output: string;
  hidden: boolean;
}

export interface ChallengeQuestion {
  id: string;
  room_id: string;
  question_index: number;
  title: string;
  description: string;
  starter_code: string;
  test_cases: TestCase[];
  time_limit_seconds: number | null;
  created_at: string;
}

export interface ChallengeSession {
  id: string;
  room_id: string;
  user_id: string;
  current_question_index: number;
  is_active: boolean;
  joined_at: string;
  completed_at: string | null;
}

export interface ChallengeSubmission {
  id: string;
  session_id: string;
  question_id: string;
  code: string;
  passed_tests: number;
  total_tests: number;
  execution_time_ms: number | null;
  submitted_at: string;
}

export interface ChallengeQuestionCreateRequest {
  question_index: number;
  title: string;
  description: string;
  starter_code?: string;
  test_cases?: TestCase[];
  time_limit_seconds?: number | null;
}

export interface ChallengeQuestionUpdateRequest extends Partial<Omit<ChallengeQuestionCreateRequest, 'question_index'>> {
  id: string;
}

export interface ChallengeSubmitRequest {
  question_id: string;
  code: string;
}

export interface ChallengeResult {
  user_id: string;
  username: string | null;
  display_name: string | null;
  questions_solved: number;
  total_passed_tests: number;
  total_tests: number;
  total_execution_ms: number;
  submissions: ChallengeSubmission[];
}

// Challenge WS message types
export type ChallengeWSMessageType =
  | 'challenge:started'
  | 'challenge:timer_tick'
  | 'challenge:candidate_joined'
  | 'challenge:submission'
  | 'challenge:completed';

export interface ChallengeWSMessage {
  type: ChallengeWSMessageType;
  payload: Record<string, unknown>;
  timestamp: string;
}
