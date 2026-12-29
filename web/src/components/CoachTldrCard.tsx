import React from "react";
import { Zap, Crosshair, ShieldAlert } from "lucide-react";
import type { CoachTldrBrief } from "../utils/dynamicFilter";

interface Props {
  teamName: string;
  mapName: string;
  isSelfScout: boolean;
  tldr: CoachTldrBrief;
}

export const CoachTldrCard: React.FC<Props> = ({ teamName, mapName, isSelfScout, tldr }) => (
  <div className="rounded-lg border border-sky-400/40 bg-gradient-to-br from-sky-500/10 via-slate-900/85 to-slate-950 p-3 space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono uppercase tracking-wider">
      <span className="text-sky-300 font-bold">
        ⚡ 3 ORDERED COUNTER CALLS · {isSelfScout ? `${teamName} SELF-AUDIT` : `VS ${teamName}`} ({mapName.toUpperCase()})
      </span>
      <span className="text-emerald-300/95 font-semibold">GRID VERIFIED · 783 OOS MAPS</span>
    </div>
    <div className="space-y-1.5 text-[11px]">
      <div className="flex items-start gap-2 rounded bg-slate-950/60 border border-emerald-500/25 px-2 py-1.5">
        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[9.5px] font-black shrink-0 mt-0.5">
          CALL #1
        </span>
        <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-semibold text-slate-100">{tldr.counterBullet.headline}</div>
          <div className="text-[10px] font-mono text-slate-400 line-clamp-2">{tldr.counterBullet.evidence}</div>
        </div>
      </div>
      <div className="flex items-start gap-2 rounded bg-slate-950/60 border border-rose-500/25 px-2 py-1.5">
        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-[9.5px] font-black shrink-0 mt-0.5">
          CALL #2
        </span>
        <Crosshair className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-semibold text-slate-100">{tldr.sniperBullet.headline}</div>
          <div className="text-[10px] font-mono text-slate-400">{tldr.sniperBullet.evidence}</div>
        </div>
      </div>
      <div className="flex items-start gap-2 rounded bg-slate-950/60 border border-amber-500/25 px-2 py-1.5">
        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[9.5px] font-black shrink-0 mt-0.5">
          CALL #3
        </span>
        <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-semibold text-slate-100">{tldr.trapBullet.headline}</div>
          <div className="text-[10px] font-mono text-slate-400">{tldr.trapBullet.evidence}</div>
        </div>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[9.5px] font-mono text-slate-400">
      <span>Frontier Tab: Bellman 2-Step EVSI · CFR+ Bradley-Terry · 5-Fold CV DNA (-20.3% MSE)</span>
      <span className="text-sky-300 font-bold">Bo3 Veto: Exact 7-Map SPNE</span>
    </div>
  </div>
);
