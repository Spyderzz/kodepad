# REQUIREMENTS & GETTING STARTED GUIDE

Welcome to **Kodepad**! This guide covers everything a developer needs to know to set up, configure, run, test, and contribute to the repository from scratch.

---

## 1. System Requirements & Prerequisites

Ensure the following tools are installed on your machine:

- **Node.js**: `>= 22.0.0` (LTS recommended)
- **npm**: `>= 10.0.0`
- **Docker & Docker Compose**: Docker Desktop (or Linux Docker Engine with Compose plugin) for local database (PostgreSQL 17), Redis (7.4), and PgBouncer services.
- **Git**: For source control and managing workspaces.

---

## 2. External Services Requirements

To run the full feature set (Auth, DB, AI, Execution, Email), you will need API keys/credentials from the following services:

1. **Supabase** (Postgres DB, RLS, Storage)
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
2. **Clerk** (Authentication)
   - `CLERK_SECRET_KEY`
   - `CLERK_PUBLISHABLE_KEY`
   - `CLERK_WEBHOOK_SECRET`
   - Frontend: `VITE_CLERK_PUBLISHABLE_KEY`
3. **Resend** (Transaction & Verification Emails)
   - `RESEND_API_KEY`
   - `RESEND_FROM_EMAIL` (default: `kodepad@ar07xd.com`)
4. **AI Providers** (Ghost Text, Code Explanation & AI Assistance)
   - `GROQ_API_KEY` (Latency-critical ghost text autocomplete)
   - `GEMINI_API_KEY` (Free / Pro tier AI features)
   - `OPENROUTER_API_KEY` (Optional fallback provider)
5. **Code Execution** (Judge0)
   - Default local URL: `http://localhost:2358` (or cloud Judge0 API endpoint)
6. **GitHub OAuth & REST API** (Optional for GitHub repo import)
   - `GITHUB_TOKEN`

---

## 3. Environment Configuration

Create a `.env` file in the root directory (or inside `apps/server/` and `apps/client/`) using the structure below:

### `apps/server/.env` (or root `.env`)

```env
# Server Configuration
PORT=3001
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173
TRUST_PROXY=0

# Supabase Credentials
SUPABASE_URL=https://your-supabase-project.supabase.co
SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Clerk Authentication
CLERK_SECRET_KEY=sk_test_...
CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_WEBHOOK_SECRET=whsec_...

# Resend Email Service
RESEND_API_KEY=re_...
RESEND_FROM_EMAIL=kodepad@ar07xd.com

# AI Keys & Settings
GROQ_API_KEY=gsk_...
GROQ_MODEL=llama3-70b-8192
GEMINI_API_KEY=AIzaSy...
GEMINI_FREE_MODEL=gemini-2.0-flash
GEMINI_PRO_MODEL=gemini-2.0-pro
OPENROUTER_API_KEY=sk-or-v1-...
AI_KEYS_MASTER_KEY=0000000000000000000000000000000000000000000000000000000000000000

# Local Infrastructure (Docker Services)
DATABASE_POOL_URL=postgres://kodepad:kodepad_dev@localhost:6432/kodepad
REDIS_URL=redis://localhost:6379
JUDGE0_URL=http://localhost:2358

# Optional GitHub Integration
GITHUB_TOKEN=ghp_...
```

### `apps/client/.env`

```env
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
```

---

## 4. Local Setup & Quick Start

Follow these steps to get your local environment running:

### Step 1: Install Dependencies
Install all workspace dependencies across shared packages, client, and server:
```bash
npm install
```

### Step 2: Start Infrastructure Services (Postgres, PgBouncer, Redis)
Launch background services via Docker Compose:
```bash
docker compose up -d
```
*(Verify Postgres is running on `:5432`, PgBouncer on `:6432`, and Redis on `:6379`)*

### Step 3: Run Database Migrations
Apply database schema and migrations to your Postgres instance:
```bash
npm run migrate
```

### Step 4: Launch Development Servers
Start both backend (Express/WS on `:3001`) and frontend (Vite/React on `:5173`) concurrently:
```bash
npm run dev
```

Visit **http://localhost:5173** in your browser.

---

## 5. Useful Scripts Reference

| Command | Description |
|---|---|
| `npm run dev` | Runs client and server in dev mode with live reload |
| `npm run dev:server` | Starts Express & WebSocket backend only (`:3001`) |
| `npm run dev:client` | Starts Vite React frontend only (`:5173`) |
| `npm run build` | Builds `@kodepad/shared`, `@kodepad/server`, and `@kodepad/client` |
| `npm run typecheck` | Runs TypeScript compilation check across server and client |
| `npm run test` | Executes test suites for server and client |
| `npm run test:server` | Runs server unit/integration tests with Vitest |
| `npm run migrate` | Executes DB migrations against Postgres |
| `npm run lint` | Runs ESLint on TypeScript files |
| `npm run format:check` | Verifies code formatting with Prettier |

---

## 6. Monorepo Project Architecture

```
kodepad/
├── apps/
│   ├── client/              # React 19 + Vite + Tailwind CSS v4 + Monaco Editor
│   └── server/              # Node.js + Express + Yjs WebSockets + Supabase + MCP Host
├── packages/
│   └── shared/              # Shared TS interfaces, types, constants, and schemas
├── docker-compose.yml       # Local infrastructure (Postgres 17, PgBouncer, Redis 7.4)
├── REQUIREMENTS.md          # Setup, requirements, and dev environment guide (this file)
└── package.json             # Root workspace package.json
```

---

## 7. Troubleshooting & FAQs

- **Vite Client proxy issue:** Ensure `apps/server` is running on port `3001` so `/api` and `/ws` HTTP/WebSocket requests proxy correctly from `http://localhost:5173`.
- **Database Connection Error:** Verify Docker containers are active using `docker ps`. If running migrations, ensure your `DATABASE_URL` targets port `5432` directly (PgBouncer in transaction mode on `:6432` does not support session prepared statements during DDL migrations).
- **AI features failing:** Check that `GROQ_API_KEY` and `GEMINI_API_KEY` are defined in your server environment variables.
