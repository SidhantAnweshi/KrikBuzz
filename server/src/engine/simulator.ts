import { pool } from '../db/index.js';
import {
  computeMatchScorecard,
  formatBallRow,
  type BallRow,
  type ExtraType,
  type FormattedBall,
  type InningsScorecard,
  type MatchMeta,
  type MatchScorecard,
} from './cricket.js';

interface TeamRoster {
  players: string[];
  bowlers: string[];
}

const ROSTERS: Record<string, TeamRoster> = {
  India: {
    players: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Axar Patel',
      'Ravindra Jadeja',
    ],
  },
  Australia: {
    players: [
      'Travis Head',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Josh Inglis',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
      'Nathan Ellis',
    ],
    bowlers: [
      'Mitchell Starc',
      'Pat Cummins',
      'Josh Hazlewood',
      'Adam Zampa',
      'Nathan Ellis',
      'Glenn Maxwell',
    ],
  },
};

function getRoster(teamName: string): TeamRoster {
  return (
    ROSTERS[teamName] ?? {
      players: Array.from({ length: 11 }, (_, i) => `${teamName} Batter ${i + 1}`),
      bowlers: Array.from({ length: 5 }, (_, i) => `${teamName} Bowler ${i + 1}`),
    }
  );
}

export interface SimulatedBallEvent {
  matchId: string;
  cycleId: number;
  ball: FormattedBall;
  scorecard: MatchScorecard;
  overCompleted?: {
    innings: 1 | 2;
    overNum: number;
    totalRuns: number;
  };
  inningsCompleted?: {
    innings: 1 | 2;
    scorecard: InningsScorecard;
  };
  cycleReset?: boolean;
}

type BallListener = (payload: SimulatedBallEvent) => void;
const listeners = new Set<BallListener>();

export function onBallRecorded(cb: BallListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

interface DeliveryOutcome {
  runsBatsman: number;
  runsExtras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

function rollDelivery(): DeliveryOutcome {
  const r = Math.random();
  if (r < 0.24) {
    return { runsBatsman: 0, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.50) {
    return { runsBatsman: 1, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.62) {
    return { runsBatsman: 2, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.65) {
    return { runsBatsman: 3, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.77) {
    return { runsBatsman: 4, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.85) {
    return { runsBatsman: 6, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.89) {
    return { runsBatsman: 0, runsExtras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  }
  if (r < 0.91) {
    return { runsBatsman: 0, runsExtras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  }
  if (r < 0.925) {
    return { runsBatsman: 0, runsExtras: 1, extraType: 'bye', isLegal: true, isWicket: false, wicketType: null };
  }
  if (r < 0.94) {
    return { runsBatsman: 0, runsExtras: 1, extraType: 'legbye', isLegal: true, isWicket: false, wicketType: null };
  }
  const wicketTypes = ['caught', 'bowled', 'lbw', 'caught behind'];
  const wicketType = wicketTypes[Math.floor(Math.random() * wicketTypes.length)];
  return { runsBatsman: 0, runsExtras: 0, extraType: 'none', isLegal: true, isWicket: true, wicketType };
}

interface DerivedCreaseState {
  striker: string;
  nonStriker: string;
  bowler: string;
  legalBallsInOver: number;
  ballInOverNext: number;
  wickets: number;
  runs: number;
  overRunsBefore: number;
}

function deriveCreaseState(
  inningsBalls: BallRow[],
  battingRoster: string[],
  bowlingRoster: string[],
  currentOver: number
): DerivedCreaseState {
  let striker = battingRoster[0];
  let nonStriker = battingRoster[1];
  let nextBatterIdx = 2;
  let legalBallsInOver = 0;
  let ballInOverNext = 1;
  let wickets = 0;
  let runs = 0;
  let overRunsBefore = 0;

  for (const ball of inningsBalls) {
    const ballRuns = Number(ball.runs_batsman) + Number(ball.runs_extras);
    runs += ballRuns;

    if (Number(ball.over_num) === currentOver) {
      overRunsBefore += ballRuns;
      ballInOverNext = Number(ball.ball_in_over) + 1;
      if (ball.is_legal) {
        legalBallsInOver += 1;
      }
    }

    if (ball.is_wicket) {
      wickets += 1;
      const incoming = battingRoster[nextBatterIdx] ?? battingRoster[battingRoster.length - 1];
      nextBatterIdx += 1;
      if (ball.dismissed_player === nonStriker) {
        nonStriker = incoming;
      } else {
        striker = incoming;
      }
    } else {
      const runningRuns =
        ball.extra_type === 'wide' || ball.extra_type === 'noball'
          ? Number(ball.runs_batsman)
          : ballRuns;
      if (runningRuns % 2 === 1) {
        const tmp = striker;
        striker = nonStriker;
        nonStriker = tmp;
      }
    }

    // Rotate strike at end of each completed over
    if (ball.is_legal && Number(ball.over_num) < currentOver) {
      const overLegalCount = inningsBalls.filter(
        (b) => Number(b.over_num) === Number(ball.over_num) && b.is_legal && Number(b.seq) <= Number(ball.seq)
      ).length;
      if (overLegalCount === 6) {
        const tmp = striker;
        striker = nonStriker;
        nonStriker = tmp;
      }
    }
  }

  const bowler = bowlingRoster[(currentOver - 1) % bowlingRoster.length];

  return {
    striker,
    nonStriker,
    bowler,
    legalBallsInOver,
    ballInOverNext,
    wickets,
    runs,
    overRunsBefore,
  };
}

export async function emitNextBall(matchId: string): Promise<SimulatedBallEvent> {
  const client = await pool.connect();
  let event: SimulatedBallEvent;

  try {
    await client.query('BEGIN');

    const matchRes = await client.query<MatchMeta>(
      `SELECT id, title, team_a, team_b, max_overs, status, cycle_id,
              current_innings, current_over, last_seq, batting_team, bowling_team
       FROM matches
       WHERE id = $1
       FOR UPDATE`,
      [matchId]
    );

    const match = matchRes.rows[0];
    if (!match) {
      throw new Error(`Match not found: ${matchId}`);
    }

    const cycleId = Number(match.cycle_id);
    const currentInnings = Number(match.current_innings) as 1 | 2;
    const currentOver = Number(match.current_over);
    const maxOvers = Number(match.max_overs);
    const lastSeq = Number(match.last_seq);

    const cycleBallsRes = await client.query<BallRow>(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND cycle_id = $2
       ORDER BY seq ASC`,
      [matchId, cycleId]
    );

    const cycleBalls = cycleBallsRes.rows;
    const innings1Balls = cycleBalls.filter((b) => Number(b.innings) === 1);
    const inningsBalls = cycleBalls.filter((b) => Number(b.innings) === currentInnings);

    const battingRoster = getRoster(match.batting_team).players;
    const bowlingRoster = getRoster(match.bowling_team).bowlers;
    const crease = deriveCreaseState(inningsBalls, battingRoster, bowlingRoster, currentOver);

    const outcome = rollDelivery();
    const nextSeq = lastSeq + 1;
    const dismissedPlayer = outcome.isWicket ? crease.striker : null;

    const insertRes = await client.query<BallRow>(
      `INSERT INTO balls (
         match_id, cycle_id, seq, innings, over_num, ball_in_over,
         batsman, non_striker, bowler, runs_batsman, runs_extras,
         extra_type, is_legal, is_wicket, wicket_type, dismissed_player, commentary
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NULL)
       RETURNING *`,
      [
        matchId,
        cycleId,
        nextSeq,
        currentInnings,
        currentOver,
        crease.ballInOverNext,
        crease.striker,
        crease.nonStriker,
        crease.bowler,
        outcome.runsBatsman,
        outcome.runsExtras,
        outcome.extraType,
        outcome.isLegal,
        outcome.isWicket,
        outcome.wicketType,
        dismissedPlayer,
      ]
    );

    const insertedRow = insertRes.rows[0];
    const updatedCycleBalls = [...cycleBalls, insertedRow];
    const ballRuns = outcome.runsBatsman + outcome.runsExtras;
    const newInningsRuns = crease.runs + ballRuns;
    const newWickets = crease.wickets + (outcome.isWicket ? 1 : 0);
    const newLegalInOver = crease.legalBallsInOver + (outcome.isLegal ? 1 : 0);

    let nextInnings: 1 | 2 = currentInnings;
    let nextOver = currentOver;
    let nextCycleId = cycleId;
    let nextBattingTeam = match.batting_team;
    let nextBowlingTeam = match.bowling_team;

    let overCompleted: SimulatedBallEvent['overCompleted'];
    let inningsCompleted: SimulatedBallEvent['inningsCompleted'];
    let cycleReset: boolean | undefined;

    if (newLegalInOver >= 6) {
      overCompleted = {
        innings: currentInnings,
        overNum: currentOver,
        totalRuns: crease.overRunsBefore + ballRuns,
      };
      nextOver = currentOver + 1;
    }

    const innings1Total = innings1Balls.reduce(
      (sum, b) => sum + Number(b.runs_batsman) + Number(b.runs_extras),
      0
    );
    const target = currentInnings === 2 ? innings1Total + 1 : null;
    const oversFinished = newLegalInOver >= 6 && currentOver >= maxOvers;
    const allOut = newWickets >= 10;
    const targetChased = target !== null && newInningsRuns >= target;

    if (oversFinished || allOut || targetChased) {
      if (currentInnings === 1) {
        nextInnings = 2;
        nextOver = 1;
        nextBattingTeam = match.team_b;
        nextBowlingTeam = match.team_a;
      } else {
        // Loop forever via cycle_id without ever resetting last_seq backwards
        nextCycleId = cycleId + 1;
        nextInnings = 1;
        nextOver = 1;
        nextBattingTeam = match.team_a;
        nextBowlingTeam = match.team_b;
        cycleReset = true;
      }
    }

    await client.query(
      `UPDATE matches
       SET cycle_id = $1,
           current_innings = $2,
           current_over = $3,
           last_seq = $4,
           batting_team = $5,
           bowling_team = $6,
           updated_at = NOW()
       WHERE id = $7`,
      [nextCycleId, nextInnings, nextOver, nextSeq, nextBattingTeam, nextBowlingTeam, matchId]
    );

    await client.query('COMMIT');

    // Compute scorecard from the ball's own cycle so a cycle-ending ball shows the finished total.
    const scorecardMeta: MatchMeta = {
      ...match,
      cycle_id: cycleId,
      current_innings: currentInnings,
      current_over: currentOver,
      last_seq: nextSeq,
      batting_team: match.batting_team,
      bowling_team: match.bowling_team,
    };
    const scorecard = computeMatchScorecard(scorecardMeta, updatedCycleBalls);

    if (oversFinished || allOut || targetChased) {
      inningsCompleted = {
        innings: currentInnings,
        scorecard: currentInnings === 1 ? scorecard.innings1 : scorecard.innings2,
      };
    }

    event = {
      matchId,
      cycleId,
      ball: formatBallRow(insertedRow),
      scorecard,
      ...(overCompleted ? { overCompleted } : {}),
      ...(inningsCompleted ? { inningsCompleted } : {}),
      ...(cycleReset ? { cycleReset } : {}),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  for (const listener of listeners) {
    try {
      listener(event);
    } catch (err) {
      console.error('[simulator] Listener error:', err);
    }
  }

  return event;
}

let simTimer: NodeJS.Timeout | null = null;
let simRunning = false;

export function startDemoSimulator(intervalMs = 2500): void {
  if (simRunning) {
    return;
  }
  simRunning = true;
  console.log(`[simulator] Starting demo simulator (interval ${intervalMs}ms).`);

  const tick = async () => {
    if (!simRunning) {
      return;
    }
    try {
      await emitNextBall('demo');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[simulator] Failed to emit demo ball:', msg);
    } finally {
      if (simRunning) {
        simTimer = setTimeout(() => {
          void tick();
        }, intervalMs);
      }
    }
  };

  simTimer = setTimeout(() => {
    void tick();
  }, intervalMs);
}

export function stopDemoSimulator(): void {
  simRunning = false;
  if (simTimer) {
    clearTimeout(simTimer);
    simTimer = null;
  }
  console.log('[simulator] Demo simulator stopped.');
}
