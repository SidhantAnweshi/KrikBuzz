import { Download, LogIn, LogOut, Radio, WifiOff } from 'lucide-react';
import type { AuthUser, ConnectionStatus } from '../types';

interface NavbarProps {
  matchTitle: string;
  status: ConnectionStatus;
  user: AuthUser | null;
  canInstall: boolean;
  onInstall: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export function Navbar({
  matchTitle,
  status,
  user,
  canInstall,
  onInstall,
  onOpenAuth,
  onLogout,
}: NavbarProps) {
  const statusStyles: Record<ConnectionStatus, { label: string; cls: string; dot: string }> = {
    live: {
      label: 'LIVE',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
      dot: 'bg-emerald-400 animate-pulse',
    },
    connecting: {
      label: 'CONNECTING',
      cls: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
      dot: 'bg-sky-400 animate-pulse',
    },
    reconnecting: {
      label: 'RECONNECTING',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      dot: 'bg-amber-400 animate-pulse',
    },
    offline: {
      label: 'OFFLINE',
      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      dot: 'bg-rose-400',
    },
  };

  const badge = statusStyles[status];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30">
            <Radio className="h-4 w-4 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-bold tracking-tight text-white sm:text-base">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider ${badge.cls}`}
              >
                {status === 'offline' ? (
                  <WifiOff className="h-2.5 w-2.5" />
                ) : (
                  <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                )}
                {badge.label}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-400">{matchTitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {canInstall && (
            <button
              type="button"
              onClick={onInstall}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}

          {user ? (
            <div className="flex items-center gap-1.5">
              <span className="hidden rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 sm:inline-flex sm:items-center sm:gap-1.5">
                {user.name}
                {user.role === 'admin' && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                    Admin
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
