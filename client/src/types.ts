export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
export type PredictionBucket = '0-5' | '6-10' | '11+';
export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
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

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  maxOvers: number;
  status: 'live' | 'completed';
  cycleId: number;
  battingTeam: string;
  bowlingTeam: string;
  scorecard: {
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    currentInnings: 1 | 2;
    currentOver: number;
    lastSeq: number;
  };
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycleId: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  pointsAwarded: number | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  totalPredictions: number;
  exactHits: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummary {
  id?: string;
  matchId: string;
  cycleId: number;
  innings: 1 | 2;
  summaryText: string;
  highlights: string[];
  createdAt?: string;
}

export type WsEvent =
  | (FormattedBall & { type: 'ball'; scorecard?: MatchScorecard })
  | { type: 'sync'; matchId: string; lastSeq: number; scorecard: MatchScorecard }
  | { type: 'commentary'; matchId: string; seq: number; commentary: string }
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | { type: 'chat'; matchId: string; message: ChatMessage }
  | { type: 'chat_cleared'; matchId: string }
  | {
      type: 'innings_summary';
      matchId: string;
      cycleId: number;
      innings: 1 | 2;
      summaryText: string;
      highlights: string[];
    };
