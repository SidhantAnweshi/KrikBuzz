# Krikbuzz Live — Architecture & Engineering Design

## System Architecture

```text
+-----------------------+       HTTPS / WSS (Native ws)       +----------------------------------+
|   Browser / PWA       | <---------------------------------> |  Express 5 + Native ws Hub       |
|  React 19 + Vite      |   /api/*   &   /ws?matchId&since    |  Single Node.js ESM Process      |
|  Tailwind CSS v4      |                                     |  Serves SPA from client/dist     |
|  sw.js + localStorage |                                     +-----+-----------+----------+-----+
+-----------------------+                                           |           |          |
                                           Parameterized SQL (pg)   |           |          | @google/genai
                                                                    v           |          v
                                                            +--------------+    |    +-----------------+
                                                            |  PostgreSQL  |    |    |   Gemini API    |
                                                            |  (Source of  |    |    |  gemini-3.5-    |
                                                            |    Truth)    |    |    |   flash-lite    |
                                                            +--------------+    |    +-----------------+
                                                                                |
                                                    redisCmd (Lua RL + PUBLISH) v redisSub (PSUBSCRIBE)
                                                                        +--------------+
                                                                        |    Redis     |
                                                                        |  krikbuzz:   |
                                                                        |   match:*    |
                                                                        +--------------+
```

---

## Data Model

### PostgreSQL (`server/src/db/schema.sql`)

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

```text
Client connects: /ws?matchId=demo&since=S
  │
  ├─► 1. Validate matchId & since (close 1008 if invalid)
  ├─► 2. Attach ws.on('close') / ws.on('error') BEFORE any await (zero leak guarantee)
  ├─► 3. Create ReplayBuffer(S) in state = REPLAYING & register in rooms.get(matchId)
  │        └── Any live Redis/local events arriving during DB query are pushed to liveBuffer (cap 500)
  ├─► 4. Query Postgres: balls WHERE match_id = $1 AND seq > S ORDER BY seq ASC
  ├─► 5. Synchronously (zero awaits inside):
  │        a. Flush DB balls (seq > lastSentSeq), advancing lastSentSeq
  │        b. Drain buffered ball events (seq > lastSentSeq), deduplicating overlaps
  │        c. Drain buffered non-ball events (chat, commentary, leaderboard) after balls
  │        d. Clear liveBuffer & switch state -> LIVE
  └─► 6. Send { type: 'sync', matchId, lastSeq, scorecard }
           └── Subsequent LIVE events pass through shouldSendLive() & reuse pre-serialized JSON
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
