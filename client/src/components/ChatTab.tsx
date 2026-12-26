import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Clock, MessageSquare, Send } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AuthUser, ChatMessage } from '../types';

interface ChatTabProps {
  matchId: string;
  user: AuthUser | null;
  messages: ChatMessage[];
  onRequireAuth: () => void;
}

export function ChatTab({ matchId, user, messages, onRequireAuth }: ChatTabProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [modError, setModError] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = window.setInterval(() => {
      setCooldownSec((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownSec]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || sending || cooldownSec > 0) return;

    setSending(true);
    setModError(null);
    try {
      await api.postChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setModError(err.reason ? `Blocked by AI moderation: ${err.reason}` : err.message);
        } else if (err.status === 429) {
          setCooldownSec(err.retryAfter ?? 10);
        } else {
          setModError(err.message);
        }
      } else {
        setModError('Failed to send message.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-[520px] flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/50">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          Live Fan Chat
        </div>
        <span className="text-[11px] text-slate-500">AI Moderated · 5 msgs / 10s</span>
      </div>

      <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            No messages yet. Kick off the banter!
          </div>
        ) : (
          messages.map((m) => {
            const isMe = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isMe
                    ? 'ml-6 border-emerald-500/30 bg-emerald-500/10'
                    : 'mr-6 border-slate-800 bg-slate-950/70'
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2">
                  <span className={`font-bold ${isMe ? 'text-emerald-300' : 'text-slate-200'}`}>
                    {m.userName}
                  </span>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-sm leading-snug text-slate-100">{m.text}</p>
              </div>
            );
          })
        )}
      </div>

      {modError && (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{modError}</span>
        </div>
      )}

      {cooldownSec > 0 && (
        <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs text-amber-200 tabular-nums">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Rate limit reached — wait {cooldownSec}s before sending again.</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-slate-800 bg-slate-950/70 p-2.5"
      >
        {user ? (
          <>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder="Say something about the match..."
              className="flex-1 rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={sending || !text.trim() || cooldownSec > 0}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              aria-label="Send chat message"
            >
              <Send className="h-4 w-4" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onRequireAuth}
            className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/10 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            Sign in to join the live chat
          </button>
        )}
      </form>
    </div>
  );
}
