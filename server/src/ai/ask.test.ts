import { describe, expect, it } from 'vitest';
import type { BallRow, MatchMeta } from '../engine/cricket.js';
import {
  buildDeterministicFallbackAnswer,
  buildMatchAskSnapshot,
  REFUSAL_MESSAGE,
} from './ask.js';

const matchMeta: MatchMeta = {
  id: 'demo',
  title: 'IND vs AUS · T5 Live',
  team_a: 'India',
  team_b: 'Australia',
  max_overs: 5,
  status: 'live',
  cycle_id: 1,
  current_innings: 2,
  current_over: 1,
  last_seq: 4,
  batting_team: 'Australia',
  bowling_team: 'India',
};

const sampleBalls: BallRow[] = [
  {
    id: 'b1',
    match_id: 'demo',
    cycle_id: 1,
    seq: 1,
    innings: 1,
    over_num: 1,
    ball_in_over: 1,
    batsman: 'Rohit Sharma',
    non_striker: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    runs_batsman: 6,
    runs_extras: 0,
    extra_type: 'none',
    is_legal: true,
    is_wicket: false,
    wicket_type: null,
    dismissed_player: null,
    commentary: null,
    created_at: new Date(),
  },
  {
    id: 'b2',
    match_id: 'demo',
    cycle_id: 1,
    seq: 2,
    innings: 1,
    over_num: 1,
    ball_in_over: 2,
    batsman: 'Virat Kohli',
    non_striker: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs_batsman: 4,
    runs_extras: 0,
    extra_type: 'none',
    is_legal: true,
    is_wicket: false,
    wicket_type: null,
    dismissed_player: null,
    commentary: null,
    created_at: new Date(),
  },
  {
    id: 'b3',
    match_id: 'demo',
    cycle_id: 1,
    seq: 3,
    innings: 1,
    over_num: 1,
    ball_in_over: 3,
    batsman: 'Virat Kohli',
    non_striker: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs_batsman: 2,
    runs_extras: 0,
    extra_type: 'none',
    is_legal: true,
    is_wicket: true,
    wicket_type: 'caught',
    dismissed_player: 'Virat Kohli',
    commentary: null,
    created_at: new Date(),
  },
  {
    id: 'b4',
    match_id: 'demo',
    cycle_id: 1,
    seq: 4,
    innings: 2,
    over_num: 1,
    ball_in_over: 1,
    batsman: 'Travis Head',
    non_striker: 'Mitchell Marsh',
    bowler: 'Jasprit Bumrah',
    runs_batsman: 4,
    runs_extras: 0,
    extra_type: 'none',
    is_legal: true,
    is_wicket: false,
    wicket_type: null,
    dismissed_player: null,
    commentary: null,
    created_at: new Date(),
  },
];

describe('buildMatchAskSnapshot & buildDeterministicFallbackAnswer', () => {
  it('computes tied topScorers, topWicketTakers, highestScoringOver, and totals deterministically', () => {
    const snap = buildMatchAskSnapshot(matchMeta, sampleBalls, []);

    expect(snap.topScorers.map((s) => s.name)).toEqual(['Rohit Sharma', 'Virat Kohli']);
    expect(snap.topScorers[0].runs).toBe(6);
    expect(snap.topWicketTakers.map((w) => w.name)).toEqual(['Mitchell Starc']);
    expect(snap.topWicketTakers[0].wickets).toBe(1);
    expect(snap.highestScoringOver).toEqual({ innings: 1, over: 1, runs: 12 });
    expect(snap.totalFours).toBe(2);
    expect(snap.totalSixes).toBe(1);
    expect(snap.innings1.runs).toBe(12);
    expect(snap.innings2.runs).toBe(4);
  });

  it('answers grounded factual questions and refuses out-of-scope questions', () => {
    const snap = buildMatchAskSnapshot(matchMeta, sampleBalls, []);

    const topScorerAns = buildDeterministicFallbackAnswer('Who is the top scorer right now?', snap);
    expect(topScorerAns).toContain('Rohit Sharma');
    expect(topScorerAns).toContain('Virat Kohli');
    expect(topScorerAns).toContain('6 runs');

    const refused = buildDeterministicFallbackAnswer(
      "What is Virat Kohli's career ODI average?",
      snap
    );
    expect(refused).toBe(REFUSAL_MESSAGE);
  });
});
