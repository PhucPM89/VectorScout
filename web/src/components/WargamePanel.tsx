import React from "react";
import {
  Cloud,
  Flame,
  Radar,
  Sparkles,
  Trash2,
  ShieldCheck,
  Clock,
  Scale,
  PlayCircle,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";
import type { CounterUtilKind, CounterUtilityItem, WargameEvaluation } from "../utils/wargame";
import type { OptimizedUtilityRecommendation, StackelbergPlaybookResult } from "../utils/stackelberg";

interface Props {
  activeTool: CounterUtilKind;
  onSelectTool: (t: CounterUtilKind) => void;
  counterUtil: CounterUtilityItem[];
  onRemoveUtil: (id: string) => void;
  onClearUtil: () => void;
  customWaypoints: Array<[number, number]>;
  onClearWaypoints: () => void;
  onAutoOptimize: () => void;
  autoRecs: OptimizedUtilityRecommendation[];
  timingDeltaSec: number;
  onTimingDeltaChange: (dt: number) => void;
  targetSite: string;
  availableSites: string[];
  onTargetSiteChange: (s: string) => void;
  wargameEval: WargameEvaluation | null;
  stackelberg: StackelbergPlaybookResult | null;
  onOpenReplay: (replayId: string) => void;
}

export const WargamePanel: React.FC<Props> = ({
  activeTool,
  onSelectTool,
  counterUtil,
  onRemoveUtil,
  onClearUtil,
  customWaypoints,
  onClearWaypoints,
  onAutoOptimize,
  autoRecs,
  timingDeltaSec,
  onTimingDeltaChange,
  targetSite,
  availableSites,
  onTargetSiteChange,
  wargameEval,
  stackelberg,
  onOpenReplay,
}) => {
  return (
    <div className="space-y-3">
      {/* 1. Counter-Utility Raycast Placement Bar */}
      <div className="rounded-lg border border-violet-500/35 bg-violet-500/5 p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono font-bold text-violet-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> 2.5D COUNTERFACTUAL WARGAME
          </span>
          <button
            onClick={onAutoOptimize}
            className="px-2 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[10px] font-mono font-bold transition"
            title="Submodular solver picks optimal 3-utility kit minimizing ambush risk"
          >
            ⚡ Auto-Optimize 3-Util
          </button>
        </div>

        <p className="text-[11px] text-slate-300 leading-snug">
          Click map to drop <strong className="text-violet-200">Smokes</strong> (cut 4D Op LOS),{" "}
          <strong className="text-amber-200">Shock Clears</strong> (destroy Sentinel traps), or{" "}
          <strong className="text-emerald-200">Recon</strong> — then stress-test against real archived rounds.
        </p>

        <div className="grid grid-cols-4 gap-1">
          {(
            [
              ["smoke", "Smoke", Cloud, "violet"],
              ["clear", "Clear", Flame, "amber"],
              ["recon", "Recon", Radar, "emerald"],
              ["route", "Draw Strat", Sparkles, "sky"],
            ] as const
          ).map(([id, label, Icon, col]) => (
            <button
              key={id}
              onClick={() => onSelectTool(id)}
              className={`py-1.5 px-1 rounded-lg border text-[10px] font-mono font-semibold flex items-center justify-center gap-1 transition ${
                activeTool === id
                  ? col === "violet"
                    ? "bg-violet-500/25 border-violet-400 text-violet-100"
                    : col === "amber"
                    ? "bg-amber-500/25 border-amber-400 text-amber-100"
                    : col === "emerald"
                    ? "bg-emerald-500/25 border-emerald-400 text-emerald-100"
                    : "bg-sky-500/25 border-sky-400 text-sky-100"
                  : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon className="w-3 h-3" /> {label}
            </button>
          ))}
        </div>
        {customWaypoints.length > 0 && (
          <div className="flex items-center justify-between text-[10px] font-mono bg-sky-500/10 border border-sky-500/35 rounded px-2 py-1 text-sky-200">
            <span>Custom Drawn Strat: {customWaypoints.length} waypoints active</span>
            <button onClick={onClearWaypoints} className="text-rose-300 hover:underline">
              Clear Route
            </button>
          </div>
        )}

        {/* Target Site Selector */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => onTargetSiteChange("auto")}
            className={`px-2 py-1 rounded text-[10px] font-mono border ${
              targetSite === "auto" ? "bg-sky-500/20 border-sky-400 text-sky-200 font-bold" : "bg-slate-900 border-slate-800 text-slate-400"
            }`}
          >
            AUTO
          </button>
          {availableSites.map((s) => (
            <button
              key={s}
              onClick={() => onTargetSiteChange(s)}
              className={`px-2 py-1 rounded text-[10px] font-mono border ${
                targetSite === s ? "bg-sky-500/20 border-sky-400 text-sky-200 font-bold" : "bg-slate-900 border-slate-800 text-slate-400"
              }`}
            >
              SITE {s}
            </button>
          ))}
          {counterUtil.length > 0 && (
            <button
              onClick={onClearUtil}
              className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-mono hover:bg-rose-500/25"
            >
              <Trash2 className="w-3 h-3" /> Reset ({counterUtil.length})
            </button>
          )}
        </div>

        {counterUtil.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {counterUtil.map((u) => (
              <span
                key={u.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-200"
              >
                <span className={u.kind === "smoke" ? "text-violet-300" : u.kind === "clear" ? "text-amber-300" : "text-emerald-300"}>
                  {u.kind.toUpperCase()}
                </span>
                <span>@ {u.callout}</span>
                <button onClick={() => onRemoveUtil(u.id)} className="text-slate-500 hover:text-rose-400 ml-0.5">
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {autoRecs.length > 0 && (
          <div className="text-[10px] font-mono text-emerald-300/90 bg-slate-950/70 border border-emerald-500/25 rounded p-2 space-y-0.5">
            {autoRecs.map((r, i) => (
              <div key={r.item.id}>
                {i + 1}. {r.reason} <span className="text-emerald-400 font-bold">(-{r.marginalRiskDrop} risk)</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Counterfactual Impact KPIs + Timing Perturbation Sweep */}
      {wargameEval && (
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-2 font-mono">
            <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[9.5px] text-slate-400">DIRECT RISK (BASE→UTIL)</div>
              <div className="text-xs font-bold text-emerald-300">
                {wargameEval.baselineRoute.directRoute.compositeScore} → {wargameEval.counterfactualRoute.directRoute.compositeScore}
              </div>
              <div className="text-[9.5px] text-emerald-400">-{wargameEval.riskSavedByUtil} pts cut</div>
            </div>
            <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[9.5px] text-slate-400">OP CUT / TRAPS</div>
              <div className="text-xs font-bold text-violet-300">
                {wargameEval.occludedSightlines.length} Op · {wargameEval.clearedTraps.length} Trap
              </div>
              <div className="text-[9.5px] text-slate-500">2.5D LOS occluded</div>
            </div>
            <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
              <div className="text-[9.5px] text-slate-400">REPLAY SURVIVAL</div>
              <div className="text-xs font-bold text-sky-300">
                {Math.round(wargameEval.withUtilCleanRate * 100)}%
              </div>
              <div className="text-[9.5px] text-slate-500">
                CI {Math.round(wargameEval.wilsonCI[0] * 100)}–{Math.round(wargameEval.wilsonCI[1] * 100)}%
              </div>
            </div>
          </div>

          {/* Timing Perturbation Slider (-2s .. +3s) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="text-sky-300 flex items-center gap-1">
                <Clock className="w-3 h-3" /> EXECUTE TIMING SHIFT (Δt)
              </span>
              <span className="text-amber-300 font-bold">
                {timingDeltaSec > 0 ? `+${timingDeltaSec}s delay` : timingDeltaSec < 0 ? `${timingDeltaSec}s faster` : "0s nominal"}
              </span>
            </div>
            <input
              type="range"
              min={-2}
              max={3}
              step={1}
              value={timingDeltaSec}
              onChange={(e) => onTimingDeltaChange(Number(e.target.value))}
              className="w-full accent-sky-400 cursor-pointer"
            />
            <div className="grid grid-cols-6 gap-1 text-[9.5px] font-mono text-center">
              {wargameEval.timingSweep.map((pt) => (
                <button
                  key={pt.deltaSec}
                  onClick={() => onTimingDeltaChange(pt.deltaSec)}
                  className={`rounded py-1 border transition ${
                    pt.deltaSec === timingDeltaSec
                      ? "bg-sky-500/20 border-sky-400 text-sky-200 font-bold"
                      : "bg-slate-950/70 border-slate-800 text-slate-400"
                  }`}
                >
                  <div>{pt.deltaSec > 0 ? `+${pt.deltaSec}s` : `${pt.deltaSec}s`}</div>
                  <div className={pt.cleanOrSavedRate >= 0.6 ? "text-emerald-400" : "text-rose-400"}>
                    {Math.round(pt.cleanOrSavedRate * 100)}%
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Per-Replay Real GRID Stress Test Ledger */}
          {wargameEval.replayOutcomes.length > 0 && (
            <div className="space-y-1 pt-1">
              <div className="text-[10px] font-mono text-slate-400">
                REAL ARCHIVED PRO ROUNDS STRESS-TEST ({wargameEval.replayOutcomes.length} ROUNDS)
              </div>
              {wargameEval.replayOutcomes.map((o) => (
                <button
                  key={o.replayId}
                  onClick={() => onOpenReplay(o.replayId)}
                  className="w-full text-left flex items-center justify-between px-2 py-1 rounded bg-slate-950/75 hover:bg-slate-900 border border-slate-800 text-[10.5px] font-mono transition"
                >
                  <span className="truncate pr-2 text-slate-300">
                    R{o.roundNum} vs {o.opponent}
                    {o.defenderName ? ` · ${o.defenderName} @ ${o.contactCallout} (${o.contactTimeSec}s)` : ""}
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    {o.status === "SAVED_BY_UTIL" ? (
                      <span className="text-emerald-300 inline-flex items-center gap-0.5">
                        <ShieldCheck className="w-3 h-3" /> SAVED
                      </span>
                    ) : o.status === "CLEAN_ENTRY" ? (
                      <span className="text-sky-300 inline-flex items-center gap-0.5">
                        <CheckCircle2 className="w-3 h-3" /> CLEAN
                      </span>
                    ) : (
                      <span className="text-rose-400 inline-flex items-center gap-0.5">
                        <AlertTriangle className="w-3 h-3" /> CAUGHT
                      </span>
                    )}
                    <PlayCircle className="w-3 h-3 text-slate-500" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Spatial Stackelberg-Nash Minimax Playbook */}
      {stackelberg && (
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono font-bold text-emerald-300 flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5" /> STACKELBERG-NASH MINIMAX PLAYBOOK
            </span>
            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-emerald-500/30 text-emerald-300">
              gap {(stackelberg.dualityGap * 100).toFixed(2)}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono">
            <div className="rounded bg-slate-950/80 border border-emerald-500/30 p-2">
              <div className="text-[9.5px] text-slate-400">MINIMAX FLOOR (MIXED)</div>
              <div className="text-sm font-bold text-emerald-300">
                {(stackelberg.stackelbergFloorEV * 100).toFixed(1)}% EV
              </div>
              <div className="text-[9.5px] text-slate-400">
                vs Hist: {(stackelberg.stackelbergEmpiricalEV * 100).toFixed(1)}%
              </div>
            </div>
            <div className="rounded bg-slate-950/80 border border-rose-500/30 p-2">
              <div className="text-[9.5px] text-slate-400">NAIVE 1-STRAT FLOOR</div>
              <div className="text-sm font-bold text-rose-300">
                {(stackelberg.naiveFloorEV * 100).toFixed(1)}% EV
              </div>
              <div className="text-[9.5px] text-emerald-400">
                +{(stackelberg.minimaxRegretSaved * 100).toFixed(1)}% regret saved
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-mono text-slate-400">UNEXPLOITABLE MIXED ATTACK CALL SHEET</div>
            {stackelberg.attackStrategies
              .filter((s) => s.mixedWeight >= 0.04)
              .slice(0, 4)
              .map((s) => (
                <div key={s.id} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[10.5px] font-mono">
                    <span className="text-slate-200 font-semibold">{s.label}</span>
                    <span className="text-emerald-300 font-bold">{Math.round(s.mixedWeight * 100)}%</span>
                  </div>
                  <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-sky-400 to-emerald-400" style={{ width: `${Math.round(s.mixedWeight * 100)}%` }} />
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
