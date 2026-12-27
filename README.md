# Krikbuzz Live

Real-time cricket broadcast platform built with **Express 5**, **native WebSockets (`ws`)**, **PostgreSQL**, **Redis**, **Gemini AI (`@google/genai`)**, and **React 19 + TypeScript + Tailwind CSS v4**.

**Live Deployment:** https://krikbuzz-production-ba31aa7f.up.railway.app  
*(Hosted on Railway with private PostgreSQL + Redis networking)*  
**Architecture Deep-Dive:** See [ARCHITECTURE.md](ARCHITECTURE.md)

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

## Feature Status

| ID | Feature | Status | How to Verify |
| --- | --- | --- | --- |
| **M1** | Auth & RBAC (`signup`, `login`, `admin` guards) | Done & Live | Sign up forces `role = 'fan'`; `POST /api/matches/demo/simulate` returns `401` unauth, `403` fan, `200` admin |
| **M2** | Pure Cricket Engine & 2.5s `demo` Simulator | Done & Live | `npm test` (cricket engine tests) + watch `GET /api/matches/demo/balls` advance monotonically across `cycle_id` |
| **M3** | Native `ws` Hub + 3-State Zero-Gap Reconnect Replay | Done & Live | Disconnect client during live match, reconnect with `?since=<seq>`, or run `node scripts/loadtest-ws.mjs` |
| **M4** | Over Predictions & Live Leaderboard | Done & Live | Pick `0-5`/`6-10`/`11+` in Predict tab; UI locks in pick, backend enforces `409` on dup/started over, scores `10`/`3`/`0` live |
| **M5** | Fan Chat, Atomic Redis Lua Rate Limit & 2-Layer AI Moderation | Done & Live | Send abusive text → `422`; burst >5 msgs in 10s → `429` with `Retry-After`; Admin Clear Chat → `DELETE /api/matches/:id/chat` |
| **M6** | Non-Blocking AI Commentary & Zero-Hallucination `/ask` | Done & Live | Balls broadcast before async `commentary`; ask `"Who is the top scorer?"` (grounded) vs career ODI average (clean refusal) |
| **M7** | Mobile-First React + Tailwind v4 Broadcast UI | Done & Live | Resize mobile/desktop viewports on the live URL (bottom tab bar `< lg`, 2-column dashboard `lg+`) |
| **G1** | Redis Pub/Sub Cross-Instance Fan-Out | Done & Live | Two server instances (`PORT=3000` sim ON, `PORT=3001` sim OFF) both deliver balls via `krikbuzz:match:*` |
| **G2** | AI Innings Summary (3 Highlights) | Done & Live | Complete Innings 1 on `demo`; card appears in Live tab and `GET /api/matches/demo/summaries` |
| **Bonus #1** | Voice "Ask the Match" (Web Speech API) | Done & Live | Open Ask AI tab in Chrome/Edge → click Mic button to speak + toggle "Read Aloud" |
| **Bonus #2** | Installable Offline Scorecard PWA | Done & Live | Click Install prompt / DevTools → Application → Service Workers (`sw.js`) + offline banner using `localStorage` snapshot |

---

## Test Logins

The database idempotently seeds a demo Fan account and an Admin account on startup (`server/src/db/migrate.ts`).

| Role | Email | Password | Capabilities |
| --- | --- | --- | --- |
| **Fan (Demo)** | `fan@krikbuzz.live` | `FanDemo123!` | Submit over predictions, post moderated chat, view leaderboard, ask AI |
| **Admin** | Configured via `ADMIN_EMAIL` env var | Configured via `ADMIN_PASSWORD` env var | All fan features + **Simulate Next Ball** (`POST /simulate`) & **Clear Chat** (`DELETE /chat`) |

*(You can also register any new fan account directly via the Sign In → Sign Up modal — signup always forces `role = 'fan'` server-side.)*

---

## Setup

```bash
# 1. Install workspace dependencies (single root lockfile for server + client)
npm install

# 2. Configure environment variables (see .env.example)
cp .env.example .env
# Populate DATABASE_URL, REDIS_URL (optional), JWT_SECRET, GEMINI_API_KEY, ADMIN_EMAIL, ADMIN_PASSWORD

# 3. Build frontend (client/dist) and backend (server/dist)
npm run build

# 4. Run offline backend unit tests (27 tests)
npm test

# 5. Start unified production server on http://0.0.0.0:3000
npm start
```

### Environment Variables (`.env.example`)

All required and optional environment variables are documented with safe placeholders in [`.env.example`](.env.example): `PORT`, `NODE_ENV`, `ENABLE_SIMULATOR`, `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_REASONING_MODEL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.

> **Windows PowerShell tip:** If script execution policy blocks `npm.ps1`, use `npm.cmd` (e.g., `npm.cmd run build`, `npm.cmd test`).

---

## Automated Verification & Load Testing

```bash
# Fast offline unit tests (27 tests, excludes contract suite)
npm test

# End-to-end HTTP + WS contract suite against local or deployed server
TEST_BASE_URL=http://127.0.0.1:3000 npm run test:contract
# Optional: pass ADMIN_EMAIL & ADMIN_PASSWORD to also verify 200 simulate + chat cleanup

# 50-client live WebSocket fan-out + reconnect replay load test against Railway
node scripts/loadtest-ws.mjs
```

---

## API & WebSocket Contract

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

**WebSocket Path:** `/ws?matchId=<id>&since=<seq>`  
**Event Types:** `ball`, `sync`, `commentary`, `leaderboard`, `chat`, `chat_cleared`, `innings_summary`.

---

## AI Usage Log

- **Development Tools:** Google Antigravity powered by Gemini (used for spec-driven sprint planning, scaffolding, TypeScript implementation, and test authoring).
- **In-App AI Model:** Gemini `gemini-3.5-flash-lite` via `@google/genai` (configured without deprecated `temperature`/`topP`/`topK` parameters) powering live commentary, Layer 2 chat moderation, zero-hallucination `/ask`, and G2 innings summaries.
- **Workflow:** Executed across 8 tightly scoped sprints with explicit `/plan` review gates before each implementation phase and live end-to-end verification after every sprint.
- **Notable Engineering Catches & Fixes (Human-Guided):**
  - Replaced Express 5-incompatible wildcard catch-alls with `app.use('/api', ...)` + `app.get('/{*splat}', ...)` to avoid `PathError`.
  - Discovered and fixed a TOCTOU race condition in the initial 4-command Redis rate limiter during a concurrent 6-message burst test by replacing it with a single atomic **Lua script (`EVAL`)**.
  - Hardened the 3-state WebSocket `ReplayBuffer` to attach `close`/`error` handlers *before* any `await`, deduplicate `LIVE` balls via `shouldSendLive`, and compute cycle-ending scorecards from the ball's own cycle.
  - Added a cold-boot replay flood guard in `useMatchSocket` (`since = max(0, serverLastSeq - 24)` when gap `> 120`) while keeping exact `lastSeqRef.current` for in-session reconnects.
  - Fixed `ChatTab` outer-window scroll jumping (`scrollIntoView` → inner `listRef.scrollTop`) and made `PredictTab` cycle-aware with a locked-in pick state card.
