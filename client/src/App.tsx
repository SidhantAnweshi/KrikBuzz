import { useEffect, useState } from 'react';
import { ClipboardList, MessageSquare, Radio, Sparkles, Target } from 'lucide-react';
import { AdminBar } from './components/AdminBar';
import { AskTab } from './components/AskTab';
import { AuthModal } from './components/AuthModal';
import { ChatTab } from './components/ChatTab';
import { LiveTab } from './components/LiveTab';
import { Navbar } from './components/Navbar';
import { PredictTab } from './components/PredictTab';
import { ScoreboardHeader } from './components/ScoreboardHeader';
import { ScorecardTab } from './components/ScorecardTab';
import { useMatchSocket } from './hooks/useMatchSocket';
import { clearAuth, getStoredUser } from './lib/api';
import type { AuthUser } from './types';

type TabId = 'live' | 'scorecard' | 'predict' | 'chat' | 'ask';
type DesktopLeftTab = 'live' | 'scorecard';
type DesktopRightTab = 'predict' | 'chat' | 'ask';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const MATCH_ID = 'demo';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => getStoredUser());
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<TabId>('live');
  const [leftTab, setLeftTab] = useState<DesktopLeftTab>('live');
  const [rightTab, setRightTab] = useState<DesktopRightTab>('predict');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const {
    status,
    isOnline,
    scorecard,
    balls,
    lastSeq,
    savedAt,
    leaderboard,
    chatMessages,
    summaries,
    myPredictions,
    refreshMyPredictions,
  } = useMatchSocket(MATCH_ID, user);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const handleLogout = () => {
    clearAuth();
    setUser(null);
  };

  const mobileTabs: Array<{ id: TabId; label: string; icon: typeof Radio }> = [
    { id: 'live', label: 'Live', icon: Radio },
    { id: 'scorecard', label: 'Card', icon: ClipboardList },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'ask', label: 'Ask AI', icon: Sparkles },
  ];

  return (
    <div className="min-h-screen bg-slate-950 pb-20 text-slate-100 lg:pb-8">
      <Navbar
        matchTitle="IND vs AUS · T5 Live (demo)"
        status={status}
        user={user}
        canInstall={installPrompt !== null}
        onInstall={() => void handleInstall()}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      {user?.role === 'admin' && <AdminBar matchId={MATCH_ID} />}

      <ScoreboardHeader
        scorecard={scorecard}
        balls={balls}
        lastSeq={lastSeq}
        isOnline={isOnline}
        savedAt={savedAt}
      />

      <main className="mx-auto max-w-7xl px-3 py-4 sm:px-5">
        {/* Mobile Single-Column View */}
        <div className="lg:hidden">
          {mobileTab === 'live' && <LiveTab balls={balls} summaries={summaries} />}
          {mobileTab === 'scorecard' && <ScorecardTab scorecard={scorecard} />}
          {mobileTab === 'predict' && (
            <PredictTab
              matchId={MATCH_ID}
              user={user}
              scorecard={scorecard}
              balls={balls}
              myPredictions={myPredictions}
              leaderboard={leaderboard}
              onRequireAuth={() => setAuthOpen(true)}
              onPredicted={() => void refreshMyPredictions()}
            />
          )}
          {mobileTab === 'chat' && (
            <ChatTab
              matchId={MATCH_ID}
              user={user}
              messages={chatMessages}
              onRequireAuth={() => setAuthOpen(true)}
            />
          )}
          {mobileTab === 'ask' && <AskTab matchId={MATCH_ID} />}
        </div>

        {/* Desktop 2-Column Broadcast Dashboard */}
        <div className="hidden gap-5 lg:grid lg:grid-cols-12">
          {/* Left Column: Live Commentary / Scorecard */}
          <div className="lg:col-span-7">
            <div className="mb-3 flex gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
              <button
                type="button"
                onClick={() => setLeftTab('live')}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  leftTab === 'live'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                Live Commentary
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('scorecard')}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  leftTab === 'scorecard'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                Full Scorecard
              </button>
            </div>
            {leftTab === 'live' ? (
              <LiveTab balls={balls} summaries={summaries} />
            ) : (
              <ScorecardTab scorecard={scorecard} />
            )}
          </div>

          {/* Right Column: Predict / Fan Chat / Ask AI */}
          <div className="lg:col-span-5">
            <div className="mb-3 flex gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
              {(
                [
                  { id: 'predict', label: 'Predict' },
                  { id: 'chat', label: 'Fan Chat' },
                  { id: 'ask', label: 'Ask AI' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRightTab(t.id)}
                  className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                    rightTab === t.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {rightTab === 'predict' && (
              <PredictTab
                matchId={MATCH_ID}
                user={user}
                scorecard={scorecard}
                balls={balls}
                myPredictions={myPredictions}
                leaderboard={leaderboard}
                onRequireAuth={() => setAuthOpen(true)}
                onPredicted={() => void refreshMyPredictions()}
              />
            )}
            {rightTab === 'chat' && (
              <ChatTab
                matchId={MATCH_ID}
                user={user}
                messages={chatMessages}
                onRequireAuth={() => setAuthOpen(true)}
              />
            )}
            {rightTab === 'ask' && <AskTab matchId={MATCH_ID} />}
          </div>
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950/95 backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-5">
          {mobileTabs.map((t) => {
            const Icon = t.icon;
            const active = mobileTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMobileTab(t.id)}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold transition ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(u) => setUser(u)}
      />
    </div>
  );
}
