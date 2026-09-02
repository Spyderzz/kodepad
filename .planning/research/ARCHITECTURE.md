# Architecture Research

**Domain:** Browser-based real-time collaborative coding platform
**Researched:** 2026-07-08
**Confidence:** HIGH

## Standard Architecture

### System Overview

Real-time collaborative coding platforms (Replit, CodeSandbox, VS Code Live Share) converged on a layered hub-and-spoke architecture with five distinct layers. Kodepad follows the same pattern.

```
┌──────────────────────────────────────────────────────────────────┐
│                      CLIENT LAYER (Browser)                       │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │  Monaco   │  │  File    │  │ Collab   │  │  Code Exec       │  │
│  │  Editor   │  │  Tree    │  │ Widgets  │  │  (WebContainer   │  │
│  │          │  │          │  │ (Chat,   │  │   + Judge0 Out)  │  │
│  │          │  │          │  │  Users)  │  │                  │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘  │
│       │             │             │                  │            │
│  ┌────┴─────────────┴─────────────┴──────────────────┴─────────┐  │
│  │            Yjs Client SDK Layer                               │  │
│  │  ┌───────────┐  ┌───────────┐  ┌─────────────────────────┐  │  │
│  │  │ Y.Doc     │  │ Awareness │  │ y-websocket Provider    │  │  │
│  │  │ (CRDT     │  │ (cursors, │  │ (binary update sync     │  │  │
│  │  │  state)   │  │  presence)│  │  + connection mgmt)     │  │  │
│  │  └───────────┘  └───────────┘  └─────────────────────────┘  │  │
│  └──────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬───────────────────────────────────┘
                               │ WebSocket (WSS)
                               │ Binary Yjs updates + JSON awareness
                               │ SSE for AI responses
┌──────────────────────────────┴───────────────────────────────────┐
│                    GATEWAY LAYER (Express + WS)                    │
│  ┌───────────┐  ┌───────────┐  ┌───────────┐  ┌───────────────┐  │
│  │  Auth     │  │  Rate     │  │  Room     │  │  WebSocket    │  │
│  │  Middle-  │  │  Limiter  │  │  Router   │  │  Connection   │  │
│  │  ware     │  │  (Redis)  │  │  (CRUD)   │  │  Manager      │  │
│  │ (Clerk    │  │           │  │           │  │  (ws room     │  │
│  │  JWT)     │  │           │  │           │  │   lifecycle)  │  │
│  └───────────┘  └───────────┘  └───────────┘  └───────┬───────┘  │
│                                                        │          │
│  ┌─────────────────────────────────────────────────────┴───────┐  │
│  │            Yjs Server Layer (y-websocket-server)             │  │
│  │  ┌─────────────┐  ┌─────────────┐  ┌────────────────────┐  │  │
│  │  │ Y.Doc Pool  │  │ Awareness   │  │ Persistence Hook   │  │  │
│  │  │ (per-room)  │  │ Distributor │  │ (LevelDB/Postgres) │  │  │
│  │  └─────────────┘  └─────────────┘  └────────────────────┘  │  │
│  └──────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬───────────────────────────────────┘
                               │
┌──────────────────────────────┴───────────────────────────────────┐
│                     SERVICE LAYER                                  │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │ Judge0   │  │ AI       │  │ Session  │  │ College          │  │
│  │ Executor │  │ Router   │  │ Recorder │  │ Verification     │  │
│  │ (Docker) │  │ (Gemini  │  │ (Event   │  │ Service          │  │
│  │          │  │  + Groq) │  │  Log)    │  │ (email + admin)  │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬─────────┘  │
│       │             │             │                  │            │
│  ┌────┴─────────────┴─────────────┴──────────────────┴─────────┐  │
│  │              Redis Layer (pub/sub + cache + state)            │  │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌────────────┐  │  │
│  │  │ Pub/Sub  │  │ Rate     │  │ Session  │  │ Room State │  │  │
│  │  │ (room    │  │ Limit    │  │ Cache    │  │ (active    │  │  │
│  │  │  events) │  │ Counters │  │          │  │  users)    │  │  │
│  │  └──────────┘  └──────────┘  └──────────┘  └────────────┘  │  │
│  └──────────────────────────────────────────────────────────────┘  │
└──────────────────────────────┬───────────────────────────────────┘
                               │
┌──────────────────────────────┴───────────────────────────────────┐
│                    PERSISTENCE LAYER                                │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │              Supabase (PostgreSQL)                          │  │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  │  │
│  │  │ Users    │  │ Rooms    │  │ Sessions │  │ Colleges │  │  │
│  │  │ & Auth   │  │ & Files  │  │ (record- │  │ & Verif  │  │  │
│  │  │ (webhook │  │ (snap-   │  │  ings)   │  │          │  │  │
│  │  │  sync)   │  │  shots)  │  │          │  │          │  │  │
│  │  └──────────┘  └──────────┘  └──────────┘  └──────────┘  │  │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Typical Implementation |
|-----------|----------------|------------------------|
| Monaco Editor | Code editing, syntax highlighting, cursor rendering | React wrapper around Monaco, y-monaco binding for collaborative edits |
| Yjs Client SDK | CRDT state management, awareness protocol, update sync | y-websocket provider, Y.Doc with YMap for file tree, YText per file |
| Gateway Layer | Auth enforcement, rate limiting, room CRUD, WebSocket upgrade | Express middleware + ws library, Clerk JWT verification |
| Yjs Server Layer | Binary update relay, room-scoped broadcast, persistence hooks | y-websocket-server with custom awareness + persistence middleware |
| Judge0 Executor | Sandboxed code execution for 10+ languages | Self-hosted Judge0 CE in Docker, HTTP API queue |
| AI Router | Route AI requests to Gemini (pro/flash) or Groq based on latency needs | Server-Sent Events (SSE) for streaming responses |
| Session Recorder | Capture CRDT events as an append-only log for replay | Event sourcing pattern — timestamped operations stored in Supabase |
| College Verification | Domain-based email verification with admin approval flow | Resend API for OTP, admin dashboard for institution registration |
| Redis Layer | Room pub/sub, rate limit counters, ephemeral state, awareness cache | ioredis client, token-bucket rate limiting via Lua scripts |
| Supabase | Long-term persistence (users, rooms, snapshots, recordings) | PostgreSQL with Row Level Security, webhook receiver for Clerk |

## Recommended Project Structure

```
kodepad/
├── apps/
│   ├── client/                     # React/Vite frontend
│   │   ├── src/
│   │   ├── components/
│   │   │   ├── editor/             # Monaco Editor wrapper, y-monaco binding
│   │   │   ├── file-tree/          # Lazy-loaded file tree explorer
│   │   │   ├── collaboration/      # Presence avatars, cursor overlays, chat
│   │   │   ├── execution/          # Output panel, WebContainer runner
│   │   │   ├── ai/                 # AI assistant panel, ghost text UI
│   │   │   └── college/            # Verification UI, college-scoped navigation
│   │   ├── hooks/
│   │   │   ├── useYjs.ts           # Yjs provider lifecycle, room connection
│   │   │   ├── useAwareness.ts     # Cursor/selection state management
│   │   │   ├── useAuth.ts          # Clerk auth integration
│   │   │   └── useRoom.ts          # Room join/leave lifecycle
│   │   ├── stores/                 # Zustand or React context for non-CRDT state
│   │   ├── pages/
│   │   │   ├── Room.tsx            # Main collaborative editing view
│   │   │   ├── Dashboard.tsx       # Room discovery feed
│   │   │   ├── Profile.tsx         # User profile & portfolio
│   │   │   ├── Replay.tsx          # Session recording playback
│   │   │   └── College.tsx         # College hub
│   │   └── lib/
│   │       ├── yjs/                # Yjs helper functions, awareness config
│   │       └── api/                # REST API client functions
│   │
│   └── server/                     # Node.js/Express backend
│       ├── src/
│       ├── gateway/
│       │   ├── middleware/         # Auth (Clerk JWT), rate limiting, validation
│       │   ├── routes/             # REST API routes (rooms, users, colleges)
│       │   └── ws/                 # WebSocket upgrade handler, connection lifecycle
│       ├── yjs-server/            # y-websocket-server integration
│       │   ├── room-manager.ts     # Y.Doc pool, room lifecycle
│       │   ├── awareness.ts        # Custom awareness broadcast for spectator vs collaborator
│       │   └── persistence.ts      # LevelDB/Supabase persistence hooks
│       ├── services/
│       │   ├── execution/          # Judge0 client + WebContainer orchestration
│       │   ├── ai/                 # Gemini/Groq request routing, SSE streaming
│       │   ├── session/            # Recording service (event log capture)
│       │   ├── college/            # Verification, leaderboards, events
│       │   └── github/             # GitHub import service
│       ├── pubsub/                 # Redis pub/sub client, channel definitions
│       └── db/                     # Supabase client, migrations, RLS policies
│
├── packages/
│   ├── shared/                     # Shared types and constants
│   │   ├── types/                  # Room, User, File types
│   │   └── constants/             # WS message types, AI model configs
│   └── yjs-utils/                  # Yjs helper package (shared between client & server)
│
├── docker/
│   ├── compose.yml                 # PostgreSQL, Redis, Judge0 CE
│   └── judge0/                     # Judge0 CE configuration
│
└── .planning/                      # GSD project management
```

### Structure Rationale

- **apps/ separation:** Client and server are independently deployable — client on Vite dev server, server on Express — but share `packages/` for types and utilities. This keeps the monorepo clean without forcing shared build tooling.
- **yjs-server as a subdirectory, not separate service:** On a single-Droplet deployment, running y-websocket-server as a separate process adds complexity without benefit. Embedding it in the Express server via the `ws` library lets it share the same port, auth middleware, and Redis client — reducing memory overhead and deployment surface.
- **services/ directory:** Each domain concern (execution, AI, session, college, github) is a self-contained module with its own router, service class, and tests. This is "domain-oriented monolith" — clear module boundaries without microservice overhead.
- **hooks/ for Yjs lifecycle:** Yjs provider lifecycle (connect, sync, disconnect) must be tightly coupled to React component mount/unmount. Extracting this into custom hooks (`useYjs`, `useAwareness`) prevents provider leaks and makes room lifecycle testable outside components.

## Architectural Patterns

### Pattern 1: Hub-and-Spoke CRDT Relay

**What:** A central server relays Yjs binary updates between clients in the same room. Clients never talk directly to each other — all updates flow through the server. The server does not interpret CRDT content; it only broadcasts binary deltas.

**When to use:** Always for Kodepad. This is the only pattern that works with authentication, spectator delay, and session recording, because the server must intercept every update.

**Trade-offs:**
- Pro: Central auth enforcement, rate limiting, spectator delay injection, recording
- Pro: Clients don't need to discover each other (no WebRTC STUN/TURN complexity)
- Con: Single point of failure — if the server goes down, all rooms disconnect
- Con: Server bandwidth scales linearly with concurrent editors × update frequency

**Example:**
```typescript
// Server-side: intercept and relay Yjs updates with awareness of role
import { Doc } from 'yjs';
import { WebSocket } from 'ws';

class RoomManager {
  private docs = new Map<string, Doc>();
  private connections = new Map<string, Set<ConnectionInfo>>();

  onUpdate(roomId: string, update: Uint8Array, senderId: string) {
    const doc = this.docs.get(roomId)!;
    const connections = this.connections.get(roomId)!;

    // Apply update to server-side doc (for persistence + new joiners)
    Y.applyUpdate(doc, update);

    // Broadcast to all collaborators (instant) and spectators (delayed)
    for (const conn of connections) {
      if (conn.userId === senderId) continue; // skip sender

      if (conn.role === 'collaborator') {
        conn.send(update); // immediate relay
      } else if (conn.role === 'spectator') {
        this.delayedBroadcast(conn, update, roomId); // delayed relay
      }
    }

    // Persist to session recording
    this.recorder.append(roomId, { type: 'update', data: update, timestamp: Date.now() });
  }
}
```

### Pattern 2: YDoc Per Room with YMap-Indexed YText Files

**What:** Each room has a single Y.Doc containing a YMap at the root. Each file in the project is a YText stored under its file path as the map key. This creates a virtual file system where files can be added, removed, and edited independently while sharing the same CRDT clock.

**When to use:** Any multi-file collaborative editing project. YMap provides the structural container; YText provides per-file character-level CRDT sync.

**Trade-offs:**
- Pro: Files are independently syncable — editing one file doesn't resync entire project
- Pro: YMap provides natural file tree structure (nested maps for directories)
- Pro: YText is optimized for text editing (character-level CRDT operations)
- Con: Renaming a file requires moving the key in YMap + notifying all clients
- Con: Large projects (1000+ files) may need lazy loading — YDoc syncs entire document on connect

**Example:**
```typescript
import * as Y from 'yjs';

// Room-level document structure
function createRoomDoc(): Y.Doc {
  const doc = new Y.Doc();

  // Root structure
  const fileTree = doc.getMap('files');

  // Individual files as YText
  const indexFile = new Y.Text();
  indexFile.insert(0, 'import { serve } from "std/server";\n\nserve((req) => {\n  return new Response("Hello World");\n});');

  const packageFile = new Y.Text();
  packageFile.insert(0, JSON.stringify({ name: 'my-project', version: '1.0.0' }, null, 2));

  // Map structure mirrors file tree
  fileTree.set('src/index.ts', indexFile);
  fileTree.set('package.json', packageFile);

  return doc;
}

// Client-side lazy loading: only sync the YDoc structure, load file content on demand
// y-websocket handles this — the full YDoc syncs on connect, but UI renders files progressively
```

### Pattern 3: Shadow Document for Contribution Flow

**What:** When a spectator requests to contribute and is approved, they receive a forked YDoc (the "shadow") that is a copy of the main room's YDoc at the moment of approval. Their edits apply only to the shadow YDoc. The main doc continues to evolve independently. When the contributor submits changes, the server computes a diff between the shadow's current state and the main doc's state at fork time, and presents this as a preview diff for the room owner to approve.

**When to use:** This is the Kontribution flow — any scenario where you need permission-gated, reviewable edits from untrusted participants.

**Trade-offs:**
- Pro: Main doc is fully isolated from contributor edits — no risk of accidental sync
- Pro: Diff preview is a natural CRDT comparison (no complex merge algorithm needed)
- Con: Shadow doc is read-only at fork time — it cannot track main doc changes after fork
- Con: Owner must manually merge approved changes (copy YText content from shadow to main)
- Con: Large diffs may be slow to compute

**Example:**
```typescript
class ContributionManager {
  private shadows = new Map<string, { doc: Y.Doc; forkTime: number; contributorId: string }>();

  forkShadow(roomId: string, contributorId: string): Y.Doc {
    const mainDoc = this.roomManager.getDoc(roomId);
    const shadowDoc = new Y.Doc();

    // Deep clone: encode main doc state, decode into shadow
    const stateVector = Y.encodeStateAsUpdate(mainDoc);
    Y.applyUpdate(shadowDoc, stateVector);

    this.shadows.set(`${roomId}:${contributorId}`, {
      doc: shadowDoc,
      forkTime: Date.now(),
      contributorId,
    });

    return shadowDoc;
  }

  computeDiffPreview(forkKey: string): DiffPreview {
    const shadow = this.shadows.get(forkKey);
    if (!shadow) throw new Error('Shadow not found');

    // The main doc has evolved; the shadow has the contributor's changes.
    // Compute character-level diffs between shadow state and main doc state.
    const shadowState = Y.encodeStateAsUpdate(shadow.doc);
    const mainState = Y.encodeStateAsUpdate(this.mainDoc);

    // Diff each file's YText to produce a unified diff
    return this.diffEngine.compute(mainState, shadowState);
  }

  mergeShadow(forkKey: string): void {
    const shadow = this.shadows.get(forkKey);
    if (!shadow) throw new Error('Shadow not found');

    // Apply shadow updates to main doc
    const shadowUpdate = Y.encodeStateAsUpdate(shadow.doc);
    Y.applyUpdate(this.mainDoc, shadowUpdate);
    this.shadows.delete(forkKey);
  }
}
```

### Pattern 4: Dual Relay — Immediate for Collaborators, Delayed for Spectators

**What:** The server maintains two broadcast paths from the same update stream. Collaborators receive all Yjs updates immediately (same as standard y-websocket behavior). Spectators receive updates on a configurable delay (5-60s, default 7s), enforced server-side by queuing updates in a sliding window buffer keyed by spectator connection.

**When to use:** Required for Kodepad — the spectate-with-delay feature that differentiates it from Live Share.

**Trade-offs:**
- Pro: Spectators cannot help collaborators in real time (anti-cheat for coding interviews)
- Pro: Delay is server-enforced — clients cannot bypass it (they only receive delayed updates)
- Con: Increases server memory usage per spectator (buffered updates in a ring buffer)
- Con: Cursor/awareness for spectators must be delayed independently (or hidden entirely)
- Con: On reconnect, a spectator's Yjs sync catches them up instantly — need to re-enforce delay on the full state sync

**Example:**
```typescript
class SpectatorDelayBuffer {
  private buffer: Array<{ update: Uint8Array; timestamp: number }> = [];
  private delayMs: number;
  private interval: NodeJS.Timeout;

  constructor(delayMs: number, private sendFn: (data: Uint8Array) => void) {
    this.delayMs = delayMs;
    this.interval = setInterval(() => this.flush(), 1000); // flush every second
  }

  push(update: Uint8Array) {
    this.buffer.push({ update, timestamp: Date.now() });
  }

  private flush() {
    const cutoff = Date.now() - this.delayMs;
    while (this.buffer.length > 0 && this.buffer[0].timestamp <= cutoff) {
      this.sendFn(this.buffer.shift()!.update);
    }
  }

  destroy() {
    clearInterval(this.interval);
  }
}
```

### Pattern 5: SSE Relay for AI Streaming

**What:** AI responses (Gemini, Groq) are streamed back to the client via Server-Sent Events (SSE) over HTTP, not over the WebSocket. SSE is unidirectional (server to client), uses standard HTTP, and is more resilient for long-lived AI response streaming because it automatically reconnects on failure.

**When to use:** Any AI feature that produces streaming text output (explain code, suggest fixes, autocomplete ghost text).

**Trade-offs:**
- Pro: SSE auto-reconnects natively (EventSource API) — no custom reconnect logic
- Pro: SSE works through HTTP proxies that may block WebSocket
- Pro: SSE does not compete with Yjs updates for WebSocket bandwidth
- Con: SSE is unidirectional — client sends AI request via REST, receives response via SSE
- Con: EventSource does not support custom headers — need to pass auth token as query param

**Example:**
```typescript
// Client: send AI request via POST, receive streaming response via SSE
async function requestAiExplanation(code: string, roomId: string) {
  // 1. POST the request (includes auth and context)
  const session = await fetch('/api/ai/explain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, roomId, model: 'gemini-flash' }),
  });
  const { streamUrl } = await session.json();

  // 2. Connect to SSE stream
  const eventSource = new EventSource(streamUrl);
  eventSource.onmessage = (event) => {
    const chunk = JSON.parse(event.data);
    // Append chunk to AI response panel
    appendToAiPanel(chunk.text);
  };
  eventSource.onerror = () => {
    eventSource.close();
    // Show error state in UI
  };
}
```

### Pattern 6: Event-Sourced Session Recording

**What:** Every Yjs binary update that flows through the server is appended to an append-only log for the room, stored in Supabase as a time-ordered sequence of operations. Replay reconstructs the session by loading all updates and feeding them sequentially into a fresh Y.Doc, which triggers the same observer callbacks used during live editing.

**When to use:** Session recording and replay — required for Kodepad's tutorial publishing feature.

**Trade-offs:**
- Pro: Yjs updates are idempotent — replaying the same sequence always produces the same state
- Pro: Timeline scrubbing is trivial — skip updates before time T, apply from T onward
- Pro: No special recording format needed — the existing update stream is the recording
- Con: Storage grows proportionally to edit volume (each keystroke is an update message)
- Con: Large sessions may have thousands of updates — need pagination for replay loading
- Con: Awareness data (cursor positions) is transient and not useful in replay unless specifically recorded

**Example:**
```typescript
class SessionRecorder {
  private log: Array<{ timestamp: number; update: Uint8Array }> = [];

  record(roomId: string, update: Uint8Array) {
    this.log.push({ timestamp: Date.now(), update });
    // Batch-write to Supabase every N updates or M seconds
    if (this.log.length >= 50) {
      this.flush(roomId);
    }
  }

  async flush(roomId: string) {
    const rows = this.log.map((entry, i) => ({
      room_id: roomId,
      seq: entry.timestamp,
      update_blob: Buffer.from(entry.update).toString('base64'),
    }));
    await supabase.from('session_events').insert(rows);
    this.log = [];
  }

  static async replay(roomId: string): Promise<Y.Doc> {
    const doc = new Y.Doc();
    const { data: events } = await supabase
      .from('session_events')
      .select('update_blob')
      .eq('room_id', roomId)
      .order('seq', { ascending: true });

    for (const event of events!) {
      const update = new Uint8Array(Buffer.from(event.update_blob, 'base64'));
      Y.applyUpdate(doc, update);
    }
    return doc; // document is now at the exact state at end of recording
  }
}
```

## Data Flow

### Collaboration Data Flow (real-time editing)

```
Editor: user types character 'a'
    ↓
Monaco Editor → y-monaco binding → YText.insert(10, 'a')
    ↓
Yjs Transaction created → Yjs Item struct created with {clientID, clock}
    ↓
UpdateEncoder serializes binary delta → y-websocket Provider sends over WebSocket
    ↓
┌──────────────────────────────────────────────────────────────┐
│  SERVER                                                      │
│  y-websocket-server receives binary message                  │
│      ↓                                                       │
│  Protocol Handler classifies: sync update or awareness       │
│      ↓                                                       │
│  For sync updates: apply to server-side Y.Doc                │
│      ↓                                                       │
│  Broadcast to collaborators: immediate relay                  │
│  Broadcast to spectators: queue → delay buffer → relay       │
│      ↓                                                       │
│  Session Recorder: append to event log                        │
│      ↓                                                       │
│  Redis pub/sub (if multi-process): relay to other processes  │
└──────────────────────────────────────────────────────────────┘
    ↓
Remote collaborator: y-websocket receives → UpdateDecoder
    ↓
Yjs applies update → YEvent fires → y-monaco updates Monaco
    ↓
Cursor position preserved → awareness protocol updates presence
```

### Spectator Join Flow

```
Spectator opens room URL
    ↓
Client fetches /api/rooms/:id/join → WebSocket upgrade
    ↓
Server authenticates via Clerk JWT middleware
    ↓
Server creates SpectatorDelayBuffer with room's configured delay
    ↓
y-websocket runs three-step sync:
  1. Server sends state vector → spectator sends its state vector
  2. Server computes diff (stateSince) → sends encoded missing structs
  3. Spectator applies catch-up updates → Y.Doc fully synced
    ↓
BUT: the initial sync includes ALL history — no delay applied.
Spectator sees the full current state immediately on join,
but FUTURE updates are delayed per the buffer.
    ↓
Room owner sees: "Spectator joined" in awareness
Spectator sees: full codebase, no cursors from collaborators
```

### AI Request Flow

```
User highlights code → clicks "Explain" in AI panel
    ↓
Client sends POST /api/ai/explain { code, context, model: 'gemini-flash' }
    ↓
Gateway: auth middleware validates JWT → rate limiter checks quotas
    ↓
AI Router service:
  - If feature == 'ghost-text' → route to Groq (sub-100ms required)
  - Else if user is free tier → route to Gemini Flash
  - Else if user is Pro tier → route to Gemini Pro (or Flash for simple requests)
    ↓
AI provider streams response tokens → SSE connection opened
    ↓
Client receives SSE chunks → renders in AI panel progressively
    ↓
On complete: "AI-generated" marker (amber gutter icon) applied to inserted code
Event logged for EXPORT-01 (academic integrity report)
```

### Contribution Flow

```
Spectator clicks "Request to contribute"
    ↓
Server sends notification to room owner (via WS: awareness type 'contribution-request')
    ↓
Owner approves → server creates shadow YDoc forked from main
    ↓
Shadow YDoc assigned to contributor → contributor's y-websocket connects to shadow
    ↓
Contributor edits in shadow doc → edits visible only to them and owner
    ↓
Owner sees diff preview (computed from shadow vs main)
    ↓
Owner approves → server applies shadow updates to main YDoc → broadcast to all
OR
Owner rejects → shadow discarded → contributor notified
```

### Session Replay Flow

```
User opens replay URL for a past session
    ↓
Server loads all session_events for room_id ordered by seq
    ↓
Server creates empty Y.Doc → feeds all events via Y.applyUpdate sequentially
    ↓
At each time checkpoint (every 5 seconds of recording):
  server snapshots Y.Doc state → sends to client as a "frame"
    ↓
Client renders each frame in Monaco (no Yjs sync, just setValue)
    ↓
Timeline scrub: skip events before time T, apply from T onward
```

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 0-100 concurrent users | Single Droplet (1 vCPU, 1GB RAM). Express + WS + Redis on one machine. Yjs updates stay in process memory. Judge0 runs locally via Docker. |
| 100-1,000 concurrent users | Single Droplet upgrade (2 vCPU, 2GB RAM). Key bottleneck is WebSocket connections and Judge0 queue depth. Add PM2 cluster mode for CPU-bound AI requests. Separate Judge0 to its own Droplet if queue grows. |
| 1,000-10,000 concurrent users | Split WebSocket server to separate process. Use Redis pub/sub to relay Yjs updates between WS processes. Add read replicas for Supabase. Consider Hocuspocus for scaled Yjs server. |

### Scaling Priorities

1. **First bottleneck: WebSocket memory and CPU.** Each WebSocket connection consumes ~50KB overhead. At 500 connections, that's ~25MB — fine. At 2,000 connections, it's ~100MB plus update-broadcast CPU. The single-server Yjs broadcast is O(n) per update — each update is sent to every other client. This becomes the CPU bottleneck before memory. **Mitigation:** Batch small updates, use V2 binary encoding (smaller payloads), and ensure Redis pub/sub is available for future multi-process split.

2. **Second bottleneck: Judge0 CE execution queue.** Judge0 runs submissions sequentially by default. Under load, the queue backs up and code execution latency becomes unacceptable. **Mitigation:** Configure Judge0 with multiple workers (up to CPU cores), set per-user rate limits (EXEC-03), and show queue position to users.

3. **Third bottleneck: AI request latency.** Each AI request takes 1-5 seconds. Under concurrent load, these block the Node.js event loop if not properly offloaded. **Mitigation:** Use worker_threads or separate HTTP calls (Gemini/Groq APIs are I/O-bound so async is fine), set concurrency limits, and show "AI busy" states.

## Anti-Patterns

### Anti-Pattern 1: Sending Yjs Updates Through REST Endpoints

**What people do:** Wrapping Yjs binary updates in JSON, sending them via POST/PUT, and polling for changes.

**Why it's wrong:** Yjs is designed for high-frequency binary updates over persistent connections. REST adds HTTP overhead (headers, TLS handshake), increases latency (request/response cycles), and breaks the three-step sync protocol that makes Yjs bandwidth-efficient.

**Do this instead:** Use WebSocket for all Yjs communication. REST is fine for room CRUD, user profiles, and any request-response that doesn't need real-time sync. Only Yjs updates and awareness must go through the WebSocket.

### Anti-Pattern 2: Mixing Spectator and Collaborator Updates on the Same Yjs Path

**What people do:** Treating all room participants identically — same Y.Doc, same awareness broadcast, no delay logic.

**Why it's wrong:** Kodepad's core differentiator is the spectate-with-delay feature. If spectators and collaborators share the same update stream, there's no way to enforce delay on the client side — the browser devtools can inspect WebSocket frames. The delay must be server-enforced at the broadcast level.

**Do this instead:** Maintain two broadcast paths from the same server-side Y.Doc. Collaborators get raw Yjs updates. Spectators get delayed, replay-only updates. Awareness (cursors, presence) should be completely hidden from spectators or also delayed. The server must never send a collaborator's update to a spectator before the delay expires.

### Anti-Pattern 3: Keeping Yjs Documents in Memory Forever

**What people do:** Creating a Y.Doc per room on server start and never cleaning up, even after rooms are closed.

**Why it's wrong:** Each Y.Doc grows as edits accumulate. Abandoned rooms leak memory. On a 1GB Droplet, 100 active rooms with 50MB each = 5GB — exceeds memory. Over time, the process crashes.

**Do this instead:** Implement a Y.Doc lifecycle:
- On room last-participant-leave: persist snapshot to Supabase, evict from memory
- On room rejoin: restore from Supabase snapshot, load into Y.Doc
- Use a TTL-based LRU cache: keep recently-active docs in memory, evict stale ones
- y-websocket-server already supports LevelDB persistence — extend this with Supabase

### Anti-Pattern 4: Expecting WebContainers to Work Like a Server-Side Runtime

**What people do:** Assuming WebContainers can run any Node.js package, access the network freely, or persist data indefinitely.

**Why it's wrong:** WebContainers run inside the browser's WASM sandbox. They cannot access arbitrary network endpoints (only specific CORS-allowed hosts). They cannot use native Node.js modules (node-gyp). They are ephemeral — page refresh destroys the container. Native module packages (sharp, bcrypt, many database drivers) will fail silently.

**Do this instead:** Use WebContainers only for JS/TS projects that don't require native modules (Next.js dev, npm install for JS libraries, running tests). For multi-language execution, use Judge0 CE. For persistent server-side workloads, use the Express backend. Always provide a fallback UX ("This project uses native modules and can't run in browser — run it on your local machine").

### Anti-Pattern 5: Over-fetching Awareness State

**What people do:** Sending the full user profile (avatar, name, email, settings, preferences) in every awareness update.

**Why it's wrong:** Awareness updates are sent on every cursor move — potentially 10-30 times per second per user. If each awareness message is 5KB (full profile JSON), 50 concurrent users generate 2.5MB/s of awareness traffic. This drowns the Yjs document updates and causes UI jank.

**Do this instead:** Awareness should contain only: `{ userId, color, cursorPosition, selectionRange }`. That's ~200 bytes per update. Full user profile data should be loaded once on room join via REST and cached in a Map on the client. The awareness protocol's `awarenessProtocol.setLocalStateField()` can be used to set minimal state fields.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Clerk | Webhook receiver (POST /api/webhooks/clerk) for user CRUD events + JWT validation middleware | Clerk sends user.create/update/delete webhooks. Server upserts into Supabase. JWT middleware validates Clerk-issued tokens on every request. |
| Supabase | Direct PostgreSQL client (@supabase/supabase-js) with Row Level Security | RLS policies enforce room access, college scope. Connection pooling via pgBouncer for server-side queries. |
| Redis (self-hosted) | ioredis client for pub/sub, rate limiting, caching | Runs in Docker Compose. No auth needed on localhost. Used for: room pub/sub, Yjs awareness cache (optional), token bucket counters, room state (active users). |
| Judge0 CE (self-hosted) | HTTP REST API (POST /submissions, GET /submissions/:id) | Self-hosted in Docker. Base URL configured via env var. Queue-based: submission is created, poll for result. Rate-limited per user via Redis. |
| Gemini API | Google AI SDK (@google/generative-ai) for Flash + Pro | Free tier uses `models/gemini-2.0-flash-001`. Pro tier uses `models/gemini-2.0-pro-001`. Streaming via `generateContentStream()`. |
| Groq API | REST API (compatible with OpenAI SDK) for ghost text | Ultra-low latency needed. Use `groq-sdk` npm package with `stream: true`. Model: `llama-3.3-70b-versatile`. |
| Resend | REST API for email verification | Used only for college verification OTP. Transactional email. API key stored in env var. |
| WebContainers (StackBlitz) | @webcontainer/api npm package | Browser-side only. Mount filesystem, spawn npm/node processes. Ephemeral — state lost on page refresh. |
| GitHub API | Octokit REST client for repo import | Unauthenticated for public repos (GITHUB-01), authenticated for private repos (GITHUB-02, Pro tier). Rate limit: 60 req/hr unauthenticated, 5000 req/hr authenticated. |
| Stripe | Stripe SDK for checkout + webhooks | Pro subscription: creates Stripe Checkout session, webhook (POST /api/webhooks/stripe) updates subscription status in Supabase. |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Gateway ↔ Yjs Server | In-process function calls | Both run in the same Express process. Gateway middleware validates auth and rate limits before WebSocket upgrade. After upgrade, Yjs server manages the WS connection directly. |
| Yjs Server ↔ Room Manager | In-process event emitter | Yjs server emits 'update' and 'awareness' events. Room manager subscribes, applies delay logic, and rebroadcasts. |
| Gateway ↔ Services | Direct function calls (async) | Services are instantiated in the same process. No IPC or HTTP between them. This is acceptable at single-Droplet scale and avoids serialization overhead. |
| Services ↔ Supabase | PostgreSQL client (connection pool) | All services share a Supabase client instance. Connection pool of 10-20 connections is sufficient for 1,000 users. |
| Services ↔ Redis | ioredis client (pub/sub + commands) | Single Redis client instance shared across services. Pub/sub channels used when/if server splits into multiple processes. |
| AI Router ↔ Gemini/Groq | HTTPS (outbound) | Non-blocking HTTP calls. Response streamed back via SSE. |
| Judge0 Executor ↔ Judge0 CE | HTTP (localhost:2358) | Direct Docker network communication. Non-blocking. |

## Sources

- Yjs Architecture (DeepWiki): https://deepwiki.com/yjs/yjs/1.1-architecture
- y-websocket-server Architecture (DeepWiki): https://deepwiki.com/yjs/y-websocket-server/2-architecture
- y-websocket Provider (DeepWiki): https://deepwiki.com/yjs/y-websocket
- CodeSandbox Architecture (DeepWiki): https://deepwiki.com/codesandbox/codesandbox-client/2-architecture
- WebContainers Documentation: https://webcontainers.io/
- WebSocket Rate Limiting Strategies (Token Bucket + Redis Lua): https://vibecodingwithfred.com/blog/websocket-rate-limiting-quicktip/
- WebSocket Connection Limits and Bottlenecks: https://websocket.org/guides/connection-limits/
- Building Real-Time Collaboration Features with WebSocket: https://www.vertcode.dev/insights/real-time-collaboration-websocket-architecture
- Yjs Documentation: https://docs.yjs.dev/
- Collaborative Editing Architecture Patterns: https://backbonetutorials.com/interactive-web/collaborative-editing-architecture/
- Replit Multiplayer Architecture (Replit): https://replit.com/collaboration
- WebContainers in 2026: Browser-Native Node.js: https://www.techplained.com/webcontainers-stackblitz

---
*Architecture research for: Kodepad (real-time collaborative coding platform)*
*Researched: 2026-07-08*
