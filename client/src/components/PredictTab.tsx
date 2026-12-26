import { useState } from 'react';
import { Award, CheckCircle2, Lock, Target } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  AuthUser,
  FormattedBall,
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
} from '../types';

interface PredictTabProps {
  matchId: string;
  user: AuthUser | null;
  scorecard: MatchScorecard | null;
  balls: FormattedBall[];
  myPredictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  onRequireAuth: () => void;
  onPredicted: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; sub: string }> = [
  { value: '0-5', label: '0–5 Runs', sub: 'Tight over' },
  { value: '6-10', label: '6–10 Runs', sub: 'Balanced' },
  { value: '11+', label: '11+ Runs', sub: 'Big over' },
];

export function PredictTab({
  matchId,
  user,
  scorecard,
  balls,
  myPredictions,
  leaderboard,
  onRequireAuth,
  onPredicted,
}: PredictTabProps) {
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Pick next open predictable over
  let openTarget: { innings: 1 | 2; over: number } | null = null;
  if (scorecard) {
    const { currentInnings, currentOver, maxOvers, cycleId } = scorecard;
    const currentOverStarted = balls.some(
      (b) => b.cycleId === cycleId && b.innings === currentInnings && b.over === currentOver
    );
    if (!currentOverStarted && currentOver <= maxOvers) {
      openTarget = { innings: currentInnings, over: currentOver };
    } else if (currentOver + 1 <= maxOvers) {
      openTarget = { innings: currentInnings, over: currentOver + 1 };
    } else if (currentInnings === 1) {
      openTarget = { innings: 2, over: 1 };
    }
  }

  const activeCycleId = scorecard?.cycleId ?? null;
  const existingForOpen =
    openTarget && activeCycleId !== null
      ? myPredictions.find(
          (p) =>
            p.cycleId === activeCycleId &&
            p.innings === openTarget.innings &&
            p.over === openTarget.over
        )
      : undefined;

  const handlePick = async (bucket: PredictionBucket) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!openTarget) return;

    setSubmitting(bucket);
    setFeedback(null);
    try {
      await api.submitPrediction(matchId, openTarget.innings, openTarget.over, bucket);
      setFeedback({
        kind: 'ok',
        text: `Locked "${bucket}" for Innings ${openTarget.innings}, Over ${openTarget.over}!`,
      });
      onPredicted();
    } catch (err) {
      if (err instanceof ApiError) {
        setFeedback({ kind: 'err', text: err.message });
      } else {
        setFeedback({ kind: 'err', text: 'Failed to submit prediction.' });
      }
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Prediction Card */}
      <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <Target className="h-4 w-4" />
            Predict the Next Over
          </div>
          <span className="text-[11px] text-slate-400">
            Exact: +10 · Adjacent: +3 · Far: 0
          </span>
        </div>

        {!openTarget ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            <Lock className="h-4 w-4 shrink-0" />
            All overs in the current match are locked. Next cycle opens automatically!
          </div>
        ) : (
          <div className="mt-3">
            <div className="mb-2.5 flex items-center justify-between text-sm">
              <span className="font-bold text-white">
                Innings {openTarget.innings} · Over {openTarget.over}
              </span>
              {existingForOpen ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Picked {existingForOpen.bucket}
                </span>
              ) : (
                <span className="text-xs text-slate-400">Open until ball 1</span>
              )}
            </div>

            {existingForOpen ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-100">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-bold text-emerald-200">
                    Locked in: {existingForOpen.bucket} runs for Innings {openTarget.innings} · Over{' '}
                    {openTarget.over}
                  </div>
                  <div className="mt-0.5 text-emerald-300/80">
                    {existingForOpen.pointsAwarded === null
                      ? 'Scoring when over completes'
                      : `Scored +${existingForOpen.pointsAwarded} pts`}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {BUCKETS.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    disabled={submitting !== null}
                    onClick={() => void handlePick(b.value)}
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-700/80 bg-slate-950/70 px-2 py-3 text-center text-slate-100 transition hover:border-emerald-500/60 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="text-sm font-extrabold tabular-nums">{b.label}</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">{b.sub}</span>
                  </button>
                ))}
              </div>
            )}

            {!user && (
              <p className="mt-2.5 text-center text-xs text-slate-400">
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="font-semibold text-emerald-400 underline underline-offset-2 hover:text-emerald-300"
                >
                  Sign in
                </button>{' '}
                to submit predictions and climb the leaderboard.
              </p>
            )}

            {feedback && (
              <div
                className={`mt-2.5 rounded-lg border px-3 py-2 text-xs ${
                  feedback.kind === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        )}

        {/* My Current-Cycle Picks */}
        {myPredictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800/80 pt-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Your Picks (Current Match)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {myPredictions.map((p) => {
                const badgeCls =
                  p.pointsAwarded === null
                    ? 'border-slate-700 bg-slate-800/80 text-slate-300'
                    : p.pointsAwarded === 10
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                      : p.pointsAwarded === 3
                        ? 'border-amber-500/50 bg-amber-500/20 text-amber-300'
                        : 'border-rose-500/40 bg-rose-500/15 text-rose-300';
                return (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums ${badgeCls}`}
                  >
                    <span>
                      I{p.innings}·O{p.over}: {p.bucket}
                    </span>
                    <span className="opacity-85">
                      {p.pointsAwarded === null ? 'Pending' : `+${p.pointsAwarded}`}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Live Leaderboard */}
      <div className="overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/50">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            <Award className="h-4 w-4 text-amber-400" />
            Live Leaderboard
          </div>
          <span className="text-[11px] text-slate-500">Updates each over</span>
        </div>

        <table className="w-full text-left text-xs tabular-nums">
          <thead className="border-b border-slate-800/80 bg-slate-950/50 text-[11px] uppercase text-slate-400">
            <tr>
              <th className="px-4 py-2">#</th>
              <th className="px-2 py-2">Fan</th>
              <th className="px-2 py-2 text-right">Exact</th>
              <th className="px-4 py-2 text-right">Pts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {leaderboard.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                  No scored predictions yet. Be the first!
                </td>
              </tr>
            ) : (
              leaderboard.map((entry) => {
                const isMe = user?.id === entry.userId;
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? 'bg-emerald-500/10' : 'hover:bg-slate-900/70'}
                  >
                    <td className="px-4 py-2.5 font-bold text-slate-400">{entry.rank}</td>
                    <td className="px-2 py-2.5 font-semibold text-slate-100">
                      {entry.name} {isMe && <span className="text-[10px] text-emerald-400">(you)</span>}
                    </td>
                    <td className="px-2 py-2.5 text-right text-slate-300">{entry.exactHits}</td>
                    <td className="px-4 py-2.5 text-right font-extrabold text-amber-300">
                      {entry.points}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
