# Krikbuzz Live — Non-Negotiable Engineering Spec

## Stack & Verified 2026 Library Rules
- Unified single server: Express 5 (TypeScript 5.5+, ESM `"type": "module"`) + native `ws` in `server/`, serving compiled Vite + React + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) from `client/dist/` in production.
- **Express 5 rules:** NEVER use `app.get('*', ...)` or `app.get('/*', ...)` (throws `PathError`). Always use `app.get('/{*splat}', ...)` for SPA catch-all. Mount `express.json()` before routes; treat `req.query` as read-only.
- **Native WebSockets only:** NEVER use Socket.IO. Use `ws` on exact path `/ws?matchId=<id>&since=<seq>`.
- **Database:** Raw parameterized PostgreSQL via `pg` (`Pool`), schema in `server/src/db/schema.sql` (no Prisma). Build script MUST copy `schema.sql` to `server/dist/db/schema.sql`.
- **Redis:** `ioredis` with TWO separate clients (`redisCmd` for commands/rate-limiting, `redisSub` for Pub/Sub subscribe mode). Always attach `.on('error', ...)` handlers and gracefully degrade if `REDIS_URL` is unset.
- **Zod v4 rules:** Use `{ error: "..." }` (NEVER `required_error`, `invalid_type_error`, or `errorMap`) and read `result.error.issues`.
- **Gemini API (`@google/genai`):** Use `process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'` (and optional `GEMINI_REASONING_MODEL || 'gemini-helium'`). NEVER pass deprecated `temperature`, `top_p`, or `top_k` sampling parameters (returns HTTP 400 on 3.5 Flash-Lite / Gemini 4).
- **Binding:** Always listen on `0.0.0.0` and `Number(process.env.PORT || 3000)` for Railway.

## Exact Automated Test Contract (Zero Deviation Allowed)
- `GET /api/health` -> `200 { "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` -> `201 { "token": "...", "user": { id, email, name, role } }` (ALWAYS force `role = 'fan'` server-side)
- `POST /api/auth/login` `{ email, password }` -> `200 { "token": "...", "user": { id, email, name, role } }`
- Auth header: `Authorization: Bearer <token>`
- `GET /api/matches` -> list including always-live `demo` match
- `GET /api/matches/:id/balls?since=<seq>` -> `{ "balls": [...] }` (all balls strictly `seq > since` ordered `seq ASC`)
- `WS /ws?matchId=<id>&since=<seq>` -> JSON messages with `"type": "ball"` and strictly increasing integer `"seq"`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`bucket`: `'0-5' | '6-10' | '11+'`) -> locked when over starts, max 1 per fan per over, scored 10 exact / 3 adjacent / 0 otherwise
- `GET /api/matches/:id/leaderboard` -> live sorted prediction leaderboard
- `POST /api/matches/:id/chat` `{ text }` -> rate limit 5 msgs / 10s (`429`), AI moderation blocks abuse (`422`)
- `POST /api/matches/:id/ask` `{ question }` -> `{ "answer": "..." }` strictly grounded in deterministic DB stats; refuse unanswerable questions
- `POST /api/matches/:id/simulate` -> ADMIN ONLY (`401` unauthenticated, `403` for `fan`)

## Core Invariants
1. `demo` match simulator emits >= 1 ball every 2.5s and loops forever via `cycle_id` WITHOUT EVER resetting `seq` backwards.
2. Reconnect replay MUST buffer live balls arriving during the DB query, flush DB balls (`seq > since`), drain buffered balls (`seq > lastSentSeq`), then switch to live streaming.
3. AI commentary MUST run asynchronously AFTER DB write + WS broadcast; NEVER block `< 1s` fan-out. Only invoke LLM when >= 1 WS client is connected (deterministic cricket template fallback otherwise or on 429/error).
4. "Ask the match" MUST compute all stats deterministically in SQL/TS before calling the LLM; never ask the LLM to count or sum raw balls.