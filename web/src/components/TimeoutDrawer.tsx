import React, { useEffect, useState } from "react";
import { Radio, ShieldAlert, Sparkles, Timer, Volume2, X, CheckCircle2, AlertTriangle } from "lucide-react";
import type { EnemyEconomy, StageTimeoutCard } from "../utils/timeoutCommander";

interface Props {
  open: boolean;
  onClose: () => void;
  enemyEconomy: EnemyEconomy;
  onEconomyChange: (e: EnemyEconomy) => void;
  scoreline: string;
  onScorelineChange: (s: string) => void;
  card: StageTimeoutCard | null;
}

export const TimeoutDrawer: React.FC<Props> = ({
  open,
  onClose,
  enemyEconomy,
  onEconomyChange,
  scoreline,
  onScorelineChange,
  card,
}) => {
  const [speaking, setSpeaking] = useState(false);

  const handleClose = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || !card) return null;

  const handleSpeak = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(card.spokenScript);
    utter.rate = 1.08;
    utter.pitch = 0.98;
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4" onClick={handleClose}>
      <div
        className="w-full max-w-2xl rounded-lg border border-white/15 bg-[#0C0F15] text-[#EAECEF] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#080A0F]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[4px] bg-[#FF4655] flex items-center justify-center text-white">
              <Timer className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-xl font-black tracking-wider uppercase text-white">
                  60-SECOND STAGE TIMEOUT COMMANDER
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-[#FF4655]/20 text-[#FF4655] font-mono text-[10px] font-bold">
                  LIVE CALL-CARD
                </span>
              </div>
              <p className="text-[11px] font-mono text-white/50">
                {card.teamName} · {card.mapName} · Economy-Conditioned Causal + Stackelberg Synthesizer
              </p>
            </div>
          </div>
          <button onClick={handleClose} aria-label="Close" className="p-1.5 rounded text-white/50 hover:text-white hover:bg-white/10 transition">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Live Match Situation Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[10.5px] font-mono text-slate-400 mr-1">ENEMY ECON:</span>
              {(["full", "force", "eco"] as const).map((ec) => (
                <button
                  key={ec}
                  onClick={() => onEconomyChange(ec)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono uppercase font-bold border transition ${
                    enemyEconomy === ec
                      ? "bg-amber-500/25 border-amber-400 text-amber-200"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {ec}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-mono text-slate-400">SCORE:</span>
              <input
                value={scoreline}
                onChange={(e) => onScorelineChange(e.target.value.slice(0, 7))}
                className="w-16 text-center bg-slate-950 border border-slate-700 rounded-md py-1 text-xs font-mono font-bold text-white"
              />
              <button
                onClick={handleSpeak}
                className="px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-200 font-mono text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Volume2 className={`w-3.5 h-3.5 ${speaking ? "animate-pulse text-emerald-300" : ""}`} />
                {speaking ? "Speaking..." : "Speak IGL Call"}
              </button>
            </div>
          </div>

          {/* Primary Stage Call Banner */}
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] font-mono text-emerald-300 font-bold">
              <span className="flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5" /> RECOMMENDED STAGE CALL
              </span>
              <span>
                MINIMAX FLOOR {card.minimaxFloorPct}% (+{card.regretSavedPct}% REGRET SAVED)
              </span>
            </div>
            <div className="text-base font-black text-white">{card.headlineCall}</div>
            <div className="text-[11px] font-mono text-slate-300">{card.opThreatNote}</div>
          </div>

          {/* Timed 3-Step Execution Script */}
          <div className="space-y-2">
            <div className="text-[10.5px] font-mono text-sky-300 font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> TIMED 15-SECOND EXECUTE SCRIPT
            </div>
            {card.steps.map((st, idx) => (
              <div key={idx} className="flex items-start gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                <span className="px-2 py-1 rounded bg-slate-950 border border-sky-500/40 font-mono text-xs font-bold text-sky-300 shrink-0">
                  {st.clockLabel}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">
                      {st.role}
                    </span>
                    <span>{st.action}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{st.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Next-Match Persistence Audit (Patch-Drift Reliability) */}
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-mono text-amber-300 font-bold flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" /> NEXT-MATCH HABIT PERSISTENCE AUDIT
            </div>
            <div className="space-y-1.5">
              {card.persistenceReads.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 text-[11px] font-mono">
                  <div className="min-w-0">
                    <div className="text-slate-100 font-semibold truncate">{p.label}</div>
                    <div className="text-[10px] text-slate-400">{p.verdict}</div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 ${
                      p.tier === "LOCKED_META"
                        ? "bg-emerald-500/15 border border-emerald-500/35 text-emerald-300"
                        : p.tier === "PATCH_SHIFTING"
                        ? "bg-amber-500/15 border border-amber-500/35 text-amber-300"
                        : "bg-rose-500/15 border border-rose-500/35 text-rose-300"
                    }`}
                  >
                    {p.tier === "LOCKED_META" ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                    {p.tier.replace(/_/g, " ")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
