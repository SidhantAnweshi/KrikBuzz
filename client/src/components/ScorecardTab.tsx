import { useState } from 'react';
import type { MatchScorecard } from '../types';

interface ScorecardTabProps {
  scorecard: MatchScorecard | null;
}

export function ScorecardTab({ scorecard }: ScorecardTabProps) {
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(1);

  if (!scorecard) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-sm text-slate-400">
        Scorecard will appear once match data loads.
      </div>
    );
  }

  const inn = selectedInnings === 1 ? scorecard.innings1 : scorecard.innings2;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
        {([1, 2] as const).map((num) => {
          const data = num === 1 ? scorecard.innings1 : scorecard.innings2;
          const active = selectedInnings === num;
          return (
            <button
              key={num}
              type="button"
              onClick={() => setSelectedInnings(num)}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition tabular-nums ${
                active
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              {data.battingTeam} · {data.runs}/{data.wickets} ({data.overs})
            </button>
          );
        })}
      </div>

      {/* Batting Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/50">
        <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
          Batting — {inn.battingTeam}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-800/80 bg-slate-950/50 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2">Batter</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">B</th>
                <th className="px-2 py-2 text-right">4s</th>
                <th className="px-2 py-2 text-right">6s</th>
                <th className="px-3 py-2 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {inn.batters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No batting entries yet.
                  </td>
                </tr>
              ) : (
                inn.batters.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-900/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-100">{b.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {b.isOut ? b.dismissal : 'not out'}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-white">{b.runs}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300">{b.ballsFaced}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300">{b.sixes}</td>
                    <td className="px-3 py-2.5 text-right text-slate-400">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/40 px-4 py-2 text-xs text-slate-400 tabular-nums">
          <span>
            Extras: <strong className="text-slate-200">{inn.extras.total}</strong> (w{' '}
            {inn.extras.wides}, nb {inn.extras.noballs}, b {inn.extras.byes}, lb{' '}
            {inn.extras.legbyes})
          </span>
          <span>
            Total: <strong className="text-white">{inn.runs}/{inn.wickets}</strong> ({inn.overs} ov,
            RR {inn.runRate.toFixed(2)})
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/50">
        <div className="border-b border-slate-800 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
          Bowling — {inn.bowlingTeam}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="border-b border-slate-800/80 bg-slate-950/50 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2">Bowler</th>
                <th className="px-2 py-2 text-right">O</th>
                <th className="px-2 py-2 text-right">R</th>
                <th className="px-2 py-2 text-right">W</th>
                <th className="px-3 py-2 text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {inn.bowlers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No bowling entries yet.
                  </td>
                </tr>
              ) : (
                inn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-slate-900/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-100">{bw.name}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300">{bw.overs}</td>
                    <td className="px-2 py-2.5 text-right text-slate-300">{bw.runsConceded}</td>
                    <td className="px-2 py-2.5 text-right font-bold text-emerald-400">
                      {bw.wickets}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-400">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
