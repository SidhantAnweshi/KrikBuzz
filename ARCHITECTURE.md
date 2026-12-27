# Krikbuzz Live — Architecture & Engineering Design

## System Architecture

```mermaid
flowchart TB
    subgraph ClientLayer["Client — Mobile-First PWA"]
        Browser["React + Vite + Tailwind v4<br/>Service Worker (sw.js) · Local Snapshot · Web Speech API"]
    end

    subgraph RailwayApp["Railway Web Service — Express 5 (ESM)"]
        ExpressAPI["REST API & SPA Static Server<br/>Auth/RBAC · Matches · Predictions · Chat · /ask"]
        WSHub["Native WebSocket Hub (/ws)<br/>3-State Replay · Single-Serialize · 1MB Backpressure · 30s Ping"]
        Sim["Live T5 Simulator (2.5s tick)<br/>Pure Cricket Engine · Monotonic Seq"]
        AIOrch["AI Orchestrator<br/>Async Commentary · 2-Layer Moderation · /ask Snapshot · G2 Summary"]
    end

    subgraph RailwayPrivate["Railway Private Network ($0 Egress)"]
        PG[("PostgreSQL<br/>Source of Truth<br/>users · matches · balls · predictions · chat · summaries")]
        RedisCmd[("Redis — redisCmd<br/>Atomic Lua Rate Limiter (5/10s)<br/>Pub/Sub Publisher")]
        RedisSub[("Redis — redisSub<br/>Dedicated Pub/Sub Subscriber<br/>(G1 Multi-Instance Fan-Out)")]
    end

    subgraph ExternalAI["External AI"]
        Gemini["Google Gemini API<br/>gemini-3.5-flash-lite"]
    end

    Browser -- "HTTPS REST (JWT)" --> ExpressAPI
    Browser <-- "WSS /ws?matchId=demo&since=seq" --> WSHub

    ExpressAPI --> PG
    ExpressAPI -- "Lua EVAL / Publish" --> RedisCmd
    ExpressAPI --> AIOrch

    Sim -- "Persist Ball + Score Over" --> PG
    Sim -- "Publish ball / leaderboard" --> RedisCmd
    Sim -. "Async (Non-Blocking)" .-> AIOrch

    AIOrch -- "Deterministic Snapshot" --> PG
    AIOrch -- "Grounded Prompts" --> Gemini
    AIOrch -- "Publish commentary / summary" --> RedisCmd

    RedisCmd -- "krikbuzz:match:*" --> RedisSub
    RedisSub -- "Broadcast" --> WSHub
    WSHub -- "Catch-up Query (seq > since)" --> PG

    classDef client fill:#0f172a,stroke:#10b981,stroke-width:2px,color:#f8fafc
    classDef app fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#f8fafc
    classDef data fill:#1e1b4b,stroke:#a78bfa,stroke-width:2px,color:#f8fafc
    classDef ai fill:#3b1f0b,stroke:#f59e0b,stroke-width:2px,color:#f8fafc

    class Browser client
    class ExpressAPI,WSHub,Sim,AIOrch app
    class PG,RedisCmd,RedisSub data
    class Gemini ai
```

---

## Data Model

### PostgreSQL (`server/src/db/schema.sql`, applied by `server/src/db/migrate.ts`)

```mermaid
erDiagram
    USERS {
        uuid id PK
        text email UK
        text password_hash
        text name
        text role "fan | admin"
        timestamptz created_at
    }

    MATCHES {
        text id PK "e.g. demo"
        text title
        text team_a
        text team_b
        int max_overs "default 5"
        text status "live | completed"
        int cycle_id "default 1"
        int current_innings "default 1"
        int current_over "default 1"
        int last_seq "default 0"
        text batting_team
        text bowling_team
        timestamptz updated_at
    }

    BALLS {
        uuid id PK
        text match_id FK
        int cycle_id "default 1"
        int seq UK "UNIQUE(match_id, seq)"
        int innings "CHECK (1, 2)"
        int over_num
        int ball_in_over
        text batsman
        text non_striker
        text bowler
        int runs_batsman "default 0"
        int runs_extras "default 0"
        text extra_type "none | wide | noball | bye | legbye"
        boolean is_legal "default true"
        boolean is_wicket "default false"
        text wicket_type "nullable"
        text dismissed_player "nullable"
        text commentary "async AI patch"
        timestamptz created_at
    }

    PREDICTIONS {
        uuid id PK
        text match_id FK
        int cycle_id "default 1"
        uuid user_id FK
        int innings
        int over_num
        text bucket "0-5 | 6-10 | 11+"
        int points_awarded "10 | 3 | 0 | null"
        timestamptz created_at
    }

    CHAT_MESSAGES {
        uuid id PK
        text match_id FK
        uuid user_id FK
        text user_name
        text text
        timestamptz created_at
    }

    INNINGS_SUMMARIES {
        uuid id PK
        text match_id FK
        int cycle_id "default 1"
        int innings
        text summary_text
        jsonb highlights "default []"
        timestamptz created_at
    }

    MATCHES ||--o{ BALLS : "records"
    MATCHES ||--o{ PREDICTIONS : "locks & scores"
    USERS ||--o{ PREDICTIONS : "submits (1 per cycle/inn/over)"
    MATCHES ||--o{ CHAT_MESSAGES : "hosts"
    USERS ||--o{ CHAT_MESSAGES : "posts"
    MATCHES ||--o{ INNINGS_SUMMARIES : "generates (1 per cycle/inn)"
```

| Table | Purpose | Key Columns & Constraints | Indexes |
| --- | --- | --- | --- |
| `users` | Auth & RBAC | `id UUID PK`, `email TEXT UNIQUE NOT NULL`, `password_hash TEXT NOT NULL`, `name TEXT NOT NULL`, `role TEXT CHECK ('fan','admin') DEFAULT 'fan'`, `created_at` | Unique index on `email` |
| `matches` | Live match cursor & metadata | `id TEXT PK`, `title`, `team_a`, `team_b`, `max_overs INT DEFAULT 5`, `status CHECK ('live','completed')`, `cycle_id INT`, `current_innings INT`, `current_over INT`, `last_seq INT`, `batting_team`, `bowling_team`, `updated_at` | PK on `id` |
| `balls` | Append-only event log | `id UUID PK`, `match_id FK -> matches`, `cycle_id INT`, `seq INT`, `innings CHECK (1,2)`, `over_num`, `ball_in_over`, `batsman`, `non_striker`, `bowler`, `runs_batsman`, `runs_extras`, `extra_type CHECK ('none','wide','noball','bye','legbye')`, `is_legal`, `is_wicket`, `wicket_type`, `dismissed_player`, `commentary`, `UNIQUE(match_id, seq)` | `idx_balls_match_seq (match_id, seq ASC)`, `idx_balls_match_cycle_innings_over (match_id, cycle_id, innings, over_num)` |
| `predictions` | Fan over predictions | `id UUID PK`, `match_id FK -> matches`, `cycle_id INT`, `user_id FK -> users`, `innings INT`, `over_num INT`, `bucket CHECK ('0-5','6-10','11+')`, `points_awarded INT`, `UNIQUE(match_id, cycle_id, user_id, innings, over_num)` | `idx_predictions_leaderboard (match_id, user_id)` |
| `chat_messages` | Moderated fan chat | `id UUID PK`, `match_id FK -> matches`, `user_id FK -> users`, `user_name TEXT`, `text TEXT`, `created_at` | `idx_chat_match_created (match_id, created_at DESC)` |
| `innings_summaries` | G2 AI innings recaps | `id UUID PK`, `match_id FK -> matches`, `cycle_id INT`, `innings INT`, `summary_text TEXT`, `highlights JSONB DEFAULT '[]'`, `UNIQUE(match_id, cycle_id, innings)` | Unique on `(match_id, cycle_id, innings)` |

### Redis Data Structures

| Key / Pattern | Client | Purpose |
| --- | --- | --- |
| `krikbuzz:match:<matchId>` (pattern `krikbuzz:match:*`) | `redisCmd` (`PUBLISH`) / `redisSub` (`PSUBSCRIBE`) | Cross-instance real-time fan-out for `ball`, `commentary`, `leaderboard`, `chat`, `chat_cleared`, `innings_summary`. |
| `krikbuzz:rl:chat:<userId>:<matchId>` | `redisCmd` (`EVAL`) | Sorted set (`ZSET`) sliding-window rate limiter — 5 messages per 10s, atomic via single Lua script (`ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, `PEXPIRE`). |
| `krikbuzz:rl:ask:<userId\|x-real-ip>` | `redisCmd` (`EVAL`) | Sorted set sliding-window rate limiter — 15 questions per 60s. |

Both `redisCmd` and `redisSub` are completely separate `ioredis` connections (Redis forbids regular commands on a connection in subscribe mode), attach `.on('error', ...)` handlers, and degrade gracefully to local fan-out / in-memory rate limiting when Redis is unavailable.

---

## Core Flows

### 1. 3-State WebSocket Reconnect Replay (`server/src/ws/replayBuffer.ts` & `hub.ts`)

```mermaid
sequenceDiagram
    autonumber
    participant C as Browser / PWA
    participant H as Native WS Hub
    participant R as Redis Pub/Sub
    participant DB as PostgreSQL

    Note over C: Network drops at seq 42.<br/>Offline PWA shows cached snapshot.
    C->>H: Reconnect WSS /ws?matchId=demo&since=42
    activate H
    Note right of H: Socket state = REPLAYING<br/>Attach per-socket memory buffer

    H->>DB: SELECT * FROM balls WHERE match_id='demo' AND seq > 42 ORDER BY seq ASC

    par Live ball arrives mid-query
        R-->>H: Live event seq 45
        Note right of H: State is REPLAYING -> queue seq 45 in buffer
    and DB returns missed deliveries
        DB-->>H: Rows [43, 44, 45]
    end

    H->>C: Send seq 43, 44, 45 (lastSentSeq = 45)
    Note right of H: Synchronously drain buffer:<br/>Drop seq 45 (<= lastSentSeq)<br/>Forward any seq > 45
    Note right of H: Flip socket state = LIVE
    deactivate H

    R-->>H: Live event seq 46
    H->>C: Send seq 46 (zero gaps, zero duplicates)
```

On the client (`useMatchSocket.ts`), cold boots fetch `GET /api/matches` first and bootstrap `since = max(0, serverLastSeq - 24)` when uncached or behind by `> 120` balls (preventing replay floods), while all in-session reconnects pass the exact `lastSeqRef.current` for zero-gap recovery.

### 2. Zero-Hallucination "Ask the Match" (`server/src/ai/ask.ts`)

1. Load `matches`, current-cycle `balls` (`ORDER BY seq ASC`), and `innings_summaries` from Postgres.
2. Run deterministic TypeScript aggregation (`buildMatchAskSnapshot`): tied `topScorers`, tied `topWicketTakers`, `highestScoringOver`, `totalFours`, `totalSixes`, `totalExtras`, `innings1`/`innings2` scorecards, `target`, `requiredRunRate`, and `last6Balls`.
3. Pass *only* that exact JSON snapshot to Gemini (`gemini-3.5-flash-lite`) with a strict grounding system prompt instructing it to cite verbatim numbers/names or reply `"I cannot answer that from the current match data."`
4. On LLM timeout/error/`429`, `buildDeterministicFallbackAnswer` answers core stat queries directly from the snapshot and refuses out-of-scope questions.

### 3. Non-Blocking AI Commentary & G2 Innings Summary

- `emitNextBall` commits the transaction and calls `onBallRecorded` listeners.
- **Step 1 (fast path):** `publishMatchEvent({ type: 'ball', ... })` runs immediately so all connected clients receive the ball in `< 1s`.
- **Step 2 (async background):** `generateAndPublishBallCommentary` runs fire-and-forget. Gemini is called *only* when `getConnectedClientCount(matchId) > 0`, `>= 4.5s` elapsed since the last LLM call, and `inFlightCount === 0`. Otherwise (or on `429`/`503`), it uses `buildDeterministicCommentary`. Either way it updates `balls.commentary` and publishes `{ type: 'commentary', matchId, seq, commentary }`.
- **Step 3 (G2 async on innings end):** `generateAndPublishInningsSummary` produces a concise recap + 3 Zod-validated highlights from the completed innings scorecard (with deterministic fallback), upserts into `innings_summaries`, and publishes `{ type: 'innings_summary', ... }`.

---

## Engineering Trade-Offs

| Decision | Choice Made | Why (vs Alternative) |
| --- | --- | --- |
| Real-time transport | Native `ws` | Zero protocol bloat, tiny client payload, explicit `/ws?matchId&since` control, and direct backpressure inspection (`ws.bufferedAmount`) vs Socket.IO's abstraction/fallback overhead. |
| Database access | Raw parameterized `pg` (`Pool`) | Exact control over `FOR UPDATE` / `FOR SHARE` row locks, `UNIQUE` conflict codes (`23505`), and zero ORM runtime overhead vs Prisma/TypeORM query generation. |
| Rate limiting | Atomic Redis Lua `EVAL` (`ZSET`) | True sliding window with zero TOCTOU race under concurrent bursts in 1 Redis round-trip vs naive `INCR`/`EXPIRE` fixed-window bursts or multi-command race conditions. |
| Cross-instance fan-out | Redis Pub/Sub (`krikbuzz:match:*`) | Sub-millisecond broadcast for ephemeral live UI updates with Postgres already serving as the durable replay log vs Kafka/Redis Streams operational overhead. |
| Hosting | Single unified Railway container | One Express 5 process serves `client/dist`, REST, and WS on a single origin (no CORS complexity, simple health check) with private internal Postgres/Redis networking. |

---

## What Breaks First at 100,000 Concurrent Fans?

1. **Single-Node WebSocket Fan-Out & File Descriptors (First):**
   - *Failure mode:* 100k open sockets exhaust single-process RAM (~1–2 GB just for socket buffers) and spend CPU looping `ws.send()` per ball.
   - *Fix:* Split into a stateless **WS Edge Tier** (e.g., 10–20 instances at 5k–10k sockets each behind an L4/sticky load balancer) subscribed to Redis Pub/Sub (or sharded Redis Streams/NATS). Coalesce/fan out inside each edge node and keep `demo` simulation in a dedicated singleton worker.
2. **PostgreSQL Connection Pool & `matches` Row Lock Contention (Second):**
   - *Failure mode:* 100k reconnecting clients querying `balls` simultaneously exhaust `max: 20` connections; `FOR SHARE` predictions compete with `FOR UPDATE` ball inserts on the same `demo` match row.
   - *Fix:* Put **PgBouncer** in front of Postgres, serve reconnect replay reads from read replicas or a Redis ring-buffer cache of the last 200 balls per match, and decouple prediction lock checks by checking over start state in Redis before asynchronous batch DB writes.
3. **Gemini API Rate Limits & Latency (Third):**
   - *Failure mode:* Popular matches trigger burst `/ask` questions and chat moderation spikes, quickly hitting Gemini quota limits.
   - *Fix:* Commentary is already singleton-writer and viewer-gated. For `/ask`, cache normalized question intents per `(matchId, lastSeq)` in Redis so 10,000 fans asking *"Who is the top scorer?"* hit Gemini once (or zero times if served from the deterministic FAQ matcher). For chat moderation, rely on Layer 1 fast-path regex + batched/queued Layer 2 checks with tiered fallback.
