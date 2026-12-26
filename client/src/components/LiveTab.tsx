import { Sparkles, Trophy } from 'lucide-react';
import type { FormattedBall, InningsSummary } from '../types';
import { ballPillClass } from './ScoreboardHeader';

interface LiveTabProps {
  balls: FormattedBall[];
  summaries: InningsSummary[];
}

function ballShortLabel(ball: FormattedBall): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return 'Wd';
  if (ball.extraType === 'noball') return ball.runsBatsman > 0 ? `${ball.runsBatsman}+Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.runsExtras}B`;
  if (ball.extraType === 'legbye') return `${ball.runsExtras}Lb`;
  return String(ball.runsBatsman);
}

export function LiveTab({ balls, summaries }: LiveTabProps) {
  return (
    <div className="flex flex-col gap-3">
      {/* G2 Innings Summary Cards */}
      {summaries.map((sum) => (
        <div
          key={`${sum.cycleId}-${sum.innings}`}
          className="rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/40 via-slate-900 to-slate-900 p-4"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <Trophy className="h-3.5 w-3.5" />
            Innings {sum.innings} Summary · AI Highlights
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-100">{sum.summaryText}</p>
          <ul className="mt-2.5 space-y-1.5">
            {sum.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-[10px] font-bold text-emerald-300">
                  {i + 1}
                </span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {/* Ball-by-Ball Feed */}
      <div className="rounded-xl border border-slate-800/90 bg-slate-900/50">
        <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Live Ball-by-Ball
          </h2>
          <span className="text-[11px] text-slate-500 tabular-nums">
            Showing {balls.length} latest
          </span>
        </div>

        {balls.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-400">
            Waiting for the next delivery...
          </div>
        ) : (
          <ul className="divide-y divide-slate-800/70">
            {balls.map((ball) => (
              <li key={ball.seq} className="flex gap-3 px-4 py-3 transition hover:bg-slate-900/80">
                <div className="flex shrink-0 flex-col items-center gap-1.5 pt-0.5">
                  <span className="text-xs font-bold text-slate-400 tabular-nums">
                    {ball.over - 1}.{ball.ballInOver}
                  </span>
                  <span
                    className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full border px-1.5 text-[11px] font-extrabold tabular-nums ${ballPillClass(ball)}`}
                  >
                    {ballShortLabel(ball)}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-slate-200">
                      {ball.bowler} <span className="font-normal text-slate-500">to</span>{' '}
                      {ball.batsman}
                    </span>
                    <span className="text-[10px] text-slate-500 tabular-nums">
                      INN {ball.innings} · #{ball.seq}
                    </span>
                  </div>

                  {ball.commentary ? (
                    <p
                      key={ball.commentary}
                      className="animate-commentary mt-1 rounded px-1 -mx-1 text-sm leading-relaxed text-slate-300"
                    >
                      {ball.commentary}
                    </p>
                  ) : (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 rounded bg-slate-800/70 px-2 py-0.5 text-[11px] text-slate-400">
                      <Sparkles className="h-3 w-3 animate-pulse text-emerald-400" />
                      AI writing...
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
