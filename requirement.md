# Kodepad Quick Setup & Installation Guide

This guide provides a one-click automated setup and step-by-step instructions to install all required dependencies, launch local infrastructure, run database migrations, and start the development servers for **Kodepad**.

---

## ⚡ Quick Start (One-Click Automated Setup)

Run the command corresponding to your operating system from the project root:

### macOS / Linux (Bash)
```bash
cp .env.example apps/server/.env && cp .env.example apps/client/.env.local && npm install && docker compose up -d && npm run migrate && npm run dev
```

### Windows (PowerShell)
```powershell
Copy-Item .env.example apps/server/.env; Copy-Item .env.example apps/client/.env.local; npm install; docker compose up -d; npm run migrate; npm run dev
```

---

## 📋 Prerequisites

Ensure the following prerequisites are installed before running the setup:

| Tool | Required Version | Purpose |
| --- | --- | --- |
| **Node.js** | `>= 22.0.0` (LTS) | JavaScript runtime environment |
| **npm** | `>= 10.0.0` | Node package manager |
| **Docker Desktop** | Latest (with Compose v2) | Runs local Postgres 17, PgBouncer, Redis 7.4, and optional Judge0 |
| **Git** | Latest | Source control management |

---

## 🛠️ Step-by-Step Installation

If you prefer executing the setup step-by-step:

### 1. Clone the Repository & Navigate to Root
```bash
git clone https://github.com/your-org/kodepad.git
cd kodepad
```

### 2. Environment Variables Configuration
Copy the environment template files for server and client:
```bash
# Server configuration
cp .env.example apps/server/.env

# Client configuration
cp .env.example apps/client/.env.local
```

> **Note:** Update `apps/server/.env` and `apps/client/.env.local` with your actual API keys (Clerk, Supabase, Groq, Gemini) for full operational functionality.

### 3. Install Monorepo Dependencies
Install dependencies for all workspace packages (`apps/client`, `apps/server`, `packages/shared`):
```bash
npm install
```

### 4. Start Local Infrastructure
Start PostgreSQL, PgBouncer, and Redis containers in detached mode:
```bash
docker compose up -d
```
*(Optional: To enable the Judge0 code execution engine, also run `docker compose -f docker-compose.judge0.yml up -d`)*

### 5. Run Database Migrations
Apply PostgreSQL database schema and migrations:
```bash
npm run migrate
```

### 6. Launch Development Servers
Start backend Express/WebSocket server (`:3001`) and frontend Vite/React server (`:5173`) concurrently:
```bash
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## 🚀 Key Commands Summary

| Task | Command |
| --- | --- |
| **Start Dev App** | `npm run dev` |
| **Build Project** | `npm run build` |
| **Run Migrations** | `npm run migrate` |
| **Run Tests** | `npm run test` |
| **Type Check** | `npm run typecheck` |
| **Lint & Format** | `npm run lint` / `npm run format` |
| **Stop Infrastructure** | `docker compose down` |
