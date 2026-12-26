# Krikbuzz Live

Real-time cricket broadcast platform built with **Express 5**, **native WebSockets (`ws`)**, **PostgreSQL**, **Redis**, **Gemini AI (`@google/genai`)**, and **React + TypeScript + Tailwind CSS v4**.

**Live Deployment:** https://krikbuzz-production-ba31aa7f.up.railway.app  
*(Hosted on Railway with private PostgreSQL + Redis networking)*

---

## Feature Checklist

- [x] **M1 — Auth & RBAC:** JWT (`HS256`, `7d`) signup/login with `bcryptjs`, server-enforced `fan` role on signup, seeded `admin` account, `401`/`403` guards.
- [x] **M2 — Cricket Engine & Always-Live Simulator:** Pure scorecard engine (`cricket.ts`) handling wides, no-balls, byes, leg-byes, strike rates, economy, and over-by-over totals. Transactional 2.5s `demo` simulator looping via `cycle_id` without ever resetting `seq`.
- [x] **M3 — Native WebSocket Hub & Zero-Gap Replay:** `ws` server on `/ws?matchId=<id>&since=<seq>` with 3-state replay buffer (`REPLAYING` → `LIVE`), 30s `ping`/`pong` heartbeat, and 1 MB backpressure guard.
- [x] **M4 — Over Predictions & Live Leaderboard:** `0-5` / `6-10` / `11+` buckets locked via `FOR SHARE` when an over starts, duplicate `409` protection, `10` / `3` / `0` scoring, live WS leaderboard updates, and locked-in UI confirmation cards.
- [x] **M5 — Fan Chat, Rate Limiting & AI Moderation:** Atomic Redis Lua sliding-window rate limiter (`5 msgs / 10s` → `429` with `Retry-After`) + 2-layer moderation (deterministic regex + Gemini Flash-Lite JSON check → `422`). Admin-only Clear Chat (`DELETE /api/matches/:id/chat`) synced live over WS.
- [x] **M6 — AI Commentary & Zero-Hallucination "Ask the Match":** Non-blocking, viewer-gated ball commentary with deterministic fallback. `/api/matches/:id/ask` computes all stats deterministically in SQL/TS before calling Gemini and cleanly refuses unanswerable questions.
- [x] **M7 — Mobile-First Broadcast UI:** Dark stadium theme (`slate-950`, emerald/amber/rose accents, `tabular-nums`), sticky scoreboard, mobile bottom nav, desktop 2-column dashboard, and admin controls.
- [x] **G1 — Redis Pub/Sub Multi-Instance Fan-Out:** Separate `redisCmd` and `redisSub` clients broadcasting across instances via `krikbuzz:match:*`.
- [x] **G2 — AI Innings Summary:** Automatic post-innings summary with 3 grounded highlights persisted to `innings_summaries` and pushed over WS.
- [x] **Bonus #1 — Voice "Ask the Match":** Web Speech API microphone input and optional speech synthesis read-aloud toggle.
- [x] **Bonus #2 — Offline Scorecard PWA:** Installable manifest, custom SVG icon, vanilla Service Worker (`sw.js`), and `localStorage` snapshot hydration for instant offline viewing.

---

## Architecture

```text
+--------------------+         HTTP / Native WS         +-----------------------------+
|  Browser / PWA     | <------------------------------> |  Express 5 + ws Hub         |
|  React + TW v4     |   /api/*   &   /ws?matchId=...   |  (Single Node.js Process)   |
|  SW + localStorage |                                  |  Static SPA: client/dist    |
+--------------------+                                  +----+---------+---------+----+
                                                             |         |         |
                                    Parameterized SQL (pg)   |         |         |  @google/genai
                                                             v         |         v
                                                     +------------+    |   +----------------+
                                                     | PostgreSQL |    |   | Gemini API     |
                                                     | (Source of |    |   | gemini-3.5-    |
                                                     |   Truth)   |    |   |   flash-lite   |
                                                     +------------+    |   +----------------+
                                                                       |
                                            redisCmd (Lua RL + PUB)    v    redisSub (PSUB)
                                                                +------------+
                                                                |   Redis    |
                                                                | krikbuzz:  |
                                                                |  match:*   |
                                                                +------------+
```

---

## Key Engineering Highlights

1. **Zero-Gap Reconnect Replay (`ReplayBuffer`):** New WebSocket connections register in the match room *before* querying Postgres for missed balls (`seq > since`). Concurrent live events buffer in `REPLAYING`, DB balls flush first, overlapping buffered balls are deduplicated (`seq > lastSentSeq`), non-ball events drain after balls, and the socket flips synchronously to `LIVE` with zero `await`s inside the transition.
2. **Single-Serialization Fan-Out & Backpressure:** `publishMatchEvent` calls `JSON.stringify` once per event, sends pre-serialized payloads to all `LIVE` sockets (still deduplicating `seq <= lastSentSeq`), terminates slow consumers exceeding `1 MB` `bufferedAmount`, and runs a 30s `ping`/`pong` heartbeat.
3. **Atomic Redis Lua Rate Limiter:** Chat rate limiting (`5 / 10s`) runs inside a single Redis `EVAL` Lua script (`ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, `PEXPIRE`), eliminating TOCTOU race conditions under concurrent bursts (with an automatic in-memory fallback if Redis is unavailable).
4. **Grounded AI Without Hallucinations:** `/ask` computes tied `topScorers`, `topWicketTakers`, `highestScoringOver`, extras, boundaries, and full scorecards deterministically in TypeScript/SQL first; the LLM only formats answers from that exact JSON snapshot and refuses external queries.
5. **Non-Blocking Commentary:** Ball rows persist and broadcast over WS immediately (`< 1s` fan-out). Commentary runs asynchronously afterwards, invokes Gemini only when `>= 1` WS client is connected (with a 4.5s cooldown and max 1 in-flight call), and falls back instantly to deterministic cricket templates on `429`/`503`/errors.

---

## API & WebSocket Contract

### REST Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | DB connectivity check (`200 { "status": "ok" }`) |
| `POST` | `/api/auth/signup` | Public | Register fan account (`role` always forced to `'fan'`) |
| `POST` | `/api/auth/login` | Public | Login and receive `HS256` JWT |
| `GET` | `/api/matches` | Public | List matches including always-live `demo` summary |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | All balls with `seq > since` ordered `ASC` |
| `POST` | `/api/matches/:id/simulate` | Admin | Emit next ball immediately (`401`/`403` otherwise) |
| `POST` | `/api/matches/:id/predictions` | Auth | Submit over bucket (`0-5` \| `6-10` \| `11+`), `409` if locked/dup |
| `GET` | `/api/matches/:id/predictions/me` | Auth | Logged-in user's picks for the current cycle |
| `GET` | `/api/matches/:id/leaderboard` | Public | Sorted prediction leaderboard |
| `GET` | `/api/matches/:id/chat` | Public | Latest 50 chat messages (chronological `ASC`) |
| `POST` | `/api/matches/:id/chat` | Auth | Post chat message (`429` rate limit, `422` moderation) |
| `DELETE` | `/api/matches/:id/chat` | Admin | Clear all chat messages and broadcast `chat_cleared` |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Q&A (`200 { "answer": "..." }`, rate-limited) |
| `GET` | `/api/matches/:id/summaries` | Public | AI innings summaries & 3 highlights for current cycle |

### WebSocket Events (`/ws?matchId=<id>&since=<seq>`)

| `type` | Payload Highlights |
| --- | --- |
| `ball` | Full `FormattedBall` (integer `seq`) + updated `scorecard` |
| `sync` | Final `lastSeq` after replay drain + latest `scorecard` |
| `commentary` | `{ seq, commentary }` patching the matching ball live |
| `leaderboard` | Updated ranked `leaderboard[]` after an over completes |
| `chat` | Newly persisted, moderated chat `message` |
| `chat_cleared` | `{ matchId }` instructing clients to clear chat state |
| `innings_summary` | `{ cycleId, innings, summaryText, highlights[3] }` |

---

## Local Setup & Verification

```bash
# 1. Install workspace dependencies (root lockfile for server + client)
npm install

# 2. Configure environment
cp .env.example .env
# Fill in DATABASE_URL, REDIS_URL (optional), JWT_SECRET, GEMINI_API_KEY, ADMIN_EMAIL, ADMIN_PASSWORD

# 3. Build frontend (client/dist) and backend (server/dist)
npm run build

# 4. Run backend unit tests (Vitest)
npm test

# 5. Start unified production server on http://0.0.0.0:3000
npm start
```

> **Windows PowerShell tip:** If execution policy blocks `npm.ps1`, run commands with `npm.cmd` (e.g., `npm.cmd run build`).
