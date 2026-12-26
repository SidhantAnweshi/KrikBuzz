import { config } from '../config.js';
import { pool } from '../db/index.js';
import {
  computeMatchScorecard,
  type BallRow,
  type InningsScorecard,
  type MatchMeta,
} from '../engine/cricket.js';
import { generateText } from './llm.js';

export interface TopScorerEntry {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  innings: 1 | 2;
  team: string;
}

export interface TopWicketTakerEntry {
  name: string;
  wickets: number;
  runsConceded: number;
  overs: string;
  economy: number;
  innings: 1 | 2;
  team: string;
}

export interface InningsSummaryRecord {
  innings: 1 | 2;
  summaryText: string;
  highlights: string[];
}

export interface MatchAskSnapshot {
  matchId: string;
  title: string;
  cycleId: number;
  currentInnings: 1 | 2;
  currentOver: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
  requiredRunRate: number | null;
  topScorers: TopScorerEntry[];
  topWicketTakers: TopWicketTakerEntry[];
  highestScoringOver: { innings: 1 | 2; over: number; runs: number } | null;
  totalFours: number;
  totalSixes: number;
  totalExtras: number;
  totalBallsBowled: number;
  innings1: InningsScorecard;
  innings2: InningsScorecard;
  last6Balls: Array<{
    seq: number;
    innings: 1 | 2;
    over: number;
    ballInOver: number;
    batsman: string;
    bowler: string;
    runsBatsman: number;
    runsExtras: number;
    extraType: string;
    isWicket: boolean;
    wicketType: string | null;
  }>;
  inningsSummaries: InningsSummaryRecord[];
}

export function buildMatchAskSnapshot(
  matchMeta: MatchMeta,
  currentCycleBalls: BallRow[],
  summaries: InningsSummaryRecord[]
): MatchAskSnapshot {
  const scorecard = computeMatchScorecard(matchMeta, currentCycleBalls);

  const allBatters: TopScorerEntry[] = [
    ...scorecard.innings1.batters.map((b) => ({
      name: b.name,
      runs: b.runs,
      ballsFaced: b.ballsFaced,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      innings: 1 as const,
      team: scorecard.innings1.battingTeam,
    })),
    ...scorecard.innings2.batters.map((b) => ({
      name: b.name,
      runs: b.runs,
      ballsFaced: b.ballsFaced,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.strikeRate,
      innings: 2 as const,
      team: scorecard.innings2.battingTeam,
    })),
  ];

  const maxRuns = allBatters.reduce((m, b) => Math.max(m, b.runs), -1);
  const topScorers = maxRuns >= 0 ? allBatters.filter((b) => b.runs === maxRuns) : [];

  const allBowlers: TopWicketTakerEntry[] = [
    ...scorecard.innings1.bowlers.map((bw) => ({
      name: bw.name,
      wickets: bw.wickets,
      runsConceded: bw.runsConceded,
      overs: bw.overs,
      economy: bw.economy,
      innings: 1 as const,
      team: scorecard.innings1.bowlingTeam,
    })),
    ...scorecard.innings2.bowlers.map((bw) => ({
      name: bw.name,
      wickets: bw.wickets,
      runsConceded: bw.runsConceded,
      overs: bw.overs,
      economy: bw.economy,
      innings: 2 as const,
      team: scorecard.innings2.bowlingTeam,
    })),
  ];

  const maxWickets = allBowlers.reduce((m, bw) => Math.max(m, bw.wickets), -1);
  const topWicketTakers =
    maxWickets > 0 ? allBowlers.filter((bw) => bw.wickets === maxWickets) : [];

  let highestScoringOver: MatchAskSnapshot['highestScoringOver'] = null;
  for (const [innNum, sc] of [
    [1, scorecard.innings1],
    [2, scorecard.innings2],
  ] as const) {
    for (const [overStr, runs] of Object.entries(sc.overRuns)) {
      const over = Number(overStr);
      if (!highestScoringOver || runs > highestScoringOver.runs) {
        highestScoringOver = { innings: innNum, over, runs };
      }
    }
  }

  const totalFours = currentCycleBalls.filter((b) => Number(b.runs_batsman) === 4).length;
  const totalSixes = currentCycleBalls.filter((b) => Number(b.runs_batsman) === 6).length;
  const totalExtras = scorecard.innings1.extras.total + scorecard.innings2.extras.total;

  const last6Balls = currentCycleBalls.slice(-6).map((b) => ({
    seq: Number(b.seq),
    innings: Number(b.innings) as 1 | 2,
    over: Number(b.over_num),
    ballInOver: Number(b.ball_in_over),
    batsman: b.batsman,
    bowler: b.bowler,
    runsBatsman: Number(b.runs_batsman),
    runsExtras: Number(b.runs_extras),
    extraType: b.extra_type,
    isWicket: Boolean(b.is_wicket),
    wicketType: b.wicket_type,
  }));

  return {
    matchId: matchMeta.id,
    title: matchMeta.title,
    cycleId: Number(matchMeta.cycle_id),
    currentInnings: scorecard.currentInnings,
    currentOver: scorecard.currentOver,
    battingTeam: scorecard.battingTeam,
    bowlingTeam: scorecard.bowlingTeam,
    target: scorecard.target,
    requiredRunRate: scorecard.requiredRunRate,
    topScorers,
    topWicketTakers,
    highestScoringOver,
    totalFours,
    totalSixes,
    totalExtras,
    totalBallsBowled: currentCycleBalls.length,
    innings1: scorecard.innings1,
    innings2: scorecard.innings2,
    last6Balls,
    inningsSummaries: summaries,
  };
}

export const REFUSAL_MESSAGE = 'I cannot answer that from the current match data.';

export function buildDeterministicFallbackAnswer(
  question: string,
  snapshot: MatchAskSnapshot
): string {
  const q = question.toLowerCase();

  if (/\b(career|odi|test|age|born|weather|stadium|pitch|toss|umpire|future|predict|winner tomorrow)\b/.test(q)) {
    return REFUSAL_MESSAGE;
  }

  if (/(top scorer|most runs|highest scorer|leading scorer|who scored the most)/.test(q)) {
    if (snapshot.topScorers.length === 0) return REFUSAL_MESSAGE;
    const list = snapshot.topScorers
      .map((s) => `${s.name} (${s.team}) with ${s.runs} runs off ${s.ballsFaced} balls`)
      .join(' and ');
    return `Top scorer${snapshot.topScorers.length > 1 ? 's' : ''}: ${list}.`;
  }

  if (/(wicket taker|most wickets|best bowler|leading bowler|who took the most)/.test(q)) {
    if (snapshot.topWicketTakers.length === 0) {
      return 'No wickets have fallen yet in the current match.';
    }
    const list = snapshot.topWicketTakers
      .map((bw) => `${bw.name} (${bw.team}) with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runsConceded} runs`)
      .join(' and ');
    return `Top wicket-taker${snapshot.topWicketTakers.length > 1 ? 's' : ''}: ${list}.`;
  }

  if (/\btarget\b/.test(q)) {
    if (snapshot.target === null) {
      return 'No target has been set yet because the first innings is still in progress.';
    }
    return `The target is ${snapshot.target} runs (required run rate: ${snapshot.requiredRunRate ?? 0}).`;
  }

  if (/\b(six|sixes|6s)\b/.test(q)) {
    return `There have been ${snapshot.totalSixes} sixes in this match so far.`;
  }

  if (/\b(four|fours|4s)\b/.test(q)) {
    return `There have been ${snapshot.totalFours} fours in this match so far.`;
  }

  if (/\b(current score|score|run rate|overs|wickets)\b/.test(q)) {
    const cur = snapshot.currentInnings === 2 ? snapshot.innings2 : snapshot.innings1;
    return `${cur.battingTeam} are ${cur.runs}/${cur.wickets} in ${cur.overs} overs (run rate ${cur.runRate}).`;
  }

  return REFUSAL_MESSAGE;
}

const ASK_SYSTEM_INSTRUCTION = `You are Krikbuzz Live Match Analyst. Answer the user's question strictly and ONLY using the exact JSON Match Snapshot provided below. Every number and name you mention MUST appear verbatim in the JSON. NEVER invent stats, estimate numbers, or use external cricket knowledge (such as career records, player ages, weather, stadium details, toss winners, or future match predictions). If the answer is not directly supported by the JSON snapshot, reply ONLY with: 'I cannot answer that from the current match data.' Keep answers concise (1-3 sentences).`;

export async function answerMatchQuestion(
  matchId: string,
  question: string
): Promise<{ answer: string; source: 'llm' | 'fallback' | 'empty' } | null> {
  const matchRes = await pool.query<MatchMeta>(
    `SELECT id, title, team_a, team_b, max_overs, status, cycle_id,
            current_innings, current_over, last_seq, batting_team, bowling_team
     FROM matches
     WHERE id = $1`,
    [matchId]
  );

  const match = matchRes.rows[0];
  if (!match) {
    return null;
  }

  const cycleId = Number(match.cycle_id);
  const [ballsRes, summariesRes] = await Promise.all([
    pool.query<BallRow>(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND cycle_id = $2
       ORDER BY seq ASC`,
      [matchId, cycleId]
    ),
    pool.query<{
      innings: number;
      summary_text: string;
      highlights: string[];
    }>(
      `SELECT innings, summary_text, highlights
       FROM innings_summaries
       WHERE match_id = $1 AND cycle_id = $2
       ORDER BY innings ASC`,
      [matchId, cycleId]
    ),
  ]);

  if (ballsRes.rows.length === 0) {
    return {
      answer: 'No balls have been bowled yet in the current match, so there are no match stats available yet.',
      source: 'empty',
    };
  }

  const summaries: InningsSummaryRecord[] = summariesRes.rows.map((r) => ({
    innings: Number(r.innings) as 1 | 2,
    summaryText: r.summary_text,
    highlights: Array.isArray(r.highlights) ? r.highlights : [],
  }));

  const snapshot = buildMatchAskSnapshot(
    {
      ...match,
      cycle_id: cycleId,
      max_overs: Number(match.max_overs),
      current_innings: Number(match.current_innings) as 1 | 2,
      current_over: Number(match.current_over),
      last_seq: Number(match.last_seq),
    },
    ballsRes.rows,
    summaries
  );

  const res = await generateText({
    model: config.geminiModel,
    systemInstruction: ASK_SYSTEM_INSTRUCTION,
    prompt: `Match Snapshot JSON:\n${JSON.stringify(snapshot)}\n\nQuestion: ${question}`,
    timeoutMs: 8000,
  });

  if (!res.ok) {
    console.warn(`[ask] LLM fallback (${res.error})`);
    return {
      answer: buildDeterministicFallbackAnswer(question, snapshot),
      source: 'fallback',
    };
  }

  return { answer: res.text, source: 'llm' };
}
