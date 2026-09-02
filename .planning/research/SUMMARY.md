# Project Research Summary

**Project:** Kodepad
**Domain:** Browser-based real-time collaborative coding platform
**Researched:** 2026-07-08
**Confidence:** HIGH

## Executive Summary

Kodepad is a browser-based real-time collaborative coding platform combining live code streaming, contribution workflows with diff-preview approval, and college-verified community rooms. The research confirms the pre-decided architecture (Yjs CRDT + Node.js/Express monolith + Supabase + Redis) is correct for a solo developer targeting $0/month infrastructure cost — with two critical corrections: the Google AI SDK has been migrated (`@google/genai` v1.5.x replaces the deprecated `@google/generative-ai`), and the WebSocket server should be embedded in Express (single port, single PM2 process) rather than run as a separate service.

The key recommendation is **build in 4 phases, start with the CRDT relay infrastructure before any feature work.** Phase 1 must establish: room lifecycle, Yjs sync, Clerk auth, spectator delay (must be structural from day one), Judge0 CE execution (with security isolation), and Groq ghost-text autocomplete. The contribution/approval flow with shadow documents (Phase 2) depends directly on stable room lifecycle from Phase 1.

**Highest risk:** Judge0 CE sandbox escape (three CVEs at CVSS 10.0/9.1 before v1.13.1). Mitigation requires: pinned version, separate Docker network, non-privileged mode, authenticated proxy, and never exposing the Judge0 API directly.

## Key Findings

### Recommended Stack

The research confirms the pre-decided stack is sound with some important refinements. Yjs 13.6.x is the correct CRDT choice (13x more downloads than Automerge, 10x faster on large documents, mature Monaco binding). The key correction is using `@google/genai` v1.5.x (GA since May 2025) instead of the deprecated `@google/generative-ai`. Drizzle ORM 0.40.x is recommended over Prisma for Supabase integration (no generated client, natural RLS support).

**Critical stack corrections to the spec:**
- **Embed WebSocket in Express** (single port via `http.createServer`) rather than running y-websocket-server as a separate process — simplifies deployment to one PM2 process
- **Use `@google/genai` v1.5.x** not the deprecated `@google/generative-ai`
- **Redis for pub-sub + rate limiting + session cache** — Yjs awareness (cursors/presence) is ephemeral in-memory, not Redis-persisted
- **SSE for AI responses, WebSocket for CRDT** — separate channels prevent AI traffic from competing with sync updates

**Core technologies:** Node.js 22 LTS, Express 4.21.x, React 19, Vite 6, TypeScript 5.7+, Monaco Editor 0.55.x, Yjs 13.6.x, PostgreSQL 17 (Supabase), Redis 7.4.x, WebSocket (ws 8.18.x), Docker Compose.

### Expected Features

**Table stakes (must have):** Real-time collaborative editing (Yjs CRDT + y-monaco), multi-file editor with file tree, cursor awareness and presence, code execution (Judge0 CE for 10+ languages), user accounts with OAuth (Clerk), room creation and sharing, in-room chat, syntax highlighting (Monaco), session persistence.

**Differentiators (competitive advantage):** Spectate with configurable delay (5-60s, default 7s), contribution/approval flow with shadow documents, college-verified communities, line-range locks, session recording and replay, AI assistance with visual labeling (amber gutter icon), Showcase mode (publish recordings as tutorials), challenge rooms for interviews.

**Anti-features (do not build):** Mobile code editing, native apps, full Git clone/push/pull in browser, in-app video/voice chat, shared terminal, Replit-style autonomous AI agent, social feed/timeline, auto-scaling infrastructure.

### Architecture Approach

Hub-and-spoke CRDT relay is the standard pattern: a central server relays binary Yjs updates between clients. The critical architectural insight from research is that Kodepad needs **two broadcast paths** — immediate for collaborators, delayed (5-60s) for spectators. This must be server-enforced at the Yjs relay level, not client-enforced, because spectators can lie about their clock.

The session recording architecture is naturally event-sourced: Yjs binary updates are already an append-only log. Persist them to Supabase and replay into a fresh Y.Doc for perfect reconstruction. Timeline scrubbing = filtering updates by timestamp.

**Major components:** Client Layer (Monaco + Yjs SDK + React), Gateway Layer (Express + WS + Clerk auth), Yjs Server Layer (Y.Doc pool + awareness relay + persistence hooks), Service Layer (Judge0 executor, AI router, session recorder, college verification), Redis Layer (pub/sub, rate limiting, cache), Supabase (users, rooms, sessions, colleges).

### Critical Pitfalls

1. **Judge0 CE sandbox escape (CVSS 10.0)** — Three critical CVEs in versions before 1.13.1. Pin to v1.13.1+, isolate on separate Docker network, never use `--privileged`, never expose API directly. Phase 1 mitigation.

2. **Yjs silent CRDT corruption under 3+ concurrent editors** — Specific API misuses cause irreversible data loss: using `new Y.Map()` instead of `doc.getMap()`, mutating objects after `set()`, missing `trackedOrigins` on undo. Must test with automated concurrent scenarios from day one. Phase 1 mitigation.

3. **Spectate delay awareness leak** — If cursor/selection data isn't also delayed, real-time state leaks via side channel. Both document state AND awareness must be buffered. Phase 1 mitigation.

4. **Gemini free tier exhaustion (10-15 RPM / 1,500 RPD)** — Exhausted by 5-6 active users in under 30 minutes. Must implement AI request queuing, caching, and prioritization from Phase 1. Phase 1-2 mitigation.

5. **Session recording storage cost** — Will fill a 25GB Droplet within 3-6 weeks if stored locally. Must use object storage (DigitalOcean Spaces) from Phase 2. Phase 2 mitigation.

## Implications for Roadmap

### Phase 1: Core Collaboration & Execution (MVP)
**Rationale:** Everything depends on the Yjs relay and room lifecycle. Without reliable real-time editing, user accounts, code execution, and spectating, no user will stay. This phase establishes the entire foundation.
**Delivers:** Real-time collaborative editing (single-file), room creation/sharing, Clerk auth + anonymous spectating, Yjs presence/cursors, in-room chat with emoji, Judge0 CE code execution (security-isolated), Groq ghost-text autocomplete, spectator delay (7s default), room persistence, line-range locks.
**Addresses:** All table-stakes features + 2 differentiators (spectate delay, ghost text AI).
**Avoids:** CRDT corruption (automated concurrency tests from day one), Judge0 escape (pinned version, isolated network), awareness leak (delay applies to both doc + cursors), AI rate limits (implement request queuing).
**Duration:** ~12 weeks

### Phase 2: Contribution Flow & Multi-File
**Rationale:** Shadow documents require stable room lifecycle from Phase 1 and multi-file editor support. This phase adds the signature Kodepad contribution flow — request, shadow doc, diff review, approve/reject — plus AI features and college foundations.
**Delivers:** Multi-file editor with file tree, contribution/approval flow (shadow docs, diff review), AI explain + fix suggestions (Gemini Flash, amber gutter icon), GitHub import (public repos), room discovery feed, college verification (email + institution-initiated).
**Uses:** Yjs YMap for file metadata (built on Phase 1 CRDT foundation), Gemini Flash for AI (now safe behind request queuing from Phase 1), Resend for verification email.
**Implements:** Service layer modules (contribution, AI routing, college verification, GitHub import).
**Avoids:** Session recording storage cost (deferred to Phase 3 — not storing recordings yet).
**Duration:** ~10 weeks

### Phase 3: Community & Recording
**Rationale:** College system needs user base from Phases 1-2. Session recording needs feature completeness before it's useful. This phase builds community features around the existing collaboration core.
**Delivers:** Session recording + replay with timeline scrubbing, college leaderboards + events, public profiles with coding stats, AI-generation report export, challenge rooms (interview mode), Showcase mode (publish tutorials).
**Uses:** Object storage (DO Spaces) for recordings, Yjs event sourcing for replay, PDF generation for AI reports.
**Implements:** Session recorder service, college events module, profile/portfolio module.
**Avoids:** WebContainers complexity (deferred), billing infrastructure (deferred).
**Duration:** ~8 weeks

### Phase 4: Premium Features
**Rationale:** Pro tier requires the full feature set to be meaningful. Billing only makes sense when there's enough value to pay for.
**Delivers:** WebContainers for JS/TS multi-file projects, Gemini Pro AI features (code generation from comments, security scanning), private repo import, Stripe billing with Pro tier, spectator-to-collaborator auto-promotion.
**Uses:** WebContainer API 1.6.x (SharedArrayBuffer), Stripe Checkout, Gemini Pro (paid tier).
**Implements:** Billing module, WebContainer execution integration, Pro tier gating.
**Duration:** ~6 weeks

**Total: ~36 weeks**

### Phase Ordering Rationale

- **Phase 1 first** because Yjs relay and room lifecycle are prerequisites for everything else. The dual-path broadcast (immediate for collaborators, delayed for spectators) must be structural from day one — retrofitting delay later is a rewrite.
- **Phase 2 before Phase 3** because contribution flow (Kodepad's signature feature) depends on multi-file support and stable room lifecycle. College verification needs only basic user accounts from Phase 1.
- **Phase 3 before Phase 4** because session recording + college community features create the engagement that justifies a Pro tier. Billing without engaged users is pointless.
- **Phase 4 last** because WebContainers, Pro AI, and Stripe integration are high-complexity features that benefit from a stable platform. They also provide the revenue model once user base exists.

### Research Flags

Phases needing deeper research during planning:
- **Phase 2:** Judge0 CE production hardening and network isolation details. Gemini API integration patterns (SSE streaming, error handling, rate limit backoff).
- **Phase 3:** Session recording storage sizing (unknown rrweb MB/min per coding session — needs prototype measurement). DO Spaces integration and compression trade-offs.
- **Phase 4:** WebContainers 1.6.x header requirements (SharedArrayBuffer + COOP/COEP conflict with Clerk CDN). Stripe webhook idempotency patterns.

Phases with standard patterns (skip research-phase):
- **Phase 1:** Clerk auth integration, Yjs y-websocket setup, Express middleware patterns are well-documented.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | All major package versions confirmed via npm/GitHub within last 30 days. Yjs 13.6.x dominance confirmed. `@google/genai` verified as correct SDK. |
| Features | HIGH | Feature categories derived from competitive analysis of Replit, CodeSandbox, VS Code Live Share, CoderPad, and GitHub. High confidence in table stakes vs differentiators. |
| Architecture | HIGH | Hub-and-spoke CRDT relay is the standard pattern used by all major collaborative editors. YDoc forking for shadow docs is a natural CRDT pattern. |
| Pitfalls | HIGH | Judge0 CVEs are documented with CVE IDs. Yjs corruption patterns confirmed by multiple authoritative sources. Gemini rate limits from official docs. |

**Overall confidence:** HIGH

### Gaps to Address

- **rrweb storage sizing:** No reliable data on MB/min for coding sessions. Plan to prototype in Phase 2 and measure actual storage needs before Phase 3 builds recording.
- **Gemini free tier soft caps:** Google's terms say "no rate limits" but practical experience suggests undocumented limits. Build Phase 1 AI with monitoring and configurable backends so we can switch to Groq or a local model if needed.
- **WebContainers header conflicts:** SharedArrayBuffer requires COOP/COEP headers which may conflict with Clerk CDN or Supabase SDK. Needs prototyping in Phase 3 before Phase 4 commits.
- **Yjs document repair:** No built-in mechanism for corrupted CRDT state. Need snapshot-based recovery strategy — research during Phase 1 implementation.

## Sources

### Primary (HIGH confidence)
- Yjs 13.6.x npm and GitHub — version, downloads, ecosystem status
- Judge0 CE 1.13.1 CVE advisories (CVE-2024-28185, CVE-2024-28189, CVE-2024-29021)
- `@google/genai` 1.5.x official docs — GA announcement May 2025
- Clerk JS 5.36.x documentation — webhook patterns, JWT middleware
- StackBlitz WebContainers 1.6.x — SharedArrayBuffer requirements
- Supabase free tier limits — 500 MB DB, 50K MAU
- Gemini API rate limits — 10-15 RPM for Flash free tier

### Secondary (MEDIUM confidence)
- Drizzle ORM vs Prisma for Supabase — community consensus on RLS compatibility
- y-websocket-server v4.0.0-rc.2 compatibility with Yjs 13.x
- Session recording storage estimates — community experience with rrweb

---
*Research completed: 2026-07-08*
*Ready for roadmap: yes*
