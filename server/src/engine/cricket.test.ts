import { describe, expect, it } from 'vitest';
import {
  calculateRunRate,
  computeInningsScorecard,
  formatBallRow,
  formatOvers,
  getRunsBucket,
  type BallRecord,
} from './cricket.js';

describe('formatOvers', () => {
  it('formats legal balls into cricket over notation', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(13)).toBe('2.1');
  });
});

describe('calculateRunRate', () => {
  it('handles zero balls without dividing by zero', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(5, 0)).toBe(0);
  });

  it('computes accurate run rates rounded to 2 decimals', () => {
    expect(calculateRunRate(18, 12)).toBe(9);
    expect(calculateRunRate(10, 7)).toBe(8.57);
  });
});

describe('getRunsBucket', () => {
  it('maps boundary values to exact buckets', () => {
    expect(getRunsBucket(0)).toBe('0-5');
    expect(getRunsBucket(5)).toBe('0-5');
    expect(getRunsBucket(6)).toBe('6-10');
    expect(getRunsBucket(10)).toBe('6-10');
    expect(getRunsBucket(11)).toBe('11+');
    expect(getRunsBucket(24)).toBe('11+');
  });
});

describe('formatBallRow', () => {
  it('maps DB snake_case row to consistent camelCase JSON shape', () => {
    const createdAt = new Date('2026-12-26T12:00:00.000Z');
    const formatted = formatBallRow({
      id: 'ball-1',
      match_id: 'demo',
      cycle_id: 2,
      seq: 42,
      innings: 1,
      over_num: 3,
      ball_in_over: 4,
      batsman: 'Virat Kohli',
      non_striker: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      runs_batsman: 4,
      runs_extras: 1,
      extra_type: 'noball',
      is_legal: false,
      is_wicket: false,
      wicket_type: null,
      dismissed_player: null,
      commentary: null,
      created_at: createdAt,
    });

    expect(formatted).toEqual({
      id: 'ball-1',
      matchId: 'demo',
      cycleId: 2,
      seq: 42,
      innings: 1,
      over: 3,
      ballInOver: 4,
      batsman: 'Virat Kohli',
      nonStriker: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      runsBatsman: 4,
      runsExtras: 1,
      totalRuns: 5,
      extraType: 'noball',
      isLegal: false,
      isWicket: false,
      wicketType: null,
      dismissedPlayer: null,
      commentary: null,
      createdAt: '2026-12-26T12:00:00.000Z',
    });
  });
});

describe('computeInningsScorecard', () => {
  it('computes exact totals, extras, batter/bowler stats, and over-by-over runs', () => {
    const balls: BallRecord[] = [
      // Over 1
      {
        seq: 1,
        innings: 1,
        over_num: 1,
        ball_in_over: 1,
        batsman: 'Rohit Sharma',
        non_striker: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runs_batsman: 4,
        runs_extras: 0,
        extra_type: 'none',
        is_legal: true,
        is_wicket: false,
        wicket_type: null,
        dismissed_player: null,
      },
      {
        seq: 2,
        innings: 1,
        over_num: 1,
        ball_in_over: 2,
        batsman: 'Rohit Sharma',
        non_striker: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runs_batsman: 0,
        runs_extras: 1,
        extra_type: 'wide',
        is_legal: false,
        is_wicket: false,
        wicket_type: null,
        dismissed_player: null,
      },
      {
        seq: 3,
        innings: 1,
        over_num: 1,
        ball_in_over: 3,
        batsman: 'Rohit Sharma',
        non_striker: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runs_batsman: 6,
        runs_extras: 1,
        extra_type: 'noball',
        is_legal: false,
        is_wicket: false,
        wicket_type: null,
        dismissed_player: null,
      },
      {
        seq: 4,
        innings: 1,
        over_num: 1,
        ball_in_over: 4,
        batsman: 'Rohit Sharma',
        non_striker: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runs_batsman: 0,
        runs_extras: 2,
        extra_type: 'bye',
        is_legal: true,
        is_wicket: false,
        wicket_type: null,
        dismissed_player: null,
      },
      {
        seq: 5,
        innings: 1,
        over_num: 1,
        ball_in_over: 5,
        batsman: 'Rohit Sharma',
        non_striker: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runs_batsman: 0,
        runs_extras: 1,
        extra_type: 'legbye',
        is_legal: true,
        is_wicket: false,
        wicket_type: null,
        dismissed_player: null,
      },
      {
        seq: 6,
        innings: 1,
        over_num: 1,
        ball_in_over: 6,
        batsman: 'Yashasvi Jaiswal',
        non_striker: 'Rohit Sharma',
        bowler: 'Mitchell Starc',
        runs_batsman: 0,
        runs_extras: 0,
        extra_type: 'none',
        is_legal: true,
        is_wicket: true,
        wicket_type: 'bowled',
        dismissed_player: 'Yashasvi Jaiswal',
      },
      // Over 2
      {
        seq: 7,
        innings: 1,
        over_num: 2,
        ball_in_over: 1,
        batsman: 'Virat Kohli',
        non_striker: 'Rohit Sharma',
        bowler: 'Pat Cummins',
        runs_batsman: 2,
        runs_extras: 0,
        extra_type: 'none',
        is_legal: true,
        is_wicket: false,
        wicket_type: null,
        dismissed_player: null,
      },
    ];

    const sc = computeInningsScorecard(balls, 1, 'India', 'Australia');

    // Total runs: 4 + 1(w) + 7(6+nb) + 2(b) + 1(lb) + 0(W) + 2 = 17
    expect(sc.runs).toBe(17);
    expect(sc.wickets).toBe(1);
    expect(sc.legalBalls).toBe(5);
    expect(sc.overs).toBe('0.5');
    expect(sc.extras).toEqual({
      total: 5,
      wides: 1,
      noballs: 1,
      byes: 2,
      legbyes: 1,
    });
    expect(sc.overRuns).toEqual({
      1: 15,
      2: 2,
    });

    const rohit = sc.batters.find((b) => b.name === 'Rohit Sharma');
    expect(rohit).toMatchObject({
      runs: 10,
      ballsFaced: 4, // 4(legal) + noball + bye + legbye; wide excluded
      fours: 1,
      sixes: 1,
      isOut: false,
    });

    const jaiswal = sc.batters.find((b) => b.name === 'Yashasvi Jaiswal');
    expect(jaiswal).toMatchObject({
      runs: 0,
      ballsFaced: 1,
      isOut: true,
      dismissal: 'bowled b Mitchell Starc',
    });

    const starc = sc.bowlers.find((bw) => bw.name === 'Mitchell Starc');
    expect(starc).toMatchObject({
      legalBalls: 4,
      overs: '0.4',
      // Concedes 4 + 1(w) + 6 + 1(nb) = 12 (byes & legbyes excluded)
      runsConceded: 12,
      wickets: 1,
      economy: 18,
    });
  });
});
