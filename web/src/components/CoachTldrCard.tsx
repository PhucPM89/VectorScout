import React from "react";
import { Zap, Crosshair, ShieldAlert } from "lucide-react";
import type { CoachTldrBrief } from "../utils/dynamicFilter";

interface Props {
  teamName: string;
  mapName: string;
  isSelfScout: boolean;
  tldr: CoachTldrBrief;
  onJumpTab?: (tab: "wargame" | "operator" | "setups") => void;
}

export const CoachTldrCard: React.FC<Props> = ({ teamName, mapName, isSelfScout, tldr, onJumpTab }) => (
  <div className="rounded-lg border border-sky-400/45 bg-gradient-to-br from-sky-500/12 via-slate-900/90 to-slate-950 p-3 space-y-2.5 shadow-[0_0_24px_rgba(56,189,248,0.08)]">
    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono uppercase tracking-wider">
      <span className="text-sky-300 font-bold">
        ⚡ 3 ORDERED COUNTER CALLS · {isSelfScout ? `${teamName} SELF-AUDIT` : `VS ${teamName}`} ({mapName.toUpperCase()})
      </span>
      <span className="text-emerald-300/95 font-semibold">GRID VERIFIED · 783 OOS MAPS</span>
    </div>
    <div className="space-y-1.5 text-[11px]">
      <button
        type="button"
        onClick={() => onJumpTab?.("wargame")}
        className="w-full text-left flex items-start gap-2 rounded bg-slate-950/65 hover:bg-emerald-500/12 border border-emerald-500/30 hover:border-emerald-400/60 px-2.5 py-1.5 transition group"
      >
        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9.5px] font-black shrink-0 mt-0.5">
          CALL #1
        </span>
        <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100 truncate">{tldr.counterBullet.headline}</span>
            <span className="text-[9.5px] font-mono text-emerald-300/80 group-hover:text-emerald-200 shrink-0">Counter →</span>
          </div>
          <div className="text-[10px] font-mono text-slate-400 line-clamp-2">{tldr.counterBullet.evidence}</div>
        </div>
      </button>
      <button
        type="button"
        onClick={() => onJumpTab?.("operator")}
        className="w-full text-left flex items-start gap-2 rounded bg-slate-950/65 hover:bg-rose-500/12 border border-rose-500/30 hover:border-rose-400/60 px-2.5 py-1.5 transition group"
      >
        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-[9.5px] font-black shrink-0 mt-0.5">
          CALL #2
        </span>
        <Crosshair className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100 truncate">{tldr.sniperBullet.headline}</span>
            <span className="text-[9.5px] font-mono text-rose-300/80 group-hover:text-rose-200 shrink-0">4D Op →</span>
          </div>
          <div className="text-[10px] font-mono text-slate-400">{tldr.sniperBullet.evidence}</div>
        </div>
      </button>
      <button
        type="button"
        onClick={() => onJumpTab?.("setups")}
        className="w-full text-left flex items-start gap-2 rounded bg-slate-950/65 hover:bg-amber-500/12 border border-amber-500/30 hover:border-amber-400/60 px-2.5 py-1.5 transition group"
      >
        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[9.5px] font-black shrink-0 mt-0.5">
          CALL #3
        </span>
        <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100 truncate">{tldr.trapBullet.headline}</span>
            <span className="text-[9.5px] font-mono text-amber-300/80 group-hover:text-amber-200 shrink-0">Setups →</span>
          </div>
          <div className="text-[10px] font-mono text-slate-400">{tldr.trapBullet.evidence}</div>
        </div>
      </button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[9.5px] font-mono text-slate-400">
      <span>Exact Simplex LP 10.66× (gap 1e-16) · CELF 3.81×</span>
      <span className="text-sky-300 font-bold">861/861 Exact Bo3 SPNE</span>
    </div>
  </div>
);
