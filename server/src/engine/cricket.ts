export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export interface BallRow {
  id: string;
  match_id: string;
  cycle_id: number;
  seq: number;
  innings: 1 | 2;
  over_num: number;
  ball_in_over: number;
  batsman: string;
  non_striker: string;
  bowler: string;
  runs_batsman: number;
  runs_extras: number;
  extra_type: ExtraType;
  is_legal: boolean;
  is_wicket: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  commentary: string | null;
  created_at: Date | string;
}

export interface FormattedBall {
  id: string;
  matchId: string;
  cycleId: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  batsman: string;
  nonStriker: string;
  bowler: string;
  runsBatsman: number;
  runsExtras: number;
  totalRuns: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  commentary: string | null;
  createdAt: string;
}

export function formatBallRow(row: BallRow): FormattedBall {
  const runsBatsman = Number(row.runs_batsman);
  const runsExtras = Number(row.runs_extras);
  return {
    id: row.id,
    matchId: row.match_id,
    cycleId: Number(row.cycle_id),
    seq: Number(row.seq),
    innings: Number(row.innings) as 1 | 2,
    over: Number(row.over_num),
    ballInOver: Number(row.ball_in_over),
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runsBatsman,
    runsExtras,
    totalRuns: runsBatsman + runsExtras,
    extraType: row.extra_type,
    isLegal: Boolean(row.is_legal),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type ?? null,
    dismissedPlayer: row.dismissed_player ?? null,
    commentary: row.commentary ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export interface BallRecord {
  seq: number;
  innings: 1 | 2;
  over_num: number;
  ball_in_over: number;
  batsman: string;
  non_striker: string;
  bowler: string;
  runs_batsman: number;
  runs_extras: number;
  extra_type: ExtraType;
  is_legal: boolean;
  is_wicket: boolean;
  wicket_type: string | null;
  dismissed_player: string | null;
  commentary?: string | null;
}

export interface ExtrasBreakdown {
  total: number;
  wides: number;
  noballs: number;
  byes: number;
  legbyes: number;
}

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface InningsScorecard {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: ExtrasBreakdown;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overRuns: Record<number, number>;
  recentBalls: BallRecord[];
}

export interface MatchMeta {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  max_overs: number;
  status: 'live' | 'completed';
  cycle_id: number;
  current_innings: 1 | 2;
  current_over: number;
  last_seq: number;
  batting_team: string;
  bowling_team: string;
}

export interface MatchScorecard {
  matchId: string;
  cycleId: number;
  maxOvers: number;
  currentInnings: 1 | 2;
  currentOver: number;
  lastSeq: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
  requiredRunRate: number | null;
  current: InningsScorecard;
  innings1: InningsScorecard;
  innings2: InningsScorecard;
}

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safeBalls / 6)}.${safeBalls % 6}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return Number(((runs / legalBalls) * 6).toFixed(2));
}

export function getRunsBucket(runs: number): '0-5' | '6-10' | '11+' {
  if (runs <= 5) {
    return '0-5';
  }
  if (runs <= 10) {
    return '6-10';
  }
  return '11+';
}

export function computeInningsScorecard(
  balls: BallRecord[],
  innings: 1 | 2,
  battingTeam: string,
  bowlingTeam: string
): InningsScorecard {
  const inningsBalls = balls.filter((b) => b.innings === innings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras: ExtrasBreakdown = {
    total: 0,
    wides: 0,
    noballs: 0,
    byes: 0,
    legbyes: 0,
  };

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overRuns: Record<number, number> = {};

  const ensureBatter = (name: string): BatterStats => {
    let stats = batterMap.get(name);
    if (!stats) {
      stats = {
        name,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
      };
      batterMap.set(name, stats);
    }
    return stats;
  };

  const ensureBowler = (name: string): BowlerStats => {
    let stats = bowlerMap.get(name);
    if (!stats) {
      stats = {
        name,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      };
      bowlerMap.set(name, stats);
    }
    return stats;
  };

  for (const ball of inningsBalls) {
    const ballRuns = ball.runs_batsman + ball.runs_extras;
    runs += ballRuns;
    overRuns[ball.over_num] = (overRuns[ball.over_num] ?? 0) + ballRuns;

    if (ball.is_legal) {
      legalBalls += 1;
    }

    if (ball.runs_extras > 0) {
      extras.total += ball.runs_extras;
      if (ball.extra_type === 'wide') extras.wides += ball.runs_extras;
      else if (ball.extra_type === 'noball') extras.noballs += ball.runs_extras;
      else if (ball.extra_type === 'bye') extras.byes += ball.runs_extras;
      else if (ball.extra_type === 'legbye') extras.legbyes += ball.runs_extras;
    }

    const batter = ensureBatter(ball.batsman);
    ensureBatter(ball.non_striker);
    batter.runs += ball.runs_batsman;
    if (ball.extra_type !== 'wide') {
      batter.ballsFaced += 1;
    }
    if (ball.runs_batsman === 4) batter.fours += 1;
    if (ball.runs_batsman === 6) batter.sixes += 1;

    const bowler = ensureBowler(ball.bowler);
    if (ball.is_legal) {
      bowler.legalBalls += 1;
    }
    // Bowler concedes batsman runs + wide/noball extras (exclude byes and legbyes)
    const bowlerExtras =
      ball.extra_type === 'wide' || ball.extra_type === 'noball' ? ball.runs_extras : 0;
    bowler.runsConceded += ball.runs_batsman + bowlerExtras;

    if (ball.is_wicket) {
      wickets += 1;
      const outName = ball.dismissed_player ?? ball.batsman;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      outBatter.dismissal = ball.wicket_type
        ? `${ball.wicket_type} b ${ball.bowler}`
        : `b ${ball.bowler}`;

      if (ball.wicket_type !== 'run out') {
        bowler.wickets += 1;
      }
    }
  }

  const batters = Array.from(batterMap.values()).map((b) => ({
    ...b,
    strikeRate: b.ballsFaced > 0 ? Number(((b.runs / b.ballsFaced) * 100).toFixed(2)) : 0,
  }));

  const bowlers = Array.from(bowlerMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: calculateRunRate(bw.runsConceded, bw.legalBalls),
  }));

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    batters,
    bowlers,
    overRuns,
    recentBalls: inningsBalls.slice(-12),
  };
}

export function computeMatchScorecard(
  matchMeta: MatchMeta,
  currentCycleBalls: BallRecord[]
): MatchScorecard {
  const teamA = matchMeta.team_a;
  const teamB = matchMeta.team_b;

  const innings1 = computeInningsScorecard(currentCycleBalls, 1, teamA, teamB);
  const innings2 = computeInningsScorecard(currentCycleBalls, 2, teamB, teamA);

  const isSecondInnings = matchMeta.current_innings === 2;
  const current = isSecondInnings ? innings2 : innings1;
  const target = isSecondInnings ? innings1.runs + 1 : null;

  let requiredRunRate: number | null = null;
  if (isSecondInnings && target !== null) {
    const runsRemaining = Math.max(0, target - innings2.runs);
    const totalBalls = matchMeta.max_overs * 6;
    const ballsRemaining = Math.max(0, totalBalls - innings2.legalBalls);
    requiredRunRate = runsRemaining === 0 ? 0 : calculateRunRate(runsRemaining, ballsRemaining);
  }

  return {
    matchId: matchMeta.id,
    cycleId: matchMeta.cycle_id,
    maxOvers: matchMeta.max_overs,
    currentInnings: matchMeta.current_innings,
    currentOver: matchMeta.current_over,
    lastSeq: matchMeta.last_seq,
    battingTeam: matchMeta.batting_team,
    bowlingTeam: matchMeta.bowling_team,
    target,
    requiredRunRate,
    current,
    innings1,
    innings2,
  };
}
