import { useState } from 'react';
import { FastForward, ShieldCheck, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';

interface AdminBarProps {
  matchId: string;
}

export function AdminBar({ matchId }: AdminBarProps) {
  const [simBusy, setSimBusy] = useState(false);
  const [clearBusy, setClearBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSimulate = async () => {
    setSimBusy(true);
    setFeedback(null);
    try {
      const res = await api.simulateBall(matchId);
      setFeedback(`Ball #${res.ball.seq} bowled`);
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Failed to simulate ball');
    } finally {
      setSimBusy(false);
    }
  };

  const handleClearChat = async () => {
    setClearBusy(true);
    setFeedback(null);
    try {
      const res = await api.clearMatchChat(matchId);
      setFeedback(`Chat cleared (${res.deletedCount} removed)`);
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Failed to clear chat');
    } finally {
      setClearBusy(false);
    }
  };

  return (
    <div className="border-b border-amber-500/25 bg-amber-500/10">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs sm:px-5">
        <div className="flex items-center gap-1.5 font-semibold text-amber-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Admin Controls
          {feedback && <span className="ml-2 font-normal text-amber-100/80">{feedback}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleClearChat}
            disabled={clearBusy}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearBusy ? 'Clearing...' : 'Clear Chat'}
          </button>
          <button
            type="button"
            onClick={handleSimulate}
            disabled={simBusy}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-2.5 py-1 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-60"
          >
            <FastForward className="h-3.5 w-3.5" />
            {simBusy ? 'Bowling...' : 'Simulate Next Ball'}
          </button>
        </div>
      </div>
    </div>
  );
}
