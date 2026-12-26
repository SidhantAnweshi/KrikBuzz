import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { pool, redisCmd, redisSub } from '../db/index.js';
import {
  computeMatchScorecard,
  formatBallRow,
  type BallRow,
  type FormattedBall,
  type MatchMeta,
  type MatchScorecard,
} from '../engine/cricket.js';
import { ReplayBuffer } from './replayBuffer.js';

export interface WsBallEvent extends FormattedBall {
  type: 'ball';
  matchId: string;
  seq: number;
  scorecard?: MatchScorecard;
}

export interface WsSyncEvent {
  type: 'sync';
  matchId: string;
  lastSeq: number;
  scorecard: MatchScorecard;
}

export interface WsChatEvent {
  type: 'chat';
  matchId: string;
  message: Record<string, unknown>;
}

export interface WsChatClearedEvent {
  type: 'chat_cleared';
  matchId: string;
}

export interface WsCommentaryEvent {
  type: 'commentary';
  matchId: string;
  seq: number;
  commentary: string;
}

export interface WsLeaderboardEvent {
  type: 'leaderboard';
  matchId: string;
  leaderboard: unknown[];
}

export interface WsInningsSummaryEvent {
  type: 'innings_summary';
  matchId: string;
  cycleId: number;
  innings: 1 | 2;
  summaryText: string;
  highlights: string[];
}

export type WsMatchEvent =
  | WsBallEvent
  | WsSyncEvent
  | WsChatEvent
  | WsChatClearedEvent
  | WsCommentaryEvent
  | WsLeaderboardEvent
  | WsInningsSummaryEvent;

interface ClientSession {
  ws: WebSocket;
  matchId: string;
  replayBuffer: ReplayBuffer<WsMatchEvent>;
  isAlive: boolean;
}

const MATCH_CHANNEL_PREFIX = 'krikbuzz:match:';
const MATCH_CHANNEL_PATTERN = `${MATCH_CHANNEL_PREFIX}*`;
const MAX_BUFFERED_AMOUNT = 1_048_576; // 1 MB backpressure guard
const HEARTBEAT_INTERVAL_MS = 30_000;

const rooms = new Map<string, Set<ClientSession>>();
let wss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;
let pmessageHandler: ((pattern: string, channel: string, message: string) => void) | null = null;

function addSession(matchId: string, session: ClientSession): void {
  let set = rooms.get(matchId);
  if (!set) {
    set = new Set();
    rooms.set(matchId, set);
  }
  set.add(session);
}

function removeSession(matchId: string, session: ClientSession): void {
  const set = rooms.get(matchId);
  if (!set) return;
  set.delete(session);
  if (set.size === 0) {
    rooms.delete(matchId);
  }
}

function sendRawWithGuard(ws: WebSocket, rawJson: string): void {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }
  if (ws.bufferedAmount > MAX_BUFFERED_AMOUNT) {
    ws.terminate();
    return;
  }
  ws.send(rawJson);
}

function fanOutLocal(matchId: string, rawJson: string, event: WsMatchEvent): void {
  const set = rooms.get(matchId);
  if (!set || set.size === 0) {
    return;
  }

  for (const session of set) {
    if (session.ws.readyState !== WebSocket.OPEN) {
      continue;
    }

    if (session.replayBuffer.state === 'LIVE') {
      if (session.replayBuffer.shouldSendLive(event)) {
        sendRawWithGuard(session.ws, rawJson);
      }
    } else {
      session.replayBuffer.enqueueOrSend(
        event,
        (ev, cachedRaw) => {
          sendRawWithGuard(session.ws, cachedRaw ?? JSON.stringify(ev));
        },
        rawJson
      );
    }
  }
}

export async function publishMatchEvent(matchId: string, event: WsMatchEvent): Promise<void> {
  const rawJson = JSON.stringify(event);
  if (redisCmd && redisSub && redisCmd.status === 'ready' && redisSub.status === 'ready') {
    try {
      await redisCmd.publish(`${MATCH_CHANNEL_PREFIX}${matchId}`, rawJson);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[ws] Redis publish failed, falling back to local fan-out: ${msg}`);
    }
  }

  fanOutLocal(matchId, rawJson, event);
}

export function getConnectedClientCount(matchId?: string): number {
  if (matchId !== undefined) {
    return rooms.get(matchId)?.size ?? 0;
  }
  let total = 0;
  for (const set of rooms.values()) {
    total += set.size;
  }
  return total;
}

export async function initWebSocketHub(httpServer: http.Server): Promise<void> {
  wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  if (redisSub) {
    pmessageHandler = (_pattern: string, channel: string, message: string) => {
      if (!channel.startsWith(MATCH_CHANNEL_PREFIX)) {
        return;
      }
      const matchId = channel.slice(MATCH_CHANNEL_PREFIX.length);
      try {
        const parsed = JSON.parse(message) as WsMatchEvent;
        fanOutLocal(matchId, message, parsed);
      } catch (err) {
        console.error('[ws] Failed to parse Redis Pub/Sub message:', err);
      }
    };

    redisSub.on('pmessage', pmessageHandler);

    try {
      await redisSub.psubscribe(MATCH_CHANNEL_PATTERN);
      console.log(`[ws] Subscribed to Redis channel pattern ${MATCH_CHANNEL_PATTERN}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[ws] Redis psubscribe failed (local fan-out only): ${msg}`);
    }
  }

  wss.on('connection', async (ws: WebSocket, req: http.IncomingMessage) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '', 'http://localhost');
    } catch {
      ws.close(1008, 'Invalid URL');
      return;
    }

    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    const sinceParam = url.searchParams.get('since');

    if (!matchId) {
      ws.close(1008, 'Missing matchId query parameter');
      return;
    }

    let since = 0;
    if (sinceParam !== null && sinceParam !== '') {
      if (!/^\d+$/.test(sinceParam)) {
        ws.close(1008, 'Invalid since query parameter');
        return;
      }
      since = Number.parseInt(sinceParam, 10);
      if (!Number.isSafeInteger(since) || since < 0) {
        ws.close(1008, 'Invalid since query parameter');
        return;
      }
    }

    const session: ClientSession = {
      ws,
      matchId,
      replayBuffer: new ReplayBuffer<WsMatchEvent>(since),
      isAlive: true,
    };

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      removeSession(matchId, session);
    };

    // Attach close/error listeners BEFORE any await to prevent leaking sessions on mid-query disconnects.
    ws.on('pong', () => {
      session.isAlive = true;
    });
    ws.on('close', cleanup);
    ws.on('error', () => {
      cleanup();
      ws.terminate();
    });

    // Register immediately so live balls arriving during DB queries are buffered.
    addSession(matchId, session);

    try {
      const matchRes = await pool.query<MatchMeta>(
        `SELECT id, title, team_a, team_b, max_overs, status, cycle_id,
                current_innings, current_over, last_seq, batting_team, bowling_team
         FROM matches
         WHERE id = $1`,
        [matchId]
      );

      const match = matchRes.rows[0];
      if (!match) {
        cleanup();
        ws.close(1008, 'Match not found');
        return;
      }

      if (closed || ws.readyState !== WebSocket.OPEN) {
        return;
      }

      const [missedBallsRes, cycleBallsRes] = await Promise.all([
        pool.query<BallRow>(
          `SELECT *
           FROM balls
           WHERE match_id = $1 AND seq > $2
           ORDER BY seq ASC`,
          [matchId, since]
        ),
        pool.query<BallRow>(
          `SELECT *
           FROM balls
           WHERE match_id = $1 AND cycle_id = $2
           ORDER BY seq ASC`,
          [matchId, Number(match.cycle_id)]
        ),
      ]);

      if (closed || ws.readyState !== WebSocket.OPEN) {
        return;
      }

      const formattedDbBalls: WsBallEvent[] = missedBallsRes.rows.map((row) => ({
        type: 'ball' as const,
        ...formatBallRow(row),
      }));

      let syncScorecard = computeMatchScorecard(
        {
          ...match,
          cycle_id: Number(match.cycle_id),
          max_overs: Number(match.max_overs),
          current_innings: Number(match.current_innings) as 1 | 2,
          current_over: Number(match.current_over),
          last_seq: Number(match.last_seq),
        },
        cycleBallsRes.rows
      );

      // Synchronous flush + drain + transition to LIVE (zero awaits inside).
      const drainedBalls = session.replayBuffer.completeReplay(
        formattedDbBalls,
        (event, cachedRaw) => {
          sendRawWithGuard(ws, cachedRaw ?? JSON.stringify(event));
        }
      );

      // If a newer live ball with a scorecard was drained, prefer that newest scorecard in sync.
      for (let i = drainedBalls.length - 1; i >= 0; i--) {
        const ev = drainedBalls[i];
        if (ev.type === 'ball' && ev.scorecard) {
          syncScorecard = ev.scorecard;
          break;
        }
      }

      const syncEvent: WsSyncEvent = {
        type: 'sync',
        matchId,
        lastSeq: session.replayBuffer.lastSentSeq,
        scorecard: syncScorecard,
      };
      sendRawWithGuard(ws, JSON.stringify(syncEvent));
    } catch (err) {
      console.error('[ws] Error during client replay initialization:', err);
      cleanup();
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Internal server error');
      }
    }
  });

  heartbeatTimer = setInterval(() => {
    for (const set of rooms.values()) {
      for (const session of set) {
        if (!session.isAlive) {
          removeSession(session.matchId, session);
          session.ws.terminate();
          continue;
        }
        session.isAlive = false;
        if (session.ws.readyState === WebSocket.OPEN) {
          session.ws.ping();
        }
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
}

export async function closeWebSocketHub(): Promise<void> {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  if (redisSub && pmessageHandler) {
    redisSub.off('pmessage', pmessageHandler);
    pmessageHandler = null;
    try {
      await redisSub.punsubscribe(MATCH_CHANNEL_PATTERN);
    } catch {
      // Ignore during shutdown
    }
  }

  if (wss) {
    const server = wss;
    wss = null;
    for (const client of server.clients) {
      client.close(1001, 'Server shutting down');
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  rooms.clear();
}
