import { WifiOff } from 'lucide-react';
import type { FormattedBall, MatchScorecard } from '../types';

interface ScoreboardHeaderProps {
  scorecard: MatchScorecard | null;
  balls: FormattedBall[];
  lastSeq: number;
  isOnline: boolean;
  savedAt: string | null;
}

function ballPillLabel(ball: FormattedBall): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return 'Wd';
  if (ball.extraType === 'noball') return ball.runsBatsman > 0 ? `${ball.runsBatsman}Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.runsExtras}B`;
  if (ball.extraType === 'legbye') return `${ball.runsExtras}Lb`;
  return String(ball.runsBatsman);
}

export function ballPillClass(ball: FormattedBall): string {
  if (ball.isWicket) return 'bg-rose-500/20 text-rose-300 border-rose-500/50';
  if (ball.runsBatsman === 6) return 'bg-amber-500/20 text-amber-300 border-amber-500/50';
  if (ball.runsBatsman === 4) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  }
  if (ball.totalRuns === 0) return 'bg-slate-800/80 text-slate-400 border-slate-700/70';
  return 'bg-slate-800 text-slate-100 border-slate-600/80';
}

export function ScoreboardHeader({
  scorecard,
  balls,
  lastSeq,
  isOnline,
  savedAt,
}: ScoreboardHeaderProps) {
  const current = scorecard?.current;
  const lastBall = balls[0];

  const thisOverBalls = lastBall
    ? balls
        .filter((b) => b.cycleId === lastBall.cycleId && b.innings === lastBall.innings && b.over === lastBall.over)
        .sort((a, b) => a.seq - b.seq)
    : [];

  const strikerStats = lastBall
    ? current?.batters.find((b) => b.name === lastBall.batsman)
    : undefined;
  const nonStrikerStats = lastBall
    ? current?.batters.find((b) => b.name === lastBall.nonStriker)
    : undefined;
  const bowlerStats = lastBall
    ? current?.bowlers.find((bw) => bw.name === lastBall.bowler)
    : undefined;

  const ballsRemaining =
    scorecard && scorecard.currentInnings === 2
      ? Math.max(0, scorecard.maxOvers * 6 - (current?.legalBalls ?? 0))
      : 0;
  const runsNeeded =
    scorecard && scorecard.target !== null && current
      ? Math.max(0, scorecard.target - current.runs)
      : 0;

  return (
    <section className="border-b border-slate-800 bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950">
      {!isOnline && (
        <div className="border-b border-rose-500/30 bg-rose-500/15 px-3 py-1.5 text-center text-xs font-medium text-rose-200">
          <WifiOff className="mr-1.5 inline h-3.5 w-3.5" />
          Offline Mode — Showing last synced scorecard (Seq #{lastSeq}
          {savedAt ? ` · ${new Date(savedAt).toLocaleTimeString()}` : ''})
        </div>
      )}

      <div className="mx-auto max-w-7xl px-3 py-4 sm:px-5">
        {!scorecard || !current ? (
          <div className="flex h-24 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/60 text-sm text-slate-400">
            Waiting for live match feed...
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {/* Primary Score Row */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <span className="text-emerald-400">{scorecard.battingTeam}</span>
                  <span>vs</span>
                  <span>{scorecard.bowlingTeam}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    INN {scorecard.currentInnings}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-2.5 tabular-nums">
                  <span className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                    {current.runs}/{current.wickets}
                  </span>
                  <span className="text-lg font-medium text-slate-400">
                    ({current.overs} / {scorecard.maxOvers} ov)
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                  <span className="text-slate-400">CRR </span>
                  <span className="font-bold text-white">{current.runRate.toFixed(2)}</span>
                </div>
                {scorecard.target !== null && (
                  <>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                      <span className="text-slate-400">Target </span>
                      <span className="font-bold text-amber-300">{scorecard.target}</span>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-1.5">
                      <span className="text-slate-400">RRR </span>
                      <span className="font-bold text-emerald-300">
                        {(scorecard.requiredRunRate ?? 0).toFixed(2)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {scorecard.currentInnings === 2 && scorecard.target !== null && (
              <p className="text-xs font-semibold text-emerald-300 tabular-nums">
                {runsNeeded === 0
                  ? `${scorecard.battingTeam} chased down the target!`
                  : `${scorecard.battingTeam} need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} off ${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'}`}
              </p>
            )}

            {/* Active Crease + Bowler + This Over */}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Batting
                </div>
                {strikerStats ? (
                  <div className="flex items-center justify-between gap-2 text-slate-100 tabular-nums">
                    <span className="truncate font-semibold">{strikerStats.name}*</span>
                    <span>
                      <strong className="text-white">{strikerStats.runs}</strong>
                      <span className="text-slate-400"> ({strikerStats.ballsFaced})</span>
                    </span>
                  </div>
                ) : (
                  <div className="text-slate-500">—</div>
                )}
                {nonStrikerStats && (
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-slate-300 tabular-nums">
                    <span className="truncate">{nonStrikerStats.name}</span>
                    <span>
                      <span className="font-medium">{nonStrikerStats.runs}</span>
                      <span className="text-slate-500"> ({nonStrikerStats.ballsFaced})</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Bowling
                </div>
                {bowlerStats ? (
                  <div className="flex items-center justify-between gap-2 tabular-nums">
                    <span className="truncate font-semibold text-slate-100">{bowlerStats.name}</span>
                    <span className="text-slate-300">
                      <strong className="text-white">
                        {bowlerStats.wickets}-{bowlerStats.runsConceded}
                      </strong>{' '}
                      <span className="text-slate-400">({bowlerStats.overs})</span>
                    </span>
                  </div>
                ) : (
                  <div className="text-slate-500">—</div>
                )}
                {bowlerStats && (
                  <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                    Economy: {bowlerStats.economy.toFixed(2)}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs sm:col-span-2 lg:col-span-1">
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>This Over {lastBall ? `(Over ${lastBall.over})` : ''}</span>
                  {thisOverBalls.length > 0 && (
                    <span className="text-slate-400 tabular-nums">
                      {thisOverBalls.reduce((s, b) => s + b.totalRuns, 0)} runs
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {thisOverBalls.length === 0 ? (
                    <span className="text-slate-500">Waiting for delivery...</span>
                  ) : (
                    thisOverBalls.map((b) => (
                      <span
                        key={b.seq}
                        className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full border px-1.5 text-[11px] font-bold tabular-nums ${ballPillClass(b)}`}
                      >
                        {ballPillLabel(b)}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
