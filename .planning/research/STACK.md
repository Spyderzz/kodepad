# Stack Research

**Domain:** Browser-based real-time collaborative coding platform (Kodepad)
**Researched:** 2026-07-08
**Confidence:** HIGH

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| **Node.js** | 22.x LTS | Server runtime | Node 22 is current LTS (April 2025–April 2027). Ships with native WebSocket client, built-in `--run` for scripts, V8 12.4. Required by Yjs ecosystem which is JS-native. Matches WebContainers' Node.js runtime. Do NOT use Node 20 (EOL April 2026) or Node 23+ (unstable). |
| **Express.js** | 4.21.x | HTTP server framework | De facto standard for Node monoliths. Massive middleware ecosystem, JWT integration, rate limiting, CORS. Stable and well-understood. Do NOT use Fastify (less middleware support) or Koa (smaller ecosystem for auth/file upload). |
| **React** | 19.x | Frontend UI framework | React 19 is stable (shipped 2024). New compiler (React Forget) optimizes re-renders automatically. Server Components not needed — Kodepad is a client-heavy SPA. Do NOT use React 18 (old patterns, no compiler). |
| **Vite** | 6.x | Frontend build tool | Industry standard in 2025 — sub-second HMR, native ESM, TypeScript built-in. Vite 6 ships with improved CSS handling and faster builds. Do NOT use Create React App (deprecated), Webpack (10x slower dev), or Parcel (smaller plugin ecosystem). |
| **TypeScript** | 5.7+ | Language | Non-negotiable for a project of this complexity. Yjs, Monaco, and all major libraries ship types. Do NOT use plain JavaScript — CRDT state management without types is untenable at scale. |
| **Monaco Editor** | 0.55.x | Code editor component | The editor that powers VS Code. Best-in-class syntax highlighting, IntelliSense, diff view, minimap. y-monaco provides Yjs binding out of the box. Do NOT use CodeMirror 6 (no Yjs binding, less feature-rich for code editing), Ace Editor (unmaintained feel, fewer language workers), or CodeSandbox's Sandpack (vendor lock-in to their infrastructure). |
| **Yjs** | 13.6.x | CRDT sync engine | Dominant CRDT library in 2025/2026 with 13x more downloads than Automerge. 100ms load time for a 100-page document vs Automerge's 1100ms. Mature ecosystem with editor bindings (Monaco, ProseMirror, CodeMirror), network providers (WebSocket, WebRTC), and persistence adapters (LevelDB, SQLite). Do NOT use Automerge (10x slower on large documents, JS-only, no Monaco binding), Loro (younger ecosystem, v1.13.6 but fewer providers), OT (Operational Transform requires central server, no multi-file without complex orchestration), or ShareDB (OT-based, less active, fewer editor bindings). |
| **PostgreSQL** | 17 (via Supabase) | Primary database | Supabase runs PostgreSQL 17 as of mid-2025. PG17 brings improved query performance, vacuum optimizations, and SQL/JSON enhancements. Supabase adds real-time subscriptions, Row Level Security, and storage. Do NOT use MySQL (no real-time subscriptions, weaker JSON support, no Row Level Security), SQLite (no concurrent write scaling, no managed cloud), or MongoDB (document model is wrong for relational collaborative state, no real-time built-in). |
| **Redis** | 7.4.x | Caching, pub-sub, session store, rate limiting | All state that doesn't need durability: WebSocket room registry, Yjs awareness (cursor positions), rate limit counters, session cache. Redis 7.4 is the current OSS Community Edition. Do NOT use DragonflyDB (overkill for solo-dev scale, fewer docs), KeyDB (smaller ecosystem), or in-memory Maps (no persistence, lost on restart). |
| **WebSocket (ws)** | 8.18.x | Real-time transport | Gold standard for Yjs transport. Lightweight, well-tested, passes Autobahn fuzzing test suite. y-websocket v3.0.0 ships with ws under the hood. Do NOT use Socket.IO (protocol overhead, abstraction leaks, not compatible with y-websocket out of the box), uWebSockets.js (10x raw throughput but breaks Express integration — Kodepad needs unified HTTP+WS on same port), or WebRTC (peer-to-peer doesn't suit central moderation/spectator model). |
| **Supabase** | — | Managed Postgres + real-time + auth sync | Provides PostgreSQL 17, real-time subscriptions (via Realtime + PostgreSQL replication slots), Row Level Security, and storage. Free tier: 500 MB DB, 2 GB bandwidth, 50,000 monthly active users. Do NOT use Neon (no RLS, no real-time subscriptions, less mature free tier), PlanetScale (MySQL-based, no real-time), or Railway (not specialized for Postgres, fewer data tools). |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **y-websocket** | 3.0.0 | Yjs WebSocket client provider | Required for all collaborative editing. Client connects to the Yjs sync server. Paired with `@y/websocket-server`. |
| **@y/websocket-server** | 4.0.0-rc.2 | Yjs WebSocket server | The new Yjs v14 server package. Handles document distribution, awareness, persistence. Use rc.2 with Yjs 13.x for stability; migrate when Yjs 14 ships final. |
| **y-monaco** | latest | Monaco binding for Yjs | Bridges Monaco Editor with Yjs documents. Enables shared editing, cursor awareness, selection sync. Essential for all collaborative editing features. |
| **y-protocols** | latest | Yjs awareness protocol | Required for cursor/selection/presence sync. Handles encoding/decoding awareness state (cursor position, user name, color, online status). |
| **ioredis** | 5.11.x | Redis client for Node.js | Most popular and feature-complete Redis client for Node. Supports Sentinel, Cluster, Lua scripting, pub-sub. Use for all Redis interactions. Do NOT use `node-redis` (smaller community, fewer features). |
| **@supabase/supabase-js** | 2.110.x | Supabase JavaScript client | Isomorphic client for query, real-time subscriptions, auth, storage. Use for all DB operations and real-time data sync. |
| **@clerk/clerk-js** | 5.36.x | Clerk frontend auth | Pre-built auth UI components, session management, JWT handling. Use for sign-in/sign-up flows. |
| **@clerk/express** | latest | Clerk backend auth | Express middleware for JWT verification, webhook signature validation. Use in Express routes and WS upgrade handler. |
| **groq-sdk** | 1.3.x | Groq API client | Official TypeScript SDK for Groq's ultra-low-latency inference. Use specifically for ghost-text autocomplete where sub-100ms latency is critical. |
| **@google/genai** | 1.5.x | Google Gemini API client | New unified Google GenAI SDK (GA since May 2025). Replaces the older `@google/generative-ai`. Supports Gemini Flash (free tier) and Gemini Pro (paid). Use for code explanation, test generation, fix suggestions. |
| **@webcontainer/api** | 1.6.x | In-browser Node.js runtime | StackBlitz's WebContainer API. Runs Node.js entirely in the browser via WASM. Use for multi-file JS/TS project execution. Requires SharedArrayBuffer (Chrome/Edge only). |
| **jsonwebtoken** | 9.x | JWT verification | Used for custom JWT claims validation at the WebSocket upgrade boundary. Clerk provides JWTs; this library verifies them server-side. |
| **ws** | 8.18.x | WebSocket server | Underpins y-websocket server. Also used directly for custom WebSocket events (spectator count, room list broadcasts). |
| **zod** | 3.23.x | Schema validation (TS-first) | Validate request bodies, env vars, WebSocket message payloads. Essential for a solo dev to prevent runtime type errors. Do NOT use Joi (less TS-native) or Yup (slower, weaker inference). |
| **dotenv** | 16.x | Environment config | Load `.env` in local dev. Standard across all Node projects. |
| **drizzle-orm** | 0.40.x | TypeScript SQL ORM | Lightweight, TS-first, no code generation. Supports PostgreSQL perfectly. Better than Prisma for Kodepad because: (1) no generated client — schema IS the source of truth, (2) supports Supabase Row Level Security naturally, (3) smaller bundle, (4) migrations are plain SQL files you can inspect. Do NOT use Prisma (heavy generated client, struggles with RLS, migration pain with Supabase), Knex (no type safety), or raw SQL (unsustainable for solo dev — too error-prone). |
| **tailwindcss** | 4.x | CSS framework | Utility-first CSS. Vite 6 + Tailwind 4 is the standard 2025 frontend stack. Do NOT use CSS Modules (too verbose), styled-components (runtime cost, hydration issues), or vanilla CSS (unsustainable for SPA). |
| **tanstack/react-query** | 5.x | Server state management | Handles caching, deduplication, background refetching for REST endpoints. Essential for room listings, user profiles, and any HTTP-fetched data. |
| **zustand** | 5.x | Client state management | Minimal store for UI state that doesn't belong in React Query (e.g. current room UI state, modals). Do NOT use Redux (too much boilerplate for solo dev), Context (re-render performance issues), or Jotai (less ecosystem). |
| **perfect-cursors** | latest | Smooth cursor interpolation | Renders remote user cursors with smooth animation instead of teleporting. Works with Yjs awareness data. Optional but provides a polished feel. |
| **diff** | 7.x | Text diff computation | Computes diffs for contribution review (CONTRIB-02). Required for the diff-preview approval flow. |
| **react-diff-viewer** | 3.x | Diff UI component | Renders side-by-side or unified diffs in React. Used in contribution review. |
| **winston** | 3.x | Logging | Structured logging with levels, transports, and formatting. Essential for debugging real-time sync issues. |
| **compression** | 1.7.x | HTTP response compression | gzip/brotli compression for Express responses. Reduces bandwidth for API responses. |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| **Docker Compose** | Local development services | Runs PostgreSQL 17, Redis 7.4, Judge0 CE 1.13.1. Single `docker compose up` for full dev environment. |
| **PM2** | Production process manager | Keeps the Node monolith running on the Droplet. Auto-restart on crash, log management, cluster mode for multi-core. |
| **tsx** | TypeScript execution | `npx tsx` for running TS scripts without build step. Used for migrations, seed scripts, one-off tasks. |
| **tsc** | TypeScript compilation | Build step for production: `tsc -b` compiles the backend. Frontend uses Vite's TS integration. |
| **ESLint** + **Prettier** | Code quality | ESLint flat config (v9+), Prettier for formatting. Run in CI and pre-commit hooks. |
| **Husky** + **lint-staged** | Pre-commit hooks | Run lint + typecheck on staged files. Prevents basic errors from reaching PR. |
| **Vitest** | Testing framework | Vite-native test runner. Fast, compatible with Vite config, supports React Testing Library. Use instead of Jest (slow, incompatible config). |

## Installation

```bash
# Core backend
npm install express ws yjs y-websocket @y/websocket-server y-monaco y-protocols
npm install ioredis @supabase/supabase-js drizzle-orm postgres
npm install @clerk/express jsonwebtoken
npm install groq-sdk @google/genai
npm install zod dotenv compression winston

# Core frontend
npm install react react-dom monaco-editor @monaco-editor/react
npm install @clerk/clerk-js
npm install zustand @tanstack/react-query
npm install tailwindcss @tailwindcss/vite
npm install perfect-cursors react-diff-viewer

# Dev dependencies
npm install -D typescript @types/express @types/ws @types/node
npm install -D eslint prettier eslint-config-prettier
npm install -D vitest @testing-library/react @testing-library/jest-dom
npm install -D husky lint-staged tsx
npm install -D drizzle-kit
```

## Alternatives Considered

| Category | Recommended | Alternative | When to Use Alternative |
|----------|-------------|-------------|-------------------------|
| **CRDT** | Yjs 13.6.x | Automerge 2.x | If you need document-versioning with git-like history and can accept 10x slower load times. Not recommended for real-time code editing. |
| **CRDT** | Yjs 13.6.x | Loro 1.13.x | If you need the absolute best raw benchmark performance and can tolerate a younger ecosystem (fewer providers, less community content). Loro is promising but not yet proven for production collaborative editing at scale. |
| **Database** | Supabase (PG17) | Neon (PG17) | If you need branching databases for preview environments and don't need Supabase's real-time subscriptions or storage. For Kodepad, Supabase's real-time + RLS + free tier is a better fit. |
| **WebSocket** | ws 8.x | uWebSockets.js | If you hit >10,000 concurrent WebSocket connections and have proven that ws is the bottleneck. For solo-dev scale (first 1000 users), ws is simpler and integrates cleanly with Express. |
| **State management** | zustand | Redux Toolkit | If you have a large team that expects Redux conventions. For a solo dev, zustand's minimal API is faster to develop with. |
| **ORM** | Drizzle ORM | Prisma | If you need auto-generated CRUD APIs and don't need fine-grained control over queries or RLS. For Kodepad, Drizzle's lightweight approach and Supabase compatibility are superior. |
| **Auth** | Clerk | Auth0 | If you need enterprise SSO (SAML, LDAP) and have budget for $0–$23,000/mo. Clerk's free tier (10K MAU) is more generous, and the developer experience is better for solo devs. |
| **Build tool** | Vite 6 | Rspack | If you have an existing Webpack config you need to migrate gradually. For a greenfield project, Vite is the standard and has the largest ecosystem. |
| **Code execution** | Judge0 CE 1.13.1 | Piston | If you only need single-file execution without the full Judge0 ecosystem (language version management, test case system, rate limiting API). Judge0 is more battle-tested in competitive coding platforms. For Kodepad, Judge0's 40+ language support and Docker-based isolation are the right fit. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| **Socket.IO** | Adds unnecessary protocol overhead (JSON envelope + binary-negotiated transport). y-websocket communicates via raw binary WebSocket frames. Socket.IO's reconnection/room abstractions conflict with Yjs's own handling. | `ws` (raw WebSocket) + `y-websocket` |
| **Firebase Realtime DB / Firestore** | Not SQL. No joins, no aggregation, no migration tooling. Cost scales unpredictably with connection count. For a $0/month budget, Firebase's free tier is generous but Firestore costs grow with document reads/writes which are high in collaborative editing. | Supabase (PostgreSQL) |
| **MongoDB** | Document model is a poor fit for relational collaborative state (rooms, users, files, permissions). No real-time subscriptions. No Row Level Security. | Supabase (PostgreSQL) |
| **Prisma** | Generated client is large (~20MB+), migration tooling is fragile with Supabase (enum handling, SQL views, RLS integration). Schema-first approach fights against Supabase's DB-first philosophy. | Drizzle ORM |
| **Automerge** | 10x slower than Yjs for loading large documents (1100ms vs 100ms for a 100-page trace). No Monaco editor binding. JavaScript-only (no Rust/WASM core). Smaller ecosystem by 13x npm downloads. | Yjs |
| **CodeMirror 6** | No stable Yjs binding (community binding exists but is less maintained). Less feature-rich for code editing vs Monaco (no IntelliSense, no minimap, no built-in diff). | Monaco Editor |
| **Create React App (CRA)** | Officially deprecated. No updates since 2023. Stuck on Webpack 5. Slow DX. | Vite |
| **Jest** | Slow startup, incompatible configuration with Vite/ESM modules. Uses `ts-jest` which is a compilation bottleneck. | Vitest |
| **node-redis** | Smaller community than ioredis, fewer features (no built-in Cluster support, no Lua script management). `node-redis` v4 was a rewrite that broke all previous patterns. | ioredis |
| **Redux Toolkit** | Unnecessary ceremony for a solo-dev project. 5 files to add a simple state field (slice, reducer, action, selector, dispatch). Zustand achieves the same in 5 lines. | Zustand + TanStack Query |
| **Webpack** | 10x slower HMR than Vite. Complex configuration. Outdated module system (CommonJS chunks). | Vite |
| **Nginx as WS proxy** | Adds a hop and latency for WebSocket traffic. For single-Droplet deployment, Express can serve both HTTP and WebSocket on the same port. Nginx is only needed if scaling to multiple instances. | Express directly (same port for HTTP + WS) |
| **Bull / BullMQ** | Overkill for initial scope. Yjs awareness and room state don't need a job queue. Redis pub-sub (via ioredis) handles real-time message distribution with less complexity. | ioredis pub-sub + setInterval for periodic tasks |

## Stack Patterns by Variant

**If deploying to DigitalOcean single Droplet ($6/mo with Student Pack):**
- Use PM2 cluster mode to utilize all CPU cores (typically 1-2 on basic Droplets)
- Run Express HTTP + WebSocket on same port (no Nginx needed initially)
- PostgreSQL runs on Supabase (free tier) — not on the Droplet
- Redis runs on the Droplet as a Docker container (or managed Upstash free tier for persistence)
- Judge0 CE runs as its own Docker container on the Droplet (Docker-in-Docker or sidecar)
- Keep the entire Node backend in a single process group

**If deploying with $0/month budget (Supabase free + Droplet credit):**
- Supabase free tier: 500 MB PostgreSQL, 50,000 MAU, 2 GB bandwidth — sufficient for ~200 active rooms/day
- Upstash Redis free tier: 10 MB, 1,000 commands/day — use for rate limiting only; drop Yjs awareness persistence
- DO Student Pack: $200 credit = 33 months of basic Droplet ($6/mo)
- Judge0 CE self-hosted on the same Droplet (Docker sidecar)
- WebContainers run in the browser — zero server cost for code execution
- Clerk free tier: 10,000 MAU — sufficient for initial launch

**If budget allows managed services later ($20-50/mo):**
- Upgrade to Upstash Redis paid ($5/mo for 100 MB + 10K commands/day)
- Upgrade to Supabase Pro ($25/mo for 8 GB DB, 100 GB bandwidth)
- Add Nginx as reverse proxy for SSL termination + static file serving
- Split Judge0 CE to a separate small Droplet ($6/mo)

## Version Compatibility

| Package | Compatible With | Notes |
|---------|-----------------|-------|
| `yjs@13.6.x` | `y-websocket@3.0.0` | Stable pairing. Do NOT mix Yjs 13 with `@y/websocket` (v4 is for Yjs 14 — use `y-websocket` v3 with Yjs 13). |
| `yjs@13.6.x` | `y-monaco@latest` | Prior to 2025, y-monaco had compatibility gaps with newer Monaco versions. As of mid-2025, y-monaco works with Monaco 0.50+. |
| `monaco-editor@0.55.x` | `@monaco-editor/react@4.x` | The `@monaco-editor/react` wrapper is the recommended React integration. Ensure you're using v4+ for React 18/19 compatibility. |
| `@supabase/supabase-js@2.110.x` | `drizzle-orm@0.40.x` | Drizzle works directly with `postgres.js` driver; Supabase JS is used for real-time subscriptions and auth only. No conflict — they handle different concerns. |
| `@clerk/clerk-js@5.36.x` | `@clerk/express@latest` | Clerk's Express SDK verifies JWTs from the frontend SDK. Keep versions in sync per Clerk's release notes. |
| `@google/genai@1.x` | Node 22+ | The new GenAI SDK requires Node 18+. Uses fetch() under the hood (Node 18+ has it natively). Compatible with all recent Node versions. |
| `groq-sdk@1.3.x` | Node 22+ | Uses fetch(). Works with any Node 18+. |
| `@webcontainer/api@1.6.x` | Chrome/Edge only | Requires SharedArrayBuffer + cross-origin isolation headers (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`). Does NOT work in Firefox or Safari. Kodepad's spec marks this as expected behavior. |
| `node@22.x` | `ws@8.18.x` | Node 22 ships with native WebSocket client (`WebSocket` global). The `ws` package is still needed for the SERVER side — the native WebSocket is client-only. |
| `redis:7.4` (Docker) | `ioredis@5.11.x` | ioredis 5.x supports Redis 7.x's new commands and RESP3 protocol. |

## Key Decisions Evaluation

The following evaluates the pre-decided stack choices from the spec against current 2025/2026 best practices:

### Confirmed Correct (Keep as-is)

**Yjs CRDT** — Correct choice. Dominant CRDT library with mature ecosystem. Yjs 13.6.31 is the stable release as of July 2026.

**Monaco Editor** — Correct choice. Industry standard. y-monaco binding is mature.

**Supabase (PostgreSQL)** — Correct choice. Free tier is generous, real-time subscriptions are valuable for room discovery. PostgreSQL 17 is the right database.

**Redis** — Correct choice. Essential for pub-sub, caching, rate limiting. No alternative comes close.

**Clerk** — Correct choice. Best developer experience for auth. Free tier (10K MAU) covers initial launch. OAuth (GitHub/Google) + email/password + JWT webhooks are all built in.

**Judge0 CE** — Correct choice. Battle-tested in competitive coding platforms (HackerRank, HackerEarth use variations). Docker-based sandboxing. 40+ languages.

**WebContainers** — Correct choice for JS/TS execution. Zero server cost. Only viable option for in-browser Node.js. Chrome/Edge limitation is acceptable.

**DigitalOcean Droplet** — Correct choice with Student Pack credit. $200 credit = ~33 months of $6/mo basic Droplet.

**Docker Compose** — Correct choice for local dev. Standardizes Judge0, Redis, and PostgreSQL setup.

### Needs Adjustment

**Node.js/Express "monolith"** — The spec says monolith but also specifies `y-websocket-server` (a separate WS server). This creates a split: Express handles HTTP/REST, y-websocket-server handles WS on a **different port**. This is actually a two-process architecture, not a true monolith. Recommendation: embed the WebSocket server INSIDE Express on the same port using the `http.createServer` pattern, so they share port 8080. This simplifies deployment (one PM2 process, one port to expose, no CORS concern for WS upgrade). Only split to separate WS server when >1000 concurrent connections prove it necessary.

**Vite + React** — Confirmed correct. The spec says "React/Vite" but doesn't specify versions. Use React 19 + Vite 6 specifically for latest patterns.

**@google/generative-ai vs @google/genai** — The spec references the older `@google/generative-ai` package. As of May 2025, Google migrated to `@google/genai` as the GA SDK. Use the new package. The architecture (Gemini Flash free for basic, Gemini Pro for premium) remains the same.

**Groq for ghost text** — Confirmed correct. Groq's LPU architecture delivers sub-100ms inference which is critical for inline autocomplete. The `groq-sdk` npm package is the official client.

### Questionable / Needs Phase-Specific Research

**PM2 vs systemd** — For single-Droplet deployment, PM2 adds a Node dependency for process management. systemd (built into every Linux distro) can manage the Node process natively with `journalctl` logging. Phase 1 should consider systemd service files instead. This is a deployment concern, not a code concern.

**Drizzle ORM vs raw SQL with Supabase** — Drizzle is recommended for Kodepad because it provides type safety for migrations and queries while being lightweight. However, for the first phase (MVP with <10 tables), raw SQL + Supabase JS client may be faster to iterate. Consider skipping Drizzle for Phase 1 and adding it in Phase 2 when the schema stabilizes.

**Redis for Yjs awareness persistence** — The spec says Redis for "Yjs awareness" which is partly correct. Yjs awareness (cursor positions, presence) is ephemeral and lives in memory — you don't need Redis for it. However, Yjs document PERSISTENCE (saving the shared document state) should go to PostgreSQL (via Supabase), not Redis. Redis is for pub-sub, rate limiting, and ephemeral cache only.

## Sources

- [Yjs npm](https://www.npmjs.com/package/yjs) — Yjs 13.6.31, confirmed stable 2026-07-08 (confidence: HIGH)
- [y-websocket npm](https://www.npmjs.com/package/y-websocket) — y-websocket 3.0.0 client (confidence: HIGH)
- [Monaco Editor](https://microsoft.github.io/monaco-editor/) — Monaco 0.55.1 (confidence: HIGH)
- [Supabase JS](https://www.npmjs.com/package/@supabase/supabase-js) — supabase-js 2.110.1 (confidence: HIGH)
- [Clerk JS](https://www.npmjs.com/package/@clerk/clerk-js) — clerk-js 5.36.0 (confidence: HIGH)
- [Groq SDK](https://www.npmjs.com/package/groq-sdk) — groq-sdk 1.3.0 (confidence: HIGH)
- [Google GenAI SDK](https://www.npmjs.com/package/@google/genai) — @google/genai 1.5.x GA (confidence: HIGH)
- [WebContainer API](https://www.npmjs.com/package/@webcontainer/api) — @webcontainer/api 1.6.4 (confidence: HIGH)
- [ioredis](https://www.npmjs.com/package/ioredis) — ioredis 5.11.1 (confidence: HIGH)
- [Judge0 CE](https://github.com/judge0/judge0/releases) — Judge0 CE 1.13.1 (confidence: HIGH)
- [Node.js Releases](https://nodejs.org/en/about/previous-releases) — Node 22.x LTS confirmed (confidence: HIGH)
- [Redis Docker](https://hub.docker.com/_/redis/) — Redis 7.4 Docker images (confidence: HIGH)
- [ws npm](https://www.npmjs.com/package/ws) — ws 8.18.x (confidence: HIGH)
- [Yjs vs Automerge comparison](https://www.pkgpulse.com/guides/yjs-vs-automerge-vs-loro-crdt-libraries-2026) — Benchmark and ecosystem comparison (confidence: MEDIUM)
- [Yjs WebSocket Server Guide 2025](https://velt.dev/blog/yjs-websocket-server-real-time-collaboration) — Production scaling patterns for Yjs (confidence: MEDIUM)
- [Judge0 vs Piston vs E2B](https://www.pistack.xyz/posts/self-hosted-code-execution-sandbox-judge0-piston-runtipi-guide-2026/) — Code execution engine comparison (confidence: MEDIUM)
- [Google GenAI SDK docs](https://ai.google.dev/gemini-api/docs/libraries) — GA announcement and migration guide (confidence: HIGH)

---
*Stack research for: Kodepad (browser-based real-time collaborative coding platform)*
*Researched: 2026-07-08*
