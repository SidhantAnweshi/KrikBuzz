import type {
  AuthUser,
  ChatMessage,
  FormattedBall,
  InningsSummary,
  LeaderboardEntry,
  MatchScorecard,
  MatchSummary,
  PredictionBucket,
  PredictionRecord,
} from '../types';

export const TOKEN_KEY = 'krikbuzz_token';
export const USER_KEY = 'krikbuzz_user';

export interface ApiErrorPayload {
  status: number;
  error: string;
  reason?: string;
  retryAfter?: number;
}

export class ApiError extends Error {
  status: number;
  reason?: string;
  retryAfter?: number;

  constructor(payload: ApiErrorPayload) {
    super(payload.error);
    this.name = 'ApiError';
    this.status = payload.status;
    this.reason = payload.reason;
    this.retryAfter = payload.retryAfter;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function saveAuth(token: string, user: AuthUser): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response fallback
  }

  if (!res.ok) {
    const retryAfterHeader = res.headers.get('Retry-After');
    const retryAfter = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;
    throw new ApiError({
      status: res.status,
      error: typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      reason: typeof data.reason === 'string' ? data.reason : undefined,
      retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
    });
  }

  return data as T;
}

export const api = {
  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  getMatches: () => request<{ matches: MatchSummary[] }>('/api/matches'),

  getBalls: (matchId: string, since = 0) =>
    request<{ balls: FormattedBall[] }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`),

  simulateBall: (matchId: string) =>
    request<{ ball: FormattedBall; scorecard: MatchScorecard }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST' }
    ),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`),

  postChat: (matchId: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  clearMatchChat: (matchId: string) =>
    request<{ cleared: boolean; deletedCount: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: 'DELETE' }
    ),

  getLeaderboard: (matchId: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getMyPredictions: (matchId: string) =>
    request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`
    ),

  submitPrediction: (matchId: string, innings: number, over: number, bucket: PredictionBucket) =>
    request<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify({ innings, over, bucket }),
      }
    ),

  getSummaries: (matchId: string) =>
    request<{ summaries: InningsSummary[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`
    ),

  askMatch: (matchId: string, question: string) =>
    request<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
};
