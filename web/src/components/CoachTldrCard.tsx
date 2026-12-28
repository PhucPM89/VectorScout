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
  <div className="rounded-lg border border-sky-400/35 bg-gradient-to-br from-sky-500/10 via-slate-900/80 to-slate-950 p-3 space-y-2">
    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider">
      <span className="text-sky-300 font-bold">
        ⚡ 30-SECOND COACH TL;DR · {isSelfScout ? `${teamName} SELF-AUDIT` : `VS ${teamName}`} ({mapName.toUpperCase()})
      </span>
      <span className="text-emerald-300/90 font-semibold">GRID VERIFIED</span>
    </div>
    <div className="space-y-1.5 text-[11px]">
      <div className="flex items-start gap-2">
        <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-slate-100">{tldr.trapBullet.headline}</div>
          <div className="text-[10px] font-mono text-slate-400">{tldr.trapBullet.evidence}</div>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <Crosshair className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-slate-100">{tldr.sniperBullet.headline}</div>
          <div className="text-[10px] font-mono text-slate-400">{tldr.sniperBullet.evidence}</div>
        </div>
      </div>
      <div className="flex items-start gap-2">
        <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-slate-100">{tldr.counterBullet.headline}</div>
          <div className="text-[10px] font-mono text-slate-400 line-clamp-2">{tldr.counterBullet.evidence}</div>
        </div>
      </div>
    </div>
  </div>
);
