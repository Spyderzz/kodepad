# Kodepad

Browser-based real-time collaborative coding platform combining live code streaming, contributor workflows with diff-preview approval, and college-verified community rooms.

**Core value:** Developers can build together in real time — watching, editing, reviewing, and learning — without leaving the browser.

---

## Quick Start

### Prerequisites

- Node.js >= 22.0.0
- Docker Desktop (for PostgreSQL, Redis, Judge0 CE)
- npm >= 10.0.0

### Setup

```bash
# 1. Install dependencies
npm install

# 2. Copy environment variables
cp .env.example .env
# Edit .env with your Clerk, Supabase, Judge0, and Groq credentials

# 3. Start infrastructure (PostgreSQL + PgBouncer + Redis)
docker compose up -d

# 4. (Optional) Start Judge0 CE for code execution
docker compose -f docker-compose.judge0.yml up -d

# 5. Start development servers (server + client)
npm run dev
```

The server runs on `http://localhost:3001` and the client on `http://localhost:5173`.

### Optional scaling settings

Four groups of environment variables are empty by default and change nothing until you
fill them in. Each is documented inline in `.env.example`.

| Variable | Effect when set |
|----------|-----------------|
| `SPACES_CDN_URL` | Serves public recording playback from a CDN edge. Segment URLs for a public room are signed against a fixed 15-minute window, so every viewer in that window receives the same URL and only the first request reaches Spaces. Private rooms are never routed through the edge, and objects stay private either way. |
| `SUPABASE_READ_URL` | Sends the lag-tolerant reads — discovery feed, language list, leaderboard display names — to a read replica. Authorization checks, read-after-write paths and webhook sync always use `SUPABASE_URL`. |
| `DATABASE_POOL_URL` | Enables the direct-SQL surface through a transaction-mode pooler. Nothing on the request path uses it: the application talks to Postgres over PostgREST. `docker compose up -d` starts a PgBouncer in transaction mode on `localhost:6432` in front of the local Postgres, so `postgresql://kodepad:kodepad_dev@localhost:6432/kodepad` is a working value in development. |
| `DATABASE_POOL_MAX` and friends | Size and timeouts for that pool. The query timeout is applied by the driver rather than as a `statement_timeout` startup parameter, which a pooler would refuse. |

`DATABASE_URL` is separate and is used only by `npm run migrate`. It needs the direct or
session-mode endpoint (port 5432): the runner holds a session-scoped advisory lock and
wraps each migration in a transaction, and transaction pooling breaks both. Point it at a
pooler and the runner refuses to start unless you pass `npm run migrate -- --allow-pooler`.

`GET /health` reports both additions — `dependencies.supabase_read` is `primary` or
`replica`, and `dependencies.postgres_pool` is `not_configured`, `ok` or `unhealthy`. Only
a configured-but-failing pool makes the endpoint unhealthy.

### Monitoring

Both monitors are optional and inert until their env vars are set — no DSN or license key
means zero network calls and unchanged behaviour.

| Variable | Where | Effect when set |
|----------|-------|-----------------|
| `SENTRY_DSN` | root `.env` | Server-side error tracking and request tracing. Errors flow through `Sentry.setupExpressErrorHandler` before the JSON error handler, so responses are unchanged. |
| `VITE_SENTRY_DSN` | `apps/client/.env` | Client error tracking plus a React error boundary around the app. |
| `NEW_RELIC_LICENSE_KEY` | root `.env` | Node APM for the server. The agent loads via PM2's `node_args` (`-r newrelic --experimental-loader newrelic/esm-loader.mjs`) and reads the key itself; config lives in `newrelic.cjs` at the repo root. |
| `NEW_RELIC_APP_NAME` | root `.env` | Overrides the default APM app name `kodepad-server`. |

VPS infrastructure monitoring (CPU/RAM/disk) runs on the host itself, not in this repo:

```bash
curl -sS https://download.newrelic.com/infrastructure_agent/install/linux.sh | bash
echo "license_key: <your key>" | sudo tee /etc/newrelic-infra.yml
sudo systemctl enable --now newrelic-infra
```

The host shows up under Infrastructure within a few minutes of the service starting.

### Project Structure

```
kodepad/
├── apps/
│   ├── client/          # React 19 + Vite 6 + Tailwind 4
│   └── server/          # Express 4.21 + TypeScript
├── packages/
│   └── shared/          # Shared type definitions
├── docker-compose.yml   # PostgreSQL + PgBouncer + Redis
├── docker-compose.judge0.yml  # Judge0 CE (isolated)
└── ecosystem.config.cjs # PM2 production config
```

### Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start both server and client |
| `npm run dev:server` | Server only (hot reload) |
| `npm run dev:client` | Client only (HMR) |
| `npm run build` | Build all packages |
| `npm run test` | Run all tests |
| `npm run lint` | ESLint check |
| `npm run format` | Prettier format |

---

## Phase 1: Core Collaboration & Execution

**Goal:** Ship a working browser-based real-time collaborative coding environment.

**47 requirements** across: Authentication, Room Management, CRDT Sync, Chat, Code Execution, AI Ghost Text, and Infrastructure.

See [`.planning/ROADMAP.md`](.planning/ROADMAP.md) for the full roadmap.

## Tech Stack

- **Backend:** Node.js 22 LTS, Express 4.21, TypeScript 5.7+, ws 8.18
- **Frontend:** React 19, Vite 6, Tailwind 4, Monaco Editor 0.55
- **Real-time sync:** Yjs 13.6 + y-websocket
- **Database:** Supabase (PostgreSQL 17), Redis 7.4
- **Auth:** Clerk (GitHub OAuth, Google OAuth, email/password)
- **Code execution:** Judge0 CE v1.13.1 (isolated Docker)
- **AI:** Groq SDK (ghost text autocomplete)

## License

MIT
