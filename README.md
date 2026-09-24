<div align="center">

# ⚡ Kodepad

**High-Performance Browser-Based Real-Time Collaborative Coding & Streaming Platform**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7+-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-6.0-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.0-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Monaco Editor](https://img.shields.io/badge/Monaco_Editor-0.55-007ACC?style=for-the-badge&logo=visualstudiocode&logoColor=white)](https://microsoft.github.io/monaco-editor/)
[![Yjs CRDT](https://img.shields.io/badge/Yjs-CRDT_Sync-E9573F?style=for-the-badge&logo=webrtc&logoColor=white)](https://yjs.dev)
[![Node.js](https://img.shields.io/badge/Node.js-22_LTS-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-4.21-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_17-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![Redis](https://img.shields.io/badge/Redis-7.4_Pub--Sub-FF4438?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io)
[![Clerk](https://img.shields.io/badge/Clerk-Auth_&_JWT-6C47FF?style=for-the-badge&logo=clerk&logoColor=white)](https://clerk.com)
[![Judge0](https://img.shields.io/badge/Judge0_CE-Sandbox_Execution-4B5563?style=for-the-badge&logo=gnubash&logoColor=white)](https://judge0.com)
[![Gemini](https://img.shields.io/badge/Google_Gemini-1.5_Flash_/_Pro-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)](https://deepmind.google/technologies/gemini/)
[![Groq](https://img.shields.io/badge/Groq-Ultra--Fast_Ghost_Text-F55036?style=for-the-badge&logo=fastapi&logoColor=white)](https://groq.com)
[![Docker](https://img.shields.io/badge/Docker-Containerized-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://docker.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)

*Watch, build, review, and learn together in real time — combining live streaming, conflict-free collaborative editing, and GitHub-style contributor diff reviews without leaving the browser.*

</div>

---

## 📖 Overview

**Kodepad** is a modern, web-first collaborative workspace engineered for the next generation of software developers, students, educators, and open-source communities. It bridges the gap between **live code broadcasting (Twitch)**, **multi-cursor real-time editing (VS Code Live Share)**, and **permission-gated contribution workflows (GitHub Pull Requests)**.

Powered by **Yjs Conflict-free Replicated Data Types (CRDT)** over WebSockets and coupled with **Monaco Editor**, Kodepad guarantees deterministic, conflict-free state synchronization across complex multi-file workspaces. Whether hosting a campus coding hackathon, running technical interview pair-programming, or streaming code to thousands of spectators, Kodepad delivers zero-latency peer awareness, isolated sandbox execution, and deep AI-assisted development.

---

## ✨ Key Features & Capabilities

### ⚡ Real-Time Collaboration & CRDT Engine
* **Conflict-Free Multi-File Sync:** Sub-millisecond text document synchronization across arbitrary directory trees via Yjs CRDTs and `y-websocket`.
* **Monaco Editor Integration:** Industry-grade editing experience with VS Code keybindings, syntax highlighting, multi-cursor awareness, and live user selection carousels.
* **Line-Range Lock Enforcement:** Room owners and moderators can lock critical code sections or functions to prevent unintentional modifications during live demos.
* **Low-Latency Presence:** Real-time user cursor tracking, awareness beacons, and live in-room presence powered by Redis memory stores.

### 🛡️ Contributor Workflow & Shadow-Doc Diff Review
* **Shadow Workspace Sandbox:** Spectators can fork a private, isolated "shadow document" in the browser without polluting the master room state.
* **Visual Diff Inspector:** Room owners inspect proposed modifications via an intuitive side-by-side / inline Monaco diff viewer before merging.
* **One-Click Merge & Elevation:** Approve changes with atomic CRDT patch merges, or promote high-trust contributors directly to full real-time collaborators.

### 🚀 Isolated Multi-Language Code Execution
* **Judge0 CE Docker Sandbox:** Run standalone files in 40+ programming languages (Python, C++, Java, Rust, Go, TypeScript, etc.) with configurable CPU, memory, and wall-time ceilings.
* **In-Browser WebContainers Runtime:** Instant zero-server Node.js execution and terminal emulation directly inside Chromium-based browsers using WebAssembly.
* **Real-time Output Streaming:** Capture stdout, stderr, execution metadata, and compile warnings instantly in an integrated console dock.

### 🤖 Dual AI Engine & Smart Autocomplete
* **Groq Low-Latency Ghost Text:** Sub-100ms inline code completions generated on-the-fly as you type.
* **Google Gemini 1.5 Integration:** Conversational code explanations, intelligent bug diagnostic fixes, automated unit test generation, and session summaries via Server-Sent Events (SSE).
* **Academic Integrity Watermarking:** Visual amber gutter icons tag AI-generated suggestions, backed by downloadable session provenance reports.

### 🎓 College & University Community Hubs
* **Domain-Verified Campus Hubs:** Academic email verification (`.edu`, university domains) with automated DNS/OTP checks to unlock verified student circles.
* **Campus Competitions & Leaderboards:** Weekly algorithmic challenges, room activity scores, and campus-wide coding leaderboards.
* **Challenge & Interview Rooms:** Time-boxed test suites, hidden evaluation cases, and automated scorecards for mock interviews and hackathons.

### 📹 Live Spectator Broadcast & Session Replay
* **Configurable Spectator Delay Buffer:** Prevent competitive coding screen-cheating with an adjustable 5s–60s broadcast delay buffer.
* **CRDT Session Recording & Playback:** Lightweight binary session recording with scrubbable interactive playback timelines and tutorial showcase exports.
* **Integrated Interactive Chat:** Markdown-supported in-room chat with emoji reactions, system events, and role badges.

---

## 🏗️ System Architecture

Kodepad leverages a decoupled, reactive monorepo architecture built for high concurrency and resilient multi-client state replication.

```mermaid
graph TB
    subgraph Frontend["Frontend Client (React 19 + Vite 6)"]
        UI[Tailwind 4 + Glass UI]
        Monaco[Monaco Editor 0.55]
        YMonaco[y-monaco Binding]
        Shadow[Shadow Doc Engine]
        WebWorker[WebContainers WASM]
    end

    subgraph Gateway["Backend Application Gateway (Express 4.21 + Node.js 22 LTS)"]
        HTTP[REST & SSE API]
        WS[WebSocket Hub (ws 8.18)]
        Auth[Clerk JWT & Webhook Verifier]
        YjsHub[Yjs CRDT Document Room Sync]
        DelayBuffer[Spectator Ring Buffer (5-60s)]
    end

    subgraph State["State & Persistence Layer"]
        Redis[(Redis 7.4 Cluster<br/>Cache / Pub-Sub / Awareness)]
        PgBouncer[PgBouncer Pooler]
        Postgres[(Supabase PostgreSQL 17<br/>Row-Level Security)]
        S3[S3 / Spaces CDN<br/>Session Recordings]
    end

    subgraph Engines["Execution & Intelligence Engines"]
        Judge0[Judge0 CE Docker Container<br/>40+ Compiled Languages]
        Gemini[Google Gemini 1.5<br/>Explanation & Fixes]
        Groq[Groq LPU Engine<br/>Sub-100ms Ghost Text]
    end

    UI -->|Clerk Auth / REST| HTTP
    Monaco --> YMonaco
    YMonaco -->|Yjs Sync Protocol| WS
    Shadow -->|Diff Review Submission| HTTP
    
    HTTP --> Auth
    HTTP --> PgBouncer --> Postgres
    HTTP --> S3
    WS --> YjsHub
    YjsHub --> DelayBuffer
    YjsHub <--> Redis
    
    HTTP -->|Code Run Request| Judge0
    HTTP -->|SSE AI Stream| Gemini
    HTTP -->|Fast Autocomplete| Groq
```

---

## 🔄 Room Lifecycle & Contribution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Contributor as Contributor / Spectator
    participant Client as Kodepad Client
    participant Server as Yjs Server / Redis
    actor Owner as Room Owner / Host

    Note over Contributor,Owner: Live Collaborative Session
    Contributor->>Client: Fork active document into Shadow Doc
    Contributor->>Client: Write isolated code modifications
    Contributor->>Server: Submit Contribution Request with Diff Patch
    Server->>Owner: Notify Owner of Pending Contribution
    Owner->>Client: Open Monaco Side-by-Side Diff Review
    alt Approve Contribution
        Owner->>Server: Accept & Merge Diff
        Server->>Server: Apply CRDT Transaction to Master Doc
        Server-->>Contributor: Notify Approved & Merge Synced
        Server-->>Owner: Optional: Elevate Contributor to Collaborator
    else Reject Contribution
        Owner->>Server: Reject with Feedback
        Server-->>Contributor: Return Rejection Notice
    end
```

---

## 👥 Room Roles & Permission Matrix

| Capability | 👑 Owner | 🛠️ Collaborator | 💡 Contributor | 👁️ Spectator | 🤖 Anonymous |
|:---|:---:|:---:|:---:|:---:|:---:|
| **Direct Real-Time Editing** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Multi-File Navigation** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Run Code (Judge0 / WebContainer)** | ✅ | ✅ | ✅ (Shadow) | ❌ | ❌ |
| **Line-Range Lock Management** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Inspect & Merge Contributor Diffs**| ✅ | ❌ | ❌ | ❌ | ❌ |
| **Submit Contribution Diff** | — | — | ✅ | ✅ | ❌ |
| **Room Settings & Kick/Ban** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **In-Room Chat & Reactions** | ✅ | ✅ | ✅ | ✅ | ❌ (View only) |
| **Spectate with Zero Delay** | ✅ | ✅ | Configurable | Delay Buffered | Delay Buffered |

---

### 📊 Monitoring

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

---

## 📁 Repository Structure

```
kodepad/
├── apps/
│   ├── client/                  # Frontend Application (React 19, Vite 6, Tailwind 4)
│   │   ├── src/
│   │   │   ├── components/      # Monaco Editor, DiffReview, Chat, FileTree, Layout
│   │   │   ├── hooks/           # useMultiFile, useYjs, useAwareness, useCodeExecution
│   │   │   ├── pages/           # Room, Dashboard, CollegeHub, ChallengeView, Profile
│   │   │   └── services/        # API clients, WebSockets, Clerk auth
│   │   └── package.json
│   │
│   └── server/                  # Backend Application (Node.js 22 LTS, Express 4.21)
│       ├── src/
│       │   ├── db/              # Supabase Client, Migrations, Connection Pooling
│       │   ├── routes/          # Rooms, Auth, Contributions, College, AI, Execution
│       │   ├── services/        # Redis, Judge0, Gemini, Groq, Leaderboard, Mail
│       │   ├── ws/              # Yjs CRDT Sync, Chat, Awareness, Spectator Delay
│       │   └── index.ts         # Server Bootstrap & WebSocket Gateway
│       └── package.json
│
├── packages/
│   └── shared/                  # Shared TypeScript Contracts, Enums & Types
│
├── docker-compose.yml           # Local Database (PostgreSQL 17), PgBouncer, Redis 7.4
├── docker-compose.judge0.yml    # Self-Hosted Judge0 CE Isolated Execution Sandbox
├── ecosystem.config.cjs         # PM2 Cluster Production Configuration
└── package.json                 # Monorepo Workspace Configuration
```

---

## ⚙️ Quick Start & Local Setup

### Prerequisites
* **Node.js** `>= 22.0.0`
* **npm** `>= 10.0.0`
* **Docker Desktop** (for PostgreSQL, PgBouncer, Redis, and Judge0 CE)
* Accounts for **Clerk**, **Supabase**, **Groq**, and **Google AI Studio** (Free tiers)

### 1️⃣ Clone the Repository
```bash
git clone https://github.com/Spyderzz/kodepad.git
cd kodepad
```

### 2️⃣ Install Monorepo Dependencies
```bash
npm install
```

### 3️⃣ Configure Environment Variables
Copy the template and fill in your service credentials:
```bash
cp .env.example .env
```

```env
# Application Server
PORT=3001
NODE_ENV=development
CLIENT_URL=http://localhost:5173

# Authentication (Clerk)
CLERK_SECRET_KEY=sk_test_...
CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_WEBHOOK_SECRET=whsec_...

# Database (Supabase / Postgres)
DATABASE_URL=postgresql://kodepad:kodepad_dev@localhost:5432/kodepad
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=ey...

# High-Performance Memory & Pub-Sub
REDIS_URL=redis://localhost:6379

# AI Engines
GROQ_API_KEY=gsk_...
GEMINI_API_KEY=AIzaSy...

# Isolated Code Execution
JUDGE0_API_URL=http://localhost:2358
JUDGE0_AUTH_TOKEN=
```

### 4️⃣ Start Infrastructure Services
Launch PostgreSQL, PgBouncer, and Redis in background containers:
```bash
docker compose up -d
```

*(Optional: Start Judge0 CE for isolated local code execution)*
```bash
docker compose -f docker-compose.judge0.yml up -d
```

### 5️⃣ Run Database Migrations
```bash
npm run migrate
```

### 6️⃣ Launch Development Environment
```bash
npm run dev
```
* The **Frontend Client** will be live at `http://localhost:5173`
* The **Backend Server & WS Gateway** will be live at `http://localhost:3001`

---

## 🚀 Advanced Scaling & Production Settings

Kodepad supports enterprise-ready scalability knobs that activate seamlessly when provisioned:

| Environment Variable | Description & Operational Impact |
|:---------------------|:---------------------------------|
| `DATABASE_POOL_URL` | Connects direct SQL analytics queries via a transaction-mode **PgBouncer** connection pooler (e.g., port 6432) to support thousands of concurrent connections. |
| `DATABASE_POOL_MAX` | Defines max pool sizing, idle thresholds, and statement timeout safety limits per worker process. |
| `SUPABASE_READ_URL` | Routes high-throughput, lag-tolerant queries (discovery feeds, public leaderboard aggregations) to read replicas. |
| `SPACES_CDN_URL` | Serves public session recording segments via an edge CDN with 15-minute signature deduplication windows. |

---

## 🧪 Testing & Code Quality

Kodepad maintains a rigorous test suite spanning unit tests, API integration tests, and CRDT synchronization assertions.

```bash
# Run all unit and integration test suites
npm run test

# Run server-specific or client-specific tests
npm run test:server
npm run test:client

# Typecheck workspace TypeScript packages
npm run typecheck

# Lint and verify code styling
npm run lint
npm run format:check
```

---

## 📈 Activity & Contribution Graph

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Spyderzz/kodepad/output/github-contribution-grid-snake-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Spyderzz/kodepad/output/github-contribution-grid-snake.svg">
  <img alt="Contribution Snake Animation" src="https://raw.githubusercontent.com/Spyderzz/kodepad/output/github-contribution-grid-snake.svg">
</picture>

</div>

---

## 📄 License

This project is open-source software licensed under the [MIT License](LICENSE).

---

## 👤 Author

[![GitHub](https://img.shields.io/badge/GitHub-Spyderzz-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Spyderzz)

<div align="center">
⭐ **If you find Kodepad useful, give the repository a star!** ⭐

*Built with ❤️ for developers, students, and open-source communities*
</div>
