import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getStoredToken } from '../lib/api';
import type {
  AuthUser,
  ChatMessage,
  ConnectionStatus,
  FormattedBall,
  InningsSummary,
  LeaderboardEntry,
  MatchScorecard,
  PredictionRecord,
  WsEvent,
} from '../types';

const MAX_BALLS = 60;
const COLD_BOOT_GAP_THRESHOLD = 120;
const COLD_BOOT_WINDOW = 24;

interface OfflineSnapshot {
  scorecard: MatchScorecard | null;
  balls: FormattedBall[];
  lastSeq: number;
  summaries: InningsSummary[];
  savedAt: string;
}

function snapshotKey(matchId: string): string {
  return `krikbuzz_snapshot_${matchId}`;
}

function loadSnapshot(matchId: string): OfflineSnapshot | null {
  try {
    const raw = localStorage.getItem(snapshotKey(matchId));
    if (!raw) return null;
    return JSON.parse(raw) as OfflineSnapshot;
  } catch {
    return null;
  }
}

function saveSnapshot(matchId: string, snap: OfflineSnapshot): void {
  try {
    localStorage.setItem(
      snapshotKey(matchId),
      JSON.stringify({
        ...snap,
        balls: snap.balls.slice(0, MAX_BALLS),
        savedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function useMatchSocket(matchId: string, user: AuthUser | null) {
  const initialSnap = loadSnapshot(matchId);

  const [status, setStatus] = useState<ConnectionStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting'
  );
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(initialSnap?.scorecard ?? null);
  const [balls, setBalls] = useState<FormattedBall[]>(initialSnap?.balls ?? []);
  const [lastSeq, setLastSeq] = useState<number>(initialSnap?.lastSeq ?? 0);
  const [savedAt, setSavedAt] = useState<string | null>(initialSnap?.savedAt ?? null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>(initialSnap?.summaries ?? []);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const lastSeqRef = useRef<number>(initialSnap?.lastSeq ?? 0);
  const cycleIdRef = useRef<number | null>(initialSnap?.scorecard?.cycleId ?? null);
  const scorecardRef = useRef<MatchScorecard | null>(initialSnap?.scorecard ?? null);
  const ballsRef = useRef<FormattedBall[]>(initialSnap?.balls ?? []);
  const summariesRef = useRef<InningsSummary[]>(initialSnap?.summaries ?? []);
  const userRef = useRef<AuthUser | null>(user);
  userRef.current = user;

  const persist = useCallback(
    (nextScorecard: MatchScorecard | null, nextBalls: FormattedBall[], nextSeq: number, nextSummaries: InningsSummary[]) => {
      const now = new Date().toISOString();
      setSavedAt(now);
      saveSnapshot(matchId, {
        scorecard: nextScorecard,
        balls: nextBalls,
        lastSeq: nextSeq,
        summaries: nextSummaries,
        savedAt: now,
      });
    },
    [matchId]
  );

  const refreshMyPredictions = useCallback(async () => {
    if (!getStoredToken() || !userRef.current) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId);
      setMyPredictions(res.predictions);
    } catch {
      // Ignore transient errors
    }
  }, [matchId]);

  const refreshInitialRest = useCallback(async () => {
    const tasks: Array<Promise<void>> = [
      api
        .getChat(matchId)
        .then((r) => setChatMessages(r.messages))
        .catch(() => {}),
      api
        .getLeaderboard(matchId)
        .then((r) => setLeaderboard(r.leaderboard))
        .catch(() => {}),
      api
        .getSummaries(matchId)
        .then((r) => {
          summariesRef.current = r.summaries;
          setSummaries(r.summaries);
        })
        .catch(() => {}),
    ];

    if (getStoredToken() && userRef.current) {
      tasks.push(refreshMyPredictions());
    }
    await Promise.allSettled(tasks);
  }, [matchId, refreshMyPredictions]);

  useEffect(() => {
    void refreshMyPredictions();
  }, [user?.id, refreshMyPredictions]);

  useEffect(() => {
    let unmounted = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let backoffMs = 1000;
    let hasConnectedOnce = false;

    const handleCycleChange = (newCycleId: number) => {
      if (cycleIdRef.current !== null && cycleIdRef.current !== newCycleId) {
        summariesRef.current = [];
        setSummaries([]);
        setMyPredictions([]);
        void refreshMyPredictions();
      }
      cycleIdRef.current = newCycleId;
    };

    const connect = async (isColdLoad: boolean) => {
      if (unmounted) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(hasConnectedOnce ? 'reconnecting' : 'connecting');

      let since = lastSeqRef.current;

      // Prevent cold-boot replay flood if cached lastSeq is missing or far behind server
      if (isColdLoad) {
        try {
          const matchesRes = await api.getMatches();
          const match = matchesRes.matches.find((m) => m.id === matchId);
          if (match) {
            const serverLastSeq = match.scorecard.lastSeq;
            if (since === 0 || serverLastSeq - since > COLD_BOOT_GAP_THRESHOLD) {
              since = Math.max(0, serverLastSeq - COLD_BOOT_WINDOW);
              lastSeqRef.current = since;
              setLastSeq(since);
              // Reset old ball list when skipping ahead on cold load
              ballsRef.current = [];
              setBalls([]);
            }
          }
        } catch {
          // If REST fails, fall back to cached since
        }
        void refreshInitialRest();
      }

      if (unmounted) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (unmounted) return;
        hasConnectedOnce = true;
        backoffMs = 1000;
        setStatus('live');
      };

      ws.onmessage = (evt) => {
        if (unmounted) return;
        let msg: WsEvent;
        try {
          msg = JSON.parse(String(evt.data)) as WsEvent;
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          const { type: _t, scorecard: incomingScorecard, ...ball } = msg;
          if (incomingScorecard) {
            handleCycleChange(incomingScorecard.cycleId);
            scorecardRef.current = incomingScorecard;
            setScorecard(incomingScorecard);
          }

          if (ball.seq > lastSeqRef.current) {
            lastSeqRef.current = ball.seq;
            setLastSeq(ball.seq);
          }

          const existingIdx = ballsRef.current.findIndex((b) => b.seq === ball.seq);
          let nextBalls: FormattedBall[];
          if (existingIdx >= 0) {
            nextBalls = ballsRef.current.map((b, i) =>
              i === existingIdx ? { ...b, ...ball, commentary: ball.commentary ?? b.commentary } : b
            );
          } else {
            nextBalls = [ball, ...ballsRef.current]
              .sort((a, b) => b.seq - a.seq)
              .slice(0, MAX_BALLS);
          }
          ballsRef.current = nextBalls;
          setBalls(nextBalls);
          persist(scorecardRef.current, nextBalls, lastSeqRef.current, summariesRef.current);
          return;
        }

        if (msg.type === 'sync') {
          handleCycleChange(msg.scorecard.cycleId);
          scorecardRef.current = msg.scorecard;
          setScorecard(msg.scorecard);
          if (msg.lastSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSeq;
            setLastSeq(msg.lastSeq);
          }
          persist(msg.scorecard, ballsRef.current, lastSeqRef.current, summariesRef.current);
          return;
        }

        if (msg.type === 'commentary') {
          const nextBalls = ballsRef.current.map((b) =>
            b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b
          );
          ballsRef.current = nextBalls;
          setBalls(nextBalls);
          persist(scorecardRef.current, nextBalls, lastSeqRef.current, summariesRef.current);
          return;
        }

        if (msg.type === 'leaderboard') {
          setLeaderboard(msg.leaderboard);
          if (userRef.current && getStoredToken()) {
            void refreshMyPredictions();
          }
          return;
        }

        if (msg.type === 'chat') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            return [...prev.slice(-99), msg.message];
          });
          return;
        }

        if (msg.type === 'chat_cleared') {
          setChatMessages([]);
          return;
        }

        if (msg.type === 'innings_summary') {
          const nextEntry: InningsSummary = {
            matchId: msg.matchId,
            cycleId: msg.cycleId,
            innings: msg.innings,
            summaryText: msg.summaryText,
            highlights: msg.highlights,
          };
          const others = summariesRef.current.filter(
            (s) => !(s.cycleId === msg.cycleId && s.innings === msg.innings)
          );
          const nextSummaries = [...others, nextEntry].sort((a, b) => a.innings - b.innings);
          summariesRef.current = nextSummaries;
          setSummaries(nextSummaries);
          persist(scorecardRef.current, ballsRef.current, lastSeqRef.current, nextSummaries);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };

      ws.onclose = () => {
        if (unmounted) return;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        const delay = backoffMs;
        backoffMs = Math.min(backoffMs * 2, 10_000);
        reconnectTimer = window.setTimeout(() => {
          void connect(false);
        }, delay);
      };
    };

    const handleOnline = () => {
      setIsOnline(true);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      backoffMs = 1000;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        void connect(false);
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      setStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void connect(true);

    return () => {
      unmounted = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [matchId, persist, refreshInitialRest, refreshMyPredictions]);

  return {
    status,
    isOnline,
    scorecard,
    balls,
    lastSeq,
    savedAt,
    leaderboard,
    chatMessages,
    summaries,
    myPredictions,
    refreshMyPredictions,
  };
}
