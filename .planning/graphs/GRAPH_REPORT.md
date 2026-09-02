# Graph Report - kodepad  (2026-09-01)

## Corpus Check
- 207 files · ~202,899 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 2010 nodes · 3106 edges · 180 communities (128 shown, 37 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 34 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ea7ac178`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- types.ts
- supabase.ts
- college.ts
- services/github.ts
- logger.ts
- scripts
- Kodepad High-Concurrency Load Audit & Fixes (LOAD_FIX.md)
- McpManager
- chatHandler.ts
- RoomPage.tsx
- gemini.ts
- cpClients.ts
- App.tsx
- ai.ts
- RoomMcpRegistry
- AIPanel.tsx
- 7. Database Design
- yjsHandler.ts
- MonacoEditor.tsx
- ShowcasePage.tsx
- services/collegeCommunity.ts
- Kodepad — Corrected Project Specification v2.1
- dependencies
- devDependencies
- CollegeLeaderboard.tsx
- services/challenge.ts
- devDependencies
- apiPost
- recording.ts
- aiUsage.ts
- dependencies
- compilerOptions
- services/contributions.ts
- judge0.ts
- middleware/rateLimit.ts
- 7. 🔵 LOW — Code Quality & Minor Issues
- compilerOptions
- ChallengeCandidateView.tsx
- CollegeEvents.tsx
- src/index.ts
- lib/cache.ts
- 23. Full API Reference
- api.ts
- SpectatorDelay
- compilerOptions
- shared/package.json
- useChat.ts
- ContributionPanel
- services/discovery.ts
- 7. Functional Requirements
- apiGet
- 5. Module Breakdown
- Product Requirements Document — Kodepad
- 6. User Stories / Use Cases
- Quick Start
- client/package.json
- ChallengeInterviewerView.tsx
- migrate.test.ts
- Comprehensive Cost, Efficiency, and Bug Audit
- showcase.ts
- 31. Known Challenges & Decisions
- 6. Frontend Architecture
- pgPool.ts
- Kodepad — Comprehensive Bug Analysis & Root Cause Analysis
- 3. Architectural Decision Records (ADRs)
- shared/tsconfig.json
- scripts
- routes/contributions.ts
- shadowHandler.ts
- fixtures/config.ts
- recording.test.ts
- roomState.ts
- 1. 🔴 CRITICAL — Security Vulnerabilities
- 3. 🟠 HIGH — Authentication & Authorization Flaws
- 9. CRDT & Sync Engine
- 12. Edge Cases & Error Handling
- 17. Open Questions / Assumptions
- migrate.ts
- reports.test.ts
- rooms.test.ts
- 5. 🟡 MEDIUM — Logic Errors & Incorrect Behavior
- 4. Supabase & PostgreSQL Database Audit
- 29. Complete Tech Stack
- 8. Non-Functional Requirements
- clerkWebhook.test.ts
- discoveryCollegeFeed.test.ts
- shadowPersist.test.ts
- 6. 🟡 MEDIUM — Error Handling & Resilience
- 15. Phased Action Plan & Implementation Order
- 2. Gemini & LLM Cost Audit
- 3. Redis Cache & Data Structure Audit
- 8. Reliability, Security & Functional Bug Audit
- 12. GitHub Repository Integration & VFS
- 26. Security
- 27. Performance & Scalability
- 8. Real-Time System Design
- 10. API / Interface Specifications
- 11. UX / UI Requirements
- 5. Target Users / Personas
- server/package.json
- mcpUserServers.test.ts
- y-websocket-utils.d.ts
- 2. 🔴 CRITICAL — Data Integrity & Race Conditions
- 5. Hidden Cost Multipliers & Call Chains
- 14. College Room System
- 15. AI Pair Programming System
- 21. Authentication & Authorization
- 24. Infrastructure & Deployment
- 30. Build Phases (Solo Dev Realistic)
- 32. Error Handling Strategy
- 14. Success Metrics / KPIs
- 15. Milestones & Rollout Plan
- 9. Technical Architecture Overview
- anonymous.ts
- contributions.test.ts
- github.test.ts
- playbackUrls.test.ts
- wsAccessCache.test.ts
- 14. Before vs. After Architecture Comparisons
- 6. Accidental Repeated Execution & Client-Side Loops
- 7. Performance & Computational Bottlenecks
- 11. Room System
- 13. Contribution & Approval Flow
- 18. Discovery & Feed System
- 1. Project Vision & Name
- 28. Monitoring & Observability
- 2. Architecture Corrections Summary
- 33. Testing Strategy
- 34. CI/CD Pipeline
- 4. System Architecture
- 13. Dependencies & Constraints
- 3. Problem Statement
- discovery.test.ts
- leaderboard.test.ts
- 16. Code Execution Sandbox
- 17. Session Recording & Replay
- 35. Local Dev Setup
- RoomWithMeta
- monaco-editor
- perfect-cursors
- react
- y-websocket
- yjs
- @testing-library/jest-dom
- @aws-sdk/client-s3
- @clerk/backend
- express
- groq-sdk
- ioredis
- newrelic
- pdf-lib
- @sentry/node
- uuid
- winston
- ws
- yjs
- .mcp.json
- ApiResponse
- ChatMessage
- ContributionRequest
- InviteInfo
- LineLock
- RoomMember
- Showcase
- wait-for-services.sh

## God Nodes (most connected - your core abstractions)
1. `logger` - 57 edges
2. `Kodepad — Corrected Project Specification v2.1` - 40 edges
3. `supabase` - 37 edges
4. `7. Database Design` - 31 edges
5. `config` - 30 edges
6. `McpManager` - 29 edges
7. `apiGet()` - 23 edges
8. `apiPost()` - 23 edges
9. `Product Requirements Document — Kodepad` - 20 edges
10. `RoomMcpRegistry` - 19 edges

## Surprising Connections (you probably didn't know these)
- `CreateEventForm()` --calls--> `apiPost()`  [EXTRACTED]
  apps/client/src/components/room/CollegeEvents.tsx → apps/client/src/services/api.ts
- `connect()` --calls--> `getSessionToken()`  [EXTRACTED]
  apps/client/src/hooks/useChat.ts → apps/client/src/services/api.ts
- `handleSave()` --calls--> `apiPatch()`  [EXTRACTED]
  apps/client/src/pages/ProfileSettingsPage.tsx → apps/client/src/services/api.ts
- `handleDataExport()` --calls--> `apiGet()`  [EXTRACTED]
  apps/client/src/pages/ProfileSettingsPage.tsx → apps/client/src/services/api.ts
- `mount()` --calls--> `useAwareness()`  [EXTRACTED]
  apps/client/src/__tests__/useAwareness.test.ts → apps/client/src/hooks/useAwareness.ts

## Import Cycles
- None detected.

## Communities (180 total, 37 thin omitted)

### Community 0 - "types.ts"
Cohesion: 0.02
Nodes (103): AiContextFrame, AiFeature, AiReportPdfRequest, AiSessionReport, AiToolFrame, AiUsageLog, ApiError, AwarenessState (+95 more)

### Community 1 - "supabase.ts"
Cohesion: 0.08
Nodes (23): AuthRequest, optionalAuth(), requireAdmin(), requireAuth(), requireCollegeAdmin(), AppError, router, router (+15 more)

### Community 2 - "college.ts"
Cohesion: 0.05
Nodes (40): College, CollegeAdminRow, CollegeEventRow, CollegeMemberRow, ContributionRequestRow, ContributorStatsRow, EventRegistrationRow, FileMetadataRow (+32 more)

### Community 3 - "services/github.ts"
Cohesion: 0.08
Nodes (42): assertPublicRepo(), BLOCKED_PATTERNS, detectLanguage(), getClient(), getFileContent(), getRepoTree(), importRepo(), isBlocked() (+34 more)

### Community 4 - "logger.ts"
Cohesion: 0.08
Nodes (27): config, looksLikeTransactionPooler(), supabaseUrl, validateConfig(), LOG_DIR, logger, resolveDbUserId(), router (+19 more)

### Community 5 - "scripts"
Cohesion: 0.04
Nodes (48): concurrently, @modelcontextprotocol/sdk, @octokit/rest, dependencies, @modelcontextprotocol/sdk, @octokit/rest, resend, @supabase/server (+40 more)

### Community 6 - "Kodepad High-Concurrency Load Audit & Fixes (LOAD_FIX.md)"
Cohesion: 0.04
Nodes (46): Architecture Plan for Multi-Core / Multi-Server Scaling:, Cascade Failure Architecture Overview, Issue 1 (CRITICAL): WebSocket Authentication & Validation Storm (Cascading PostgREST Collapse), Issue 2 (CRITICAL): Unbatched Chat Message DB Persistence Stalling Real-Time Broadcast, Issue 3 (HIGH): Event-Loop Blocking Synchronous Yjs Snapshot Encodings & Timer Storm, Issue 4 (HIGH): PM2 500MB Memory Cap Causing Process OOM Crash Loops Under Scale, Issue 5 (HIGH): Supabase REST (PostgREST) HTTP Socket Churn & Missing Persistent Connection Pool, Issue 6 (MEDIUM): Graceful Shutdown Deadline Expiration During Bulk S3 & DB Flush (+38 more)

### Community 7 - "McpManager"
Cohesion: 0.09
Nodes (18): buildCacheKey(), CACHEABLE_TOOLS, getCachedResult(), getCacheTier(), getTtlForTier(), invalidateRepoCache(), maybeCacheResult(), maybeGetCachedResult() (+10 more)

### Community 8 - "chatHandler.ts"
Cohesion: 0.07
Nodes (34): clerkAuth(), verifyToken(), connect(), { mockSupabase, mockVerifyToken, mockSetupWSConnection }, req, row(), stubDb(), resolveAuth() (+26 more)

### Community 9 - "RoomPage.tsx"
Cohesion: 0.07
Nodes (21): FileTabs(), FileTabsProps, FileTree(), FileTreeProps, LanguageSelector(), LanguageSelectorProps, GitHubImport(), GitHubImportProps (+13 more)

### Community 10 - "gemini.ts"
Cohesion: 0.09
Nodes (26): createGenerateFunction(), activeRequests, aiCacheKey(), AiCacheKind, AIRequest, AIStreamResult, buildPrompt(), explainCode() (+18 more)

### Community 11 - "cpClients.ts"
Cohesion: 0.10
Nodes (26): main(), chunk(), CpAccountRow, CpStats, fetchCodeChefStats(), fetchCodeforcesStats(), fetchCpStats(), fetchLeetCodeStats() (+18 more)

### Community 12 - "App.tsx"
Cohesion: 0.08
Nodes (15): App(), rootElement, CreateRoomPage(), LANGUAGES, ROOM_TYPES, HomePage(), RoomCard, Tab (+7 more)

### Community 13 - "ai.ts"
Cohesion: 0.11
Nodes (24): recordGhostText(), resolveDbUserId(), resolveRoomIdFromNanoid(), router, estimateTokens(), logAiUsage(), activeRequests, completionCache (+16 more)

### Community 14 - "RoomMcpRegistry"
Cohesion: 0.10
Nodes (13): isHostnameAllowed(), RoomMcpRegistry, sanitize(), ALLOWED_FORMATS, convert(), isRecord(), JsonSchemaNode, resolveRef() (+5 more)

### Community 15 - "AIPanel.tsx"
Cohesion: 0.11
Nodes (16): AiContextInspector(), AiContextInspectorProps, fmtMs(), fmtTokens(), phaseMarker(), ServerInfo, AIFeature, AIPanel() (+8 more)

### Community 16 - "7. Database Design"
Cohesion: 0.06
Nodes (31): 7. Database Design, Database: Supabase (PostgreSQL 15), Postgres Trigger: Community Verification, Redis Data Structures, Row-Level Security (RLS), Seed Data, Table: `ai_generation_events`, Table: `ai_usage` (+23 more)

### Community 17 - "yjsHandler.ts"
Cohesion: 0.14
Nodes (26): finalizeRecording(), flushRecordingBuffer(), initRecording(), recordUpdate(), uploadRecordingSegment(), cleanupRoom(), COLOR_PALETTE, delayedDocName() (+18 more)

### Community 18 - "MonacoEditor.tsx"
Cohesion: 0.10
Nodes (17): AiCodeMarker, KODEPAD_THEME, Lock, MonacoEditor(), MonacoEditorHandle, MonacoEditorProps, RemoteUser, samePlacement() (+9 more)

### Community 19 - "ShowcasePage.tsx"
Cohesion: 0.13
Nodes (20): formatTime(), RecordingTimeline, RecordingTimelineImpl(), RecordingTimelineProps, AnnotationsSidebar(), AnnotationsSidebarProps, formatTime(), decompressGzipBrowser() (+12 more)

### Community 20 - "services/collegeCommunity.ts"
Cohesion: 0.12
Nodes (14): recordCollegeRun(), main(), ACTIVITY_WEIGHTS, archiveLeaderboardWeek(), currentWeek(), fetchBreakdowns(), fetchProfiles(), getLeaderboard() (+6 more)

### Community 21 - "Kodepad — Corrected Project Specification v2.1"
Cohesion: 0.08
Nodes (23): 10. Permission & Role System, 19. Notification System, 20. User Profile System, 22. API Gateway, 25. Third-Party Services, 36. Environment Variables Reference, 37. Glossary, `/apps/frontend/.env.local` (+15 more)

### Community 22 - "dependencies"
Cohesion: 0.09
Nodes (23): dependencies, @aws-sdk/lib-storage, @aws-sdk/s3-request-presigner, cors, dotenv, @google/genai, helmet, @kodepad/shared (+15 more)

### Community 23 - "devDependencies"
Cohesion: 0.09
Nodes (23): devDependencies, supertest, tsx, @types/cors, @types/express, @types/node, @types/pg, @types/supertest (+15 more)

### Community 24 - "CollegeLeaderboard.tsx"
Cohesion: 0.12
Nodes (14): CollegeLeaderboard(), CollegeLeaderboardProps, getActivityLabel(), getWeekString(), LeaderboardEntry, TAB_OFFSET, WeekTab, isMine() (+6 more)

### Community 25 - "services/challenge.ts"
Cohesion: 0.11
Nodes (10): getCandidateSessions(), getRoomResults(), resolveRoomLanguage(), runTests(), submitAnswer(), Fixture, { mockSupabase, mockExecuteCode }, row() (+2 more)

### Community 26 - "devDependencies"
Cohesion: 0.10
Nodes (21): devDependencies, jsdom, tailwindcss, @tailwindcss/vite, @testing-library/react, @types/react, @types/react-dom, typescript (+13 more)

### Community 27 - "apiPost"
Cohesion: 0.14
Nodes (15): CollegeEvents(), detectLanguage(), useMultiFile(), UseMultiFileOptions, UseMultiFileReturn, VfsEntry, MeResponse, ProfileSettingsPage() (+7 more)

### Community 28 - "recording.ts"
Cohesion: 0.11
Nodes (17): attachPlaybackUrls(), KEYS, PlaybackSegment, PlaybackUrlOptions, RecordingMeta, RecordingSegment, RecordingSegmentRow, RecordingState (+9 more)

### Community 29 - "aiUsage.ts"
Cohesion: 0.13
Nodes (13): CallerMembership, canViewReport(), ReportRoom, resolveDbUserId(), router, aggregateContextSources(), AiLogRow, buildReport() (+5 more)

### Community 30 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, @clerk/clerk-react, @clerk/react, @kodepad/shared, @monaco-editor/react, react-dom, react-router-dom, @sentry/react (+11 more)

### Community 31 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, jsx, lib, moduleResolution, noEmit, noUnusedLocals, noUnusedParameters (+10 more)

### Community 32 - "services/contributions.ts"
Cohesion: 0.24
Nodes (17): invalidateCachedRoom(), approveRequest(), cancelShadowPersist(), checkAutoPromotion(), flushAllShadowDocs(), flushShadowDoc(), getDiff(), getOrCreateShadowDoc() (+9 more)

### Community 33 - "judge0.ts"
Cohesion: 0.18
Nodes (15): router, buildJudge0Url(), buildSubmission(), executeCode(), getJudge0Headers(), getSubmission(), isWaitRejected(), judge0Fetch() (+7 more)

### Community 34 - "middleware/rateLimit.ts"
Cohesion: 0.13
Nodes (12): BucketVerdict, consumeToken(), rateLimit(), RateLimitOptions, TOKEN_BUCKET_SHA, otpConfirmLimit, otpRequestLimit, registerLimit (+4 more)

### Community 35 - "7. 🔵 LOW — Code Quality & Minor Issues"
Cohesion: 0.11
Nodes (18): 7. 🔵 LOW — Code Quality & Minor Issues, [x] BUG-034: `roomStates` Map Duplicated Between `yjsHandler.ts` and `roomState.ts`, [x] BUG-035: `generateNanoid(8)` for Invite Codes — Insufficient Entropy, [x] BUG-036: `optionalAuth` Middleware Is a No-Op, [x] BUG-037: `validateConfig` Warns About Missing `RESEND_API_KEY` — But It's `required()`, [x] BUG-038: `import` Statements After Executable Code, [x] BUG-039: `trust_proxy` Setting Accepts Any Integer Without Validation, [x] BUG-040: Cache `invalidateCachedRoom` Not Called in All Mutation Paths (+10 more)

### Community 36 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, declaration, declarationMap, esModuleInterop, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, module (+9 more)

### Community 37 - "ChallengeCandidateView.tsx"
Cohesion: 0.17
Nodes (10): ExecutionPanel(), ExecutionPanelProps, formatMemory(), ResultDisplay(), RunButton(), RunButtonProps, ChallengeCandidateView(), formatTime() (+2 more)

### Community 38 - "CollegeEvents.tsx"
Cohesion: 0.17
Nodes (15): CollegeEvent, CollegeEventsProps, countdown(), CreateEventForm(), CreateEventRequest, EVENT_TYPE_COLORS, EVENT_TYPE_ICONS, EVENT_TYPE_LABELS (+7 more)

### Community 39 - "src/index.ts"
Cohesion: 0.15
Nodes (9): app, configWarnings, server, wsConnectionsPerIp, wss, errorHandler(), notFoundHandler(), router (+1 more)

### Community 40 - "lib/cache.ts"
Cohesion: 0.18
Nodes (15): CachedRoomAccess, CachedRoomMeta, CachedUser, getFresh(), getOrLoadCachedRoomAccess(), getOrLoadCachedRoomMeta(), getOrLoadCachedUser(), pendingRoomAccessLoads (+7 more)

### Community 41 - "23. Full API Reference"
Cohesion: 0.13
Nodes (15): 23. Full API Reference, AI APIs (Free), AI APIs (Pro), Billing APIs, College APIs, Contribute APIs, Execution APIs, GitHub APIs (+7 more)

### Community 42 - "api.ts"
Cohesion: 0.21
Nodes (10): setup(), UseYjsOptions, UseYjsReturn, AWARENESS_COLORS, getUserColor(), hashUserId(), ApiError, apiFetch() (+2 more)

### Community 44 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, baseUrl, module, moduleResolution, noUnusedLocals, noUnusedParameters, outDir, paths (+5 more)

### Community 45 - "shared/package.json"
Cohesion: 0.14
Nodes (13): devDependencies, typescript, exports, typescript, main, name, private, scripts (+5 more)

### Community 46 - "useChat.ts"
Cohesion: 0.19
Nodes (10): ChatPanel(), ChatPanelProps, QUICK_REACTIONS, ChatEvent, ChatMessage, ChatReaction, useChat(), connect() (+2 more)

### Community 47 - "ContributionPanel"
Cohesion: 0.21
Nodes (8): ContributionPanel(), handleCloseReview(), handleMerge(), ContributionPanelProps, decodeBase64(), decodeYjsText(), DiffReview(), DiffReviewProps

### Community 48 - "services/discovery.ts"
Cohesion: 0.24
Nodes (11): router, DISCOVERABLE_ROOM_TYPES, discoverRooms(), getLanguages(), getTrendingRoomIds(), getTrendingScores(), recordActivity(), recordCollegeActivity() (+3 more)

### Community 49 - "7. Functional Requirements"
Cohesion: 0.15
Nodes (13): 7.10 Billing Module, 7.11 Profile Module, 7.12 Frontend, 7.1 Authentication Module, 7.2 Room Module, 7.3 Sync Manager (Real-Time Yjs), 7.4 Execution Module, 7.5 AI Module (+5 more)

### Community 50 - "apiGet"
Cohesion: 0.21
Nodes (6): CollegeStatus, CollegeVerification(), CollegeVerificationProps, formatDate(), PublicProfilePage(), apiGet()

### Community 51 - "5. Module Breakdown"
Cohesion: 0.17
Nodes (12): 5.10 Billing Module, 5.11 Profile Module, 5.1 Auth Module, 5.2 Room Module, 5.3 Sync Manager (In-Process Yjs), 5.4 Execution Module, 5.5 AI Module, 5.6 Notification Module (+4 more)

### Community 52 - "Product Requirements Document — Kodepad"
Cohesion: 0.17
Nodes (11): 16. Risks & Mitigations, 18.1 Glossary, 18.2 Spec Sections Referenced, 18. Appendix, 1. Document Information, 2. Executive Summary, 4. Goals and Non-Goals, Goals (+3 more)

### Community 53 - "6. User Stories / Use Cases"
Cohesion: 0.17
Nodes (12): 6. User Stories / Use Cases, AI Features, Auth & Account, Billing, Code Execution, College System, Contribution & Approval, Core Collaboration (+4 more)

### Community 54 - "Quick Start"
Cohesion: 0.17
Nodes (11): Available Scripts, Kodepad, License, Monitoring, Optional scaling settings, Phase 1: Core Collaboration & Execution, Prerequisites, Project Structure (+3 more)

### Community 55 - "client/package.json"
Cohesion: 0.18
Nodes (10): name, private, scripts, build, dev, preview, test, test:watch (+2 more)

### Community 56 - "ChallengeInterviewerView.tsx"
Cohesion: 0.27
Nodes (9): useChallengeYjs(), UseChallengeYjsOptions, UseChallengeYjsReturn, CandidateTab, CandidateViewer(), ChallengeInterviewerView(), formatTime(), RoomMeta (+1 more)

### Community 57 - "migrate.test.ts"
Cohesion: 0.18
Nodes (3): { pg, fs }, { buckets, failures, calls, cached, clock }, Outcome

### Community 58 - "Comprehensive Cost, Efficiency, and Bug Audit"
Cohesion: 0.18
Nodes (10): 10. Quantified Impact & Findings Matrix, 11. Top Cost Risks, 12. Top 10 Efficiency Improvements, 13. Top 10 Bugs & Reliability Risks, 16. Verification, Telemetry & Benchmark Plan, 1. External & Metered Services Usage Trace, 9. Cost-Efficiency Hierarchy & Decision Analysis, Comprehensive Cost, Efficiency, and Bug Audit (+2 more)

### Community 59 - "showcase.ts"
Cohesion: 0.24
Nodes (3): createShowcase(), generateSlug(), generateUniqueSlug()

### Community 60 - "31. Known Challenges & Decisions"
Cohesion: 0.20
Nodes (10): 31. Known Challenges & Decisions, Challenge 1: Shadow Doc Rebasing, Challenge 2: Spectator Scalability, Challenge 3: CRDT Document Persistence, Challenge 4: Line-Range Locks and CRDTs, Challenge 5: Monaco + Yjs with Next.js SSR, Challenge 6: Judge0 Cold Start, Challenge 7: AI Ghost Text UX (+2 more)

### Community 61 - "6. Frontend Architecture"
Cohesion: 0.20
Nodes (10): 6. Frontend Architecture, Color Palette (GitHub Dark-inspired), Design Rules, DiffViewer.tsx, Directory Structure, Editor.tsx (Most Complex Component), Framework & Structure, Key Frontend Components (+2 more)

### Community 62 - "pgPool.ts"
Cohesion: 0.36
Nodes (8): shutdown(), checkPooledDbConnection(), closePool(), getPool(), isPooledSqlEnabled(), pooledQuery(), withPooledClient(), loadPgPool()

### Community 63 - "Kodepad — Comprehensive Bug Analysis & Root Cause Analysis"
Cohesion: 0.22
Nodes (8): 4. 🟠 HIGH — Memory Leaks & Resource Exhaustion, Final Verification Summary, Kodepad — Comprehensive Bug Analysis & Root Cause Analysis, Table of Contents, [x] BUG-019: `shadowDocs` Map Never Cleaned — Permanent Memory Leak, [x] BUG-020: `roomClients` Object in Chat Handler — No Memory Bound & O(N*M) Search, [x] BUG-021: Redis `lazyConnect` — Rate Limiter Uses Redis Before Connection, [x] BUG-022: Supabase `httpsAgent` with `timeout: 15000` — Connection Starvation

### Community 64 - "3. Architectural Decision Records (ADRs)"
Cohesion: 0.22
Nodes (9): 3. Architectural Decision Records (ADRs), ADR-001: CRDT (Yjs/YATA) over Operational Transformation, ADR-002: WebContainers over Docker-side for JS/TS Execution, ADR-003: Redis pub/sub for Inter-Service Messaging, ADR-004: Supabase over Self-Hosted Postgres, ADR-005: Clerk over NextAuth / Custom Auth, ADR-006: Turborepo Monorepo over Polyrepo, ADR-007 (Critical Change from v2.0): Node.js Yjs over Go yrs-go (+1 more)

### Community 65 - "shared/tsconfig.json"
Cohesion: 0.22
Nodes (8): compilerOptions, composite, outDir, rootDir, extends, include, src, ../../tsconfig.base.json

### Community 66 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, archive:leaderboards, build, dev, migrate, start, test, test:watch

### Community 67 - "routes/contributions.ts"
Cohesion: 0.39
Nodes (7): findRoomByNanoid(), getMemberRole(), getUserId(), requireUserId(), resolveDbUserId(), router, verifyOwnership()

### Community 68 - "shadowHandler.ts"
Cohesion: 0.25
Nodes (5): clerkClient, ResolvedAuth, shadowDocs, shadowRefCounts, yDocsMap

### Community 69 - "fixtures/config.ts"
Cohesion: 0.29
Nodes (4): testConfig, ./fixtures/config.js, mockConfig, { PoolMock, pools }

### Community 71 - "roomState.ts"
Cohesion: 0.25
Nodes (6): deleteRoomState(), RoomInfo, RoomState, roomStates, setRoomState(), RoomStateEntry

### Community 72 - "1. 🔴 CRITICAL — Security Vulnerabilities"
Cohesion: 0.25
Nodes (8): 1. 🔴 CRITICAL — Security Vulnerabilities, [x] BUG-001: Real Secrets Committed to `.env` File (Tracked by Git), [x] BUG-002: Invite Code `use_count` Race Condition — Unlimited Joins on Private Rooms, [x] BUG-003: `PATCH /api/v1/auth/me` — No Input Sanitization on Profile Updates, [x] BUG-004: `room_type` Bypass on Room Update — Non-College Users Can Acquire College Room Type, [x] BUG-005: Unvalidated `user_id` in Line Lock Creation — Lock Hijacking, [x] BUG-006: `spectator_delay` Field Accepted Without Bounds Validation, [x] BUG-007: No Size Limit on `tags` Array in Room Creation/Update

### Community 73 - "3. 🟠 HIGH — Authentication & Authorization Flaws"
Cohesion: 0.25
Nodes (8): 3. 🟠 HIGH — Authentication & Authorization Flaws, [x] BUG-012: `POST /execute` — Async Route Handler Throws Unhandled `AppError`, [x] BUG-013: `GET /execute/:token` — Same Unhandled Async Throw, [x] BUG-014: Shadow Handler Allows Connection After Merge Status, [x] BUG-015: Chat Messages Persisted for Anonymous Users — Orphaned Foreign Keys, [x] BUG-016: `requireAuth` Throws Synchronously in Middleware Context, [x] BUG-017: Challenge Routes — Missing Ownership Check for `startChallenge` and `endChallenge`, [x] BUG-018: College Community Event Update/Delete — No College ID Scope Check

### Community 74 - "9. CRDT & Sync Engine"
Cohesion: 0.25
Nodes (8): 9. CRDT & Sync Engine, Awareness Protocol, Document Namespacing, Line-Range Locking, Shadow Document Merge Flow, Snapshot Strategy, Why Yjs + YATA, Yjs Text Binding with Monaco

### Community 75 - "12. Edge Cases & Error Handling"
Cohesion: 0.25
Nodes (8): 12.1 WebSocket / Sync, 12.2 AI, 12.3 Code Execution, 12.4 Room / Invitations, 12.5 College Verification, 12.6 GitHub Integration, 12.7 General, 12. Edge Cases & Error Handling

### Community 76 - "17. Open Questions / Assumptions"
Cohesion: 0.25
Nodes (8): 17.1 Chat Message Delivery, 17.2 Review Mode Implementation, 17.3 Anonymous Rate Limiting, 17.4 Room Events Table Growth, 17.5 WebContainers Commercial Licensing, 17.6 Resend Email Volume, 17.7 Line-Lock RelativePosition vs Absolute Line Numbers, 17. Open Questions / Assumptions

### Community 77 - "migrate.ts"
Cohesion: 0.43
Nodes (6): checksum(), loadMigrations(), looksLikeTransactionPooler(), migrate(), Migration, MIGRATIONS_DIR

### Community 79 - "rooms.test.ts"
Cohesion: 0.29
Nodes (3): makeDb(), mockRoom, { mockSupabase }

### Community 80 - "5. 🟡 MEDIUM — Logic Errors & Incorrect Behavior"
Cohesion: 0.29
Nodes (7): 5. 🟡 MEDIUM — Logic Errors & Incorrect Behavior, [x] BUG-023: Duplicate `resolveDbUserId` Functions — Inconsistent Behavior Across Modules, [x] BUG-024: `GET /invites/:code` — Increments Use Count Without Joining, [x] BUG-025: `deleteRoomState` / `cleanupShadowDoc` Not Called in Rejection Cleanup, [x] BUG-026: `setupWSConnection` Called Without `docName` in Shadow Handler, [x] BUG-027: Contribution `expires_at` Validation Missing — Expired Requests Can Be Approved, [x] BUG-028: VFS Path Regex Allows Leading Dots and Slashes

### Community 81 - "4. Supabase & PostgreSQL Database Audit"
Cohesion: 0.29
Nodes (7): 4.1 Unbounded Storage Leak in `room_snapshots`, 4.2 Severe N+1 Query Cascade in College Leaderboard, 4.3 Redundant Multiple Queries on Single Endpoints, 4.4 Unbounded `SELECT *` in `getUserReports` & `getLanguages`, 4.5 PostgREST URL Overflow Vulnerability in `discoverRooms`, 4.6 PostgREST Self-Join Query Syntax Bug in `challenge.ts`, 4. Supabase & PostgreSQL Database Audit

### Community 82 - "29. Complete Tech Stack"
Cohesion: 0.29
Nodes (7): 29. Complete Tech Stack, AI & Execution, Backend, Data Layer, Frontend, GitHub Integration, Infrastructure

### Community 83 - "8. Non-Functional Requirements"
Cohesion: 0.29
Nodes (7): 8.1 Performance, 8.2 Scalability, 8.3 Security, 8.4 Reliability, 8.5 Maintainability, 8.6 Accessibility, 8. Non-Functional Requirements

### Community 85 - "discoveryCollegeFeed.test.ts"
Cohesion: 0.33
Nodes (3): Call, discover(), { mockSupabase, mockRedis }

### Community 87 - "6. 🟡 MEDIUM — Error Handling & Resilience"
Cohesion: 0.33
Nodes (6): 6. 🟡 MEDIUM — Error Handling & Resilience, [x] BUG-029: SSE Endpoints Write Headers Then Can't Send Error Responses, [x] BUG-030: `errorHandler` Middleware Leaks Internal Details via `AppError.details`, [x] BUG-031: `flushMessageQueue` Can Silently Swallow Failed Messages, [x] BUG-032: `CORS` in Development Mode Allows All Origins, [x] BUG-033: WebSocket Upgrade Has No Authentication/Rate Limiting

### Community 88 - "15. Phased Action Plan & Implementation Order"
Cohesion: 0.33
Nodes (6): 15. Phased Action Plan & Implementation Order, Phase A: Critical Bug & Security Fixes (Immediate), Phase B: Immediate High-Impact Cost Reductions, Phase C: High-ROI Performance & Efficiency Optimizations, Phase D: Medium-Priority Improvements, Phase E: Long-Term Architectural Enhancements

### Community 89 - "2. Gemini & LLM Cost Audit"
Cohesion: 0.33
Nodes (6): 2.1 Missing Caching on Deterministic Tasks, 2.2 Broken Token Accounting in Database Logs, 2.3 Unlogged Ghost Text Completions, 2.4 Suboptimal Prompt Formatting & System Instructions, 2.5 Multi-Query DB Overhead on Every AI Invocation, 2. Gemini & LLM Cost Audit

### Community 90 - "3. Redis Cache & Data Structure Audit"
Cohesion: 0.33
Nodes (6): 3.1 Rate Limiting Overhead (8–10 Redis Commands Per HTTP Request), 3.2 Keystroke-by-Keystroke Redis Writes in Recording Buffer, 3.3 Critical Data Loss Race Condition in Recording Buffer Flush, 3.4 Catastrophic Keystroke-by-Keystroke Full Document Serialization in Shadow Docs, 3.5 N+1 Sequential Redis Calls in Leaderboard & Discovery, 3. Redis Cache & Data Structure Audit

### Community 91 - "8. Reliability, Security & Functional Bug Audit"
Cohesion: 0.33
Nodes (6): 8.1 [CRITICAL BUG] Authorization Bypass in Challenge WebSocket, 8.2 [CRITICAL BUG] Hardcoded Python Language in Challenge Test Runner, 8.3 [HIGH BUG] Clerk Webhook Desynchronization on Database Errors, 8.4 [HIGH BUG] Partial SSE Token Dropping in `AIPanel.tsx`, 8.5 [MEDIUM BUG] Sequential 10-Query Loop in `generateUniqueSlug`, 8. Reliability, Security & Functional Bug Audit

### Community 92 - "12. GitHub Repository Integration & VFS"
Cohesion: 0.33
Nodes (6): 12. GitHub Repository Integration & VFS, GitHub OAuth (Separate from Clerk), Import Flow, Memory Budget, VFS Yjs Structure, What "Pull from GitHub" Means

### Community 93 - "26. Security"
Cohesion: 0.33
Nodes (6): 26. Security, OTP Brute Force Protection, Production Security Layers, Storage Bucket Security, Stripe Webhook Security, WebContainers CSP

### Community 94 - "27. Performance & Scalability"
Cohesion: 0.33
Nodes (6): 27. Performance & Scalability, Caching Strategy, CORS Preflight Caching, JWKS Caching, N+1 Query Prevention, Targets for MVP

### Community 95 - "8. Real-Time System Design"
Cohesion: 0.33
Nodes (6): 8. Real-Time System Design, Connection Flow (Corrected from v2.0), JWT Expiry Mid-Session Handling, Spectator Delay Buffer (Redis Streams), WebSocket Heartbeat (Dead Connection Detection), WebSocket Upgrade (Same HTTP Server)

### Community 96 - "10. API / Interface Specifications"
Cohesion: 0.33
Nodes (6): 10.1 API Versioning and Base URL, 10.2 Standard Request/Response Shapes, 10.3 WebSocket Protocol, 10.4 SSE Streaming, 10.5 Cursor-Based Pagination, 10. API / Interface Specifications

### Community 97 - "11. UX / UI Requirements"
Cohesion: 0.33
Nodes (6): 11.1 Design Principles, 11.2 Layout, 11.3 Component Hierarchy, 11.4 Key Interaction Design, 11.5 Responsive Breakpoints, 11. UX / UI Requirements

### Community 98 - "5. Target Users / Personas"
Cohesion: 0.33
Nodes (6): 5. Target Users / Personas, Persona 1: College Student (Primary), Persona 2: Open-Source Developer / Streamer, Persona 3: Interviewer, Persona 4: Self-Learner, Persona 5: Professor / TA

### Community 99 - "server/package.json"
Cohesion: 0.40
Nodes (4): name, private, type, version

### Community 100 - "mcpUserServers.test.ts"
Cohesion: 0.40
Nodes (3): makeDb(), mocks, OWNER_DB

### Community 101 - "y-websocket-utils.d.ts"
Cohesion: 0.40
Nodes (3): SetupOptions, WSSharedDoc, y-websocket/bin/utils

### Community 102 - "2. 🔴 CRITICAL — Data Integrity & Race Conditions"
Cohesion: 0.40
Nodes (5): 2. 🔴 CRITICAL — Data Integrity & Race Conditions, [x] BUG-008: Auto-Promotion `approved_count` Has Read-Then-Write Race, [x] BUG-009: Room Creation + Member Insert Not Atomic — Orphaned Rooms, [x] BUG-010: `nanoid` Collision Risk — Not Truly Using nanoid, [x] BUG-011: Owner Can Leave Their Own Room — No Self-Leave Protection

### Community 103 - "5. Hidden Cost Multipliers & Call Chains"
Cohesion: 0.40
Nodes (5): 5. Hidden Cost Multipliers & Call Chains, Chain A: Session Recording S3 PUT Explosion, Chain B: Recording Timeline Playback Multiplier, Chain C: Code Execution & Polling Fanout, Chain D: Challenge Test Runner Sequential Blocking Loop

### Community 104 - "14. College Room System"
Cohesion: 0.40
Nodes (5): 14. College Room System, College Hub, Leaderboard, Verification Flow, Verification Tiers

### Community 105 - "15. AI Pair Programming System"
Cohesion: 0.40
Nodes (5): 15. AI Pair Programming System, AI Features, AI Marker System (Corrected from v2.0), Model Configuration (All via Env Vars), Rate Limits

### Community 106 - "21. Authentication & Authorization"
Cohesion: 0.40
Nodes (5): 21. Authentication & Authorization, Auth Flow for Rooms, Auth Stack, JWT Structure, Middleware: User Claims Fetching

### Community 107 - "24. Infrastructure & Deployment"
Cohesion: 0.40
Nodes (5): 24. Infrastructure & Deployment, Log Rotation, Memory Budget (Realistic), Single Droplet Layout, Zero-Downtime Deployment

### Community 108 - "30. Build Phases (Solo Dev Realistic)"
Cohesion: 0.40
Nodes (5): 30. Build Phases (Solo Dev Realistic), Phase 1: Core Platform (Weeks 1–12), Phase 2: AI + Execution + Contribution (Weeks 13–20), Phase 3: College + Community (Weeks 21–28), Phase 4: Pro Features + Scale (Weeks 29–36)

### Community 109 - "32. Error Handling Strategy"
Cohesion: 0.40
Nodes (5): 32. Error Handling Strategy, AI Service Errors, Client Reconnection, Execution Service Errors, WebSocket Errors

### Community 110 - "14. Success Metrics / KPIs"
Cohesion: 0.40
Nodes (5): 14.1 Launch KPIs (Phase 1 Complete), 14.2 Growth KPIs (Phase 2 Complete), 14.3 Community KPIs (Phase 3 Complete), 14.4 Business KPIs (Phase 4 Complete), 14. Success Metrics / KPIs

### Community 111 - "15. Milestones & Rollout Plan"
Cohesion: 0.40
Nodes (5): 15.1 Phase 1: Core Platform (Weeks 1–12), 15.2 Phase 2: AI + Execution + Contribution (Weeks 13–20), 15.3 Phase 3: College + Community (Weeks 21–28), 15.4 Phase 4: Pro Features + Scale (Weeks 29–36), 15. Milestones & Rollout Plan

### Community 112 - "9. Technical Architecture Overview"
Cohesion: 0.40
Nodes (5): 9.1 System Architecture Diagram, 9.2 Tech Stack, 9.3 Data Model Summary, 9.4 External Integrations, 9. Technical Architecture Overview

### Community 115 - "github.test.ts"
Cohesion: 0.50
Nodes (3): { mockOctokit }, { mockSupabase }, redisStore

### Community 117 - "wsAccessCache.test.ts"
Cohesion: 0.67
Nodes (3): configureAccessQueries(), { mockSupabase, mockVerifyToken }, row()

### Community 118 - "14. Before vs. After Architecture Comparisons"
Cohesion: 0.50
Nodes (4): 14.1 Code Execution Architecture, 14.2 Session Recording & Replay Architecture, 14.3 College Leaderboard Architecture, 14. Before vs. After Architecture Comparisons

### Community 119 - "6. Accidental Repeated Execution & Client-Side Loops"
Cohesion: 0.50
Nodes (4): 6.1 `RoomPage.tsx` Keystroke-Driven Re-render Cascade, 6.2 Monaco Editor Full String Cloning on Every Keystroke, 6.3 "Previous Week" Tab Broken in College Leaderboard, 6. Accidental Repeated Execution & Client-Side Loops

### Community 120 - "7. Performance & Computational Bottlenecks"
Cohesion: 0.50
Nodes (4): 7.1 Linear O(N) Socket Search in WebSocket Disconnects & Reactions, 7.2 Memory Accumulation in `SpectatorDelay` Buffer, 7.3 Sequential Blocking Nightly CP Stats Synchronization, 7. Performance & Computational Bottlenecks

### Community 121 - "11. Room System"
Cohesion: 0.50
Nodes (4): 11. Room System, Discovery Feed Algorithm, Room Lifecycle, Room Types

### Community 122 - "13. Contribution & Approval Flow"
Cohesion: 0.50
Nodes (4): 13. Contribution & Approval Flow, Atomic Operations (Supabase RPC), Edge Cases, Step-by-Step

### Community 123 - "18. Discovery & Feed System"
Cohesion: 0.50
Nodes (4): 18. Discovery & Feed System, Feed Query, Room Card, Tabs

### Community 124 - "1. Project Vision & Name"
Cohesion: 0.50
Nodes (4): 1. Project Vision & Name, One-Line Pitch, Product Name, Target Users

### Community 125 - "28. Monitoring & Observability"
Cohesion: 0.50
Nodes (4): 28. Monitoring & Observability, Health Checks, Metrics to Track, Tools (All Free, Zero RAM on Droplet)

### Community 126 - "2. Architecture Corrections Summary"
Cohesion: 0.50
Nodes (4): 2. Architecture Corrections Summary, Consistency Fixes, Critical Fixes, Duplications Removed

### Community 127 - "33. Testing Strategy"
Cohesion: 0.50
Nodes (4): 33. Testing Strategy, E2E Tests — Playwright, Integration Tests — Supertest, Unit Tests — Vitest

### Community 128 - "34. CI/CD Pipeline"
Cohesion: 0.50
Nodes (4): 34. CI/CD Pipeline, CD: runs on push to main, CI: runs on every PR, Secrets stored in GitHub Actions:

### Community 129 - "4. System Architecture"
Cohesion: 0.50
Nodes (4): 4. System Architecture, Architecture Pattern, Deployable Units (Corrected from v2.0), High-Level Architecture

### Community 130 - "13. Dependencies & Constraints"
Cohesion: 0.50
Nodes (4): 13.1 Critical External Dependencies, 13.2 Environmental Constraints, 13.3 Build Constraints, 13. Dependencies & Constraints

### Community 131 - "3. Problem Statement"
Cohesion: 0.50
Nodes (4): 3. Problem Statement, Current Status Quo, Pain Points, Why Now

### Community 135 - "16. Code Execution Sandbox"
Cohesion: 0.67
Nodes (3): 16. Code Execution Sandbox, Execution Request/Response, Judge0 CE (Self-Hosted on DigitalOcean Droplet)

### Community 136 - "17. Session Recording & Replay"
Cohesion: 0.67
Nodes (3): 17. Session Recording & Replay, Replay Architecture, What Gets Recorded

### Community 137 - "35. Local Dev Setup"
Cohesion: 0.67
Nodes (3): 35. Local Dev Setup, docker-compose.yml (Local Dev), Monorepo Structure

### Community 138 - "RoomWithMeta"
Cohesion: 0.67
Nodes (3): DiscoverRoom, Room, RoomWithMeta

## Knowledge Gaps
- **921 isolated node(s):** `supabase`, `name`, `version`, `private`, `type` (+916 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1142 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **37 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `logger` connect `logger.ts` to `supabase.ts`, `college.ts`, `services/github.ts`, `McpManager`, `chatHandler.ts`, `gemini.ts`, `cpClients.ts`, `ai.ts`, `yjsHandler.ts`, `services/collegeCommunity.ts`, `services/challenge.ts`, `recording.ts`, `aiUsage.ts`, `services/contributions.ts`, `judge0.ts`, `middleware/rateLimit.ts`, `src/index.ts`, `services/discovery.ts`, `showcase.ts`, `pgPool.ts`, `routes/contributions.ts`, `shadowHandler.ts`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._
- **Why does `Kodepad — Corrected Project Specification v2.1` connect `Kodepad — Corrected Project Specification v2.1` to `34. CI/CD Pipeline`, `4. System Architecture`, `16. Code Execution Sandbox`, `17. Session Recording & Replay`, `35. Local Dev Setup`, `7. Database Design`, `23. Full API Reference`, `5. Module Breakdown`, `31. Known Challenges & Decisions`, `6. Frontend Architecture`, `3. Architectural Decision Records (ADRs)`, `9. CRDT & Sync Engine`, `29. Complete Tech Stack`, `12. GitHub Repository Integration & VFS`, `26. Security`, `27. Performance & Scalability`, `8. Real-Time System Design`, `14. College Room System`, `15. AI Pair Programming System`, `21. Authentication & Authorization`, `24. Infrastructure & Deployment`, `30. Build Phases (Solo Dev Realistic)`, `32. Error Handling Strategy`, `11. Room System`, `13. Contribution & Approval Flow`, `18. Discovery & Feed System`, `1. Project Vision & Name`, `28. Monitoring & Observability`, `2. Architecture Corrections Summary`, `33. Testing Strategy`?**
  _High betweenness centrality (0.012) - this node is a cross-community bridge._
- **Why does `supabase` connect `supabase.ts` to `college.ts`, `services/github.ts`, `logger.ts`, `McpManager`, `chatHandler.ts`, `cpClients.ts`, `ai.ts`, `yjsHandler.ts`, `services/collegeCommunity.ts`, `services/challenge.ts`, `recording.ts`, `aiUsage.ts`, `services/contributions.ts`, `judge0.ts`, `middleware/rateLimit.ts`, `services/discovery.ts`, `showcase.ts`, `routes/contributions.ts`, `shadowHandler.ts`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **What connects `supabase`, `name`, `version` to the rest of the system?**
  _921 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.019230769230769232 - nodes in this community are weakly interconnected._
- **Should `supabase.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07692307692307693 - nodes in this community are weakly interconnected._
- **Should `college.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05254901960784314 - nodes in this community are weakly interconnected._