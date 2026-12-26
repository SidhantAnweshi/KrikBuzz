import { describe, expect, it } from 'vitest';
import type { FormattedBall, MatchScorecard } from '../engine/cricket.js';
import { buildDeterministicCommentary } from './commentary.js';

const baseScorecard: MatchScorecard = {
  matchId: 'demo',
  cycleId: 1,
  maxOvers: 5,
  currentInnings: 1,
  currentOver: 2,
  lastSeq: 10,
  battingTeam: 'India',
  bowlingTeam: 'Australia',
  target: null,
  requiredRunRate: null,
  current: {
    innings: 1,
    battingTeam: 'India',
    bowlingTeam: 'Australia',
    runs: 24,
    wickets: 2,
    legalBalls: 8,
    overs: '1.2',
    runRate: 18,
    extras: { total: 1, wides: 1, noballs: 0, byes: 0, legbyes: 0 },
    batters: [],
    bowlers: [],
    overRuns: { 1: 14, 2: 10 },
    recentBalls: [],
  },
  innings1: {
    innings: 1,
    battingTeam: 'India',
    bowlingTeam: 'Australia',
    runs: 24,
    wickets: 2,
    legalBalls: 8,
    overs: '1.2',
    runRate: 18,
    extras: { total: 1, wides: 1, noballs: 0, byes: 0, legbyes: 0 },
    batters: [],
    bowlers: [],
    overRuns: { 1: 14, 2: 10 },
    recentBalls: [],
  },
  innings2: {
    innings: 2,
    battingTeam: 'Australia',
    bowlingTeam: 'India',
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 },
    batters: [],
    bowlers: [],
    overRuns: {},
    recentBalls: [],
  },
};

const baseBall: FormattedBall = {
  id: 'b1',
  matchId: 'demo',
  cycleId: 1,
  seq: 10,
  innings: 1,
  over: 2,
  ballInOver: 2,
  batsman: 'Virat Kohli',
  nonStriker: 'Rohit Sharma',
  bowler: 'Pat Cummins',
  runsBatsman: 0,
  runsExtras: 0,
  totalRuns: 0,
  extraType: 'none',
  isLegal: true,
  isWicket: false,
  wicketType: null,
  dismissedPlayer: null,
  commentary: null,
  createdAt: new Date().toISOString(),
};

describe('buildDeterministicCommentary', () => {
  it('formats dot ball with exact players and score', () => {
    const text = buildDeterministicCommentary(baseBall, baseScorecard);
    expect(text).toContain('Dot ball');
    expect(text).toContain('Pat Cummins');
    expect(text).toContain('Virat Kohli');
    expect(text).toContain('India 24/2');
  });

  it('formats boundary 4 and 6', () => {
    const four = buildDeterministicCommentary({ ...baseBall, runsBatsman: 4, totalRuns: 4 }, baseScorecard);
    expect(four).toContain('FOUR!');
    const six = buildDeterministicCommentary({ ...baseBall, runsBatsman: 6, totalRuns: 6 }, baseScorecard);
    expect(six).toContain('SIX!');
  });

  it('formats wide and noball extras accurately', () => {
    const wide = buildDeterministicCommentary(
      { ...baseBall, extraType: 'wide', runsExtras: 1, totalRuns: 1, isLegal: false },
      baseScorecard
    );
    expect(wide).toContain('Wide ball');
    expect(wide).toContain('Pat Cummins');

    const nb = buildDeterministicCommentary(
      { ...baseBall, extraType: 'noball', runsBatsman: 4, runsExtras: 1, totalRuns: 5, isLegal: false },
      baseScorecard
    );
    expect(nb).toContain('No-ball');
    expect(nb).toContain('4 off the bat');
  });

  it('formats wicket with dismissed player and wicket type', () => {
    const wicket = buildDeterministicCommentary(
      { ...baseBall, isWicket: true, wicketType: 'bowled', dismissedPlayer: 'Virat Kohli' },
      baseScorecard
    );
    expect(wicket).toContain('WICKET!');
    expect(wicket).toContain('Virat Kohli');
    expect(wicket).toContain('bowled');
    expect(wicket).toContain('India 24/2');
  });
});
