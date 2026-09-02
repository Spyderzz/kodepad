# Kodepad — Project Guide

## Project Overview

Kodepad is a browser-based real-time collaborative coding platform combining live code streaming, contributor workflows with diff-preview approval, and college-verified community rooms.

**Core value:** Developers can build together in real time — watching, editing, reviewing, and learning — without leaving the browser.

## Quick Links

- **Project context:** `.planning/PROJECT.md`
- **Requirements:** `.planning/REQUIREMENTS.md`
- **Roadmap:** `.planning/ROADMAP.md`
- **Research:** `.planning/research/SUMMARY.md`
- **State:** `.planning/STATE.md`
- **Config:** `.planning/config.json`

## Current Phase

Phase 5 — MCP Tool Host. Planned; implementing plan 5.1.
Branch: `gsd/phase-05-mcp-tool-host`.

## Roadmap

| # | Phase | Status |
|---|-------|--------|
| 1 | Core Collaboration & Execution | ✅ Complete (8 plans) |
| 2 | Contribution Flow, AI & College | ✅ Complete (6 plans) |
| 3 | Community & Recording | ✅ Complete (6 plans) |
| 4 | Premium Features | ○ Deferred — blocked on Stripe/commercial setup, not on code |
| 5 | MCP Tool Host | ◐ In progress (5 plans) |

## Effort Level

This project uses **ultracode** effort level by default:
- Reasoning effort: `xhigh`
- Dynamic workflow orchestration for substantive tasks
- Adversarial verification, parallel exploration, loop-until-dry patterns
- Token cost is not a constraint — prioritize correctness and thoroughness

## GSD Workflow

This project uses GSD (Guided Software Development) workflow. Key commands:

- `/gsd-discuss-phase 1` — Gather context and clarify approach for Phase 1
- `/gsd-plan-phase 1` — Plan Phase 1 directly
- `/gsd-progress` — Check project progress

## Tech Stack

- **Backend:** Node.js 22 LTS, Express 4.21.x, TypeScript 5.7+
- **Frontend:** React 19, Vite 6, Tailwind 4, Monaco Editor 0.55.x
- **Real-time sync:** Yjs 13.6.x, y-monaco, y-websocket, ws 8.18.x
- **Database:** Supabase (PostgreSQL 17), Redis 7.4.x
- **Auth:** Clerk (GitHub OAuth, Google OAuth, email/password)
- **Code execution:** Judge0 CE v1.13.1+ (isolated Docker), WebContainers 1.6.x (Phase 4)
- **AI:** Google Gemini (`@google/genai` 1.5.x), Groq SDK
- **Infrastructure:** Docker Compose, PM2, DigitalOcean single Droplet
