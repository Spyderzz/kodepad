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

# 3. Start infrastructure (PostgreSQL + Redis)
docker compose up -d

# 4. (Optional) Start Judge0 CE for code execution
docker compose -f docker-compose.judge0.yml up -d

# 5. Start development servers (server + client)
npm run dev
```

The server runs on `http://localhost:3001` and the client on `http://localhost:5173`.

### Project Structure

```
kodepad/
├── apps/
│   ├── client/          # React 19 + Vite 6 + Tailwind 4
│   └── server/          # Express 4.21 + TypeScript
├── packages/
│   └── shared/          # Shared type definitions
├── docker-compose.yml   # PostgreSQL + Redis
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
