import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mic, MicOff, Send, Sparkles, Square, Volume2, VolumeX } from 'lucide-react';
import { api, ApiError } from '../lib/api';

interface AskEntry {
  id: string;
  question: string;
  answer: string;
  error?: boolean;
}

interface AskTabProps {
  matchId: string;
}

const STARTER_CHIPS = [
  'Who is the top scorer?',
  'Best bowler so far?',
  'What is the current run rate?',
  'Highest scoring over?',
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function AskTab({ matchId }: AskTabProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [entries, setEntries] = useState<AskEntry[]>([]);
  const [listening, setListening] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const hasSpeechRec = typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null;
  const hasSpeechSynth = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (hasSpeechSynth) {
        window.speechSynthesis.cancel();
      }
    };
  }, [hasSpeechSynth]);

  const stopSpeaking = () => {
    if (hasSpeechSynth) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  };

  const speakAnswer = (text: string) => {
    if (!readAloud || !hasSpeechSynth) return;
    stopSpeaking();
    const utter = new SpeechSynthesisUtterance(text);
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  const submitQuestion = async (rawQ: string) => {
    const trimmed = rawQ.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setQuestion('');
    try {
      const res = await api.askMatch(matchId, trimmed);
      setEntries((prev) => [
        { id: `${Date.now()}`, question: trimmed, answer: res.answer },
        ...prev,
      ]);
      speakAnswer(res.answer);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Unable to reach AI analyst.';
      setEntries((prev) => [
        { id: `${Date.now()}`, question: trimmed, answer: message, error: true },
        ...prev,
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const toggleVoice = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div className="flex h-[520px] flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-slate-900/50">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
          <Sparkles className="h-4 w-4" />
          Ask the Match AI
        </div>
        {hasSpeechSynth && (
          <div className="flex items-center gap-1.5">
            {speaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (readAloud) stopSpeaking();
                setReadAloud((v) => !v);
              }}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                readAloud
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {readAloud ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
              Read Aloud
            </button>
          </div>
        )}
      </div>

      {/* Starter Chips */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800/70 bg-slate-950/40 px-3 py-2">
        {STARTER_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(chip)}
            className="rounded-full border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Q&A Feed */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {loading && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-300">
            Analyzing live match snapshot...
          </div>
        )}

        {entries.length === 0 && !loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-slate-400">
            <Sparkles className="h-6 w-6 text-emerald-500/70" />
            <p className="font-medium text-slate-300">Grounded strictly in live database stats</p>
            <p className="text-slate-500">
              Ask about top scorers, bowling figures, run rates, or overs. Unanswerable questions are
              cleanly refused.
            </p>
          </div>
        ) : (
          entries.map((item) => (
            <div
              key={item.id}
              className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
            >
              <div className="font-semibold text-emerald-300">Q: {item.question}</div>
              <p className={`text-sm leading-relaxed ${item.error ? 'text-rose-300' : 'text-slate-100'}`}>
                {item.answer}
              </p>
            </div>
          ))
        )}
      </div>

      {/* Input Row */}
      <form
        onSubmit={handleFormSubmit}
        className="flex items-center gap-2 border-t border-slate-800 bg-slate-950/70 p-2.5"
      >
        {hasSpeechRec && (
          <button
            type="button"
            onClick={toggleVoice}
            title={listening ? 'Stop listening' : 'Ask with voice'}
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
              listening
                ? 'animate-pulse border-rose-500 bg-rose-500/20 text-rose-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300'
            }`}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          placeholder={listening ? 'Listening...' : 'Ask about this match...'}
          className="flex-1 rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
        />

        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          aria-label="Ask AI"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
