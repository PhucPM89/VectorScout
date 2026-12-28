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
import type { MonteCarlo5v5Result } from "../utils/monteCarlo5v5";
import type { CoEvolutionArmsRaceResult } from "../utils/coevolution";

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
  monteCarlo: MonteCarlo5v5Result | null;
  onPlaySim5v5: () => void;
  coEvo: CoEvolutionArmsRaceResult | null;
  onRunCoEvo: () => void;
  onPlayCoEvoSurvivor: () => void;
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
  monteCarlo,
  onPlaySim5v5,
  coEvo,
  onRunCoEvo,
  onPlayCoEvoSurvivor,
  onOpenReplay,
}) => {
  return (
    <div className="space-y-5">
      {/* 1. COUNTER-UTILITY & CUSTOM STRAT CONTROLS */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-display text-base font-extrabold tracking-wider uppercase text-white">
            2.5D Counterfactual Wargame
          </span>
          <button
            onClick={onAutoOptimize}
            className="px-3 py-1 rounded bg-[#FF4655] hover:bg-[#E13B49] text-white text-[11px] font-mono font-bold transition"
            title="Submodular solver picks optimal 3-utility kit minimizing ambush risk"
          >
            Auto-Optimize Kit
          </button>
        </div>

        <p className="text-xs text-white/55 leading-relaxed">
          Click map to deploy <strong className="text-white">Smoke</strong> (occludes 4D Op LOS),{" "}
          <strong className="text-white">Clear</strong> (destroys traps), <strong className="text-white">Recon</strong>, or{" "}
          <strong className="text-white">Draw Strat</strong> waypoints.
        </p>

        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              ["smoke", "Smoke", Cloud],
              ["clear", "Clear", Flame],
              ["recon", "Recon", Radar],
              ["route", "Draw Strat", Sparkles],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => onSelectTool(id)}
              className={`py-2 px-1.5 rounded text-[11px] font-mono font-semibold flex items-center justify-center gap-1.5 border transition ${
                activeTool === id
                  ? "bg-white text-[#080A0F] border-white"
                  : "bg-white/[0.04] border-white/10 text-white/70 hover:text-white hover:border-white/25"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        {customWaypoints.length > 0 && (
          <div className="flex items-center justify-between text-xs font-mono bg-white/[0.04] border-l-2 border-[#FF4655] px-3 py-1.5 text-white/85">
            <span>Custom Drawn Strat: {customWaypoints.length} waypoints</span>
            <button onClick={onClearWaypoints} className="text-[#FF4655] hover:underline">
              Clear
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onTargetSiteChange("auto")}
            className={`px-2.5 py-1 rounded text-[11px] font-mono border transition ${
              targetSite === "auto"
                ? "bg-white/15 border-white/40 text-white font-bold"
                : "bg-transparent border-white/10 text-white/50 hover:text-white"
            }`}
          >
            AUTO
          </button>
          {availableSites.map((s) => (
            <button
              key={s}
              onClick={() => onTargetSiteChange(s)}
              className={`px-2.5 py-1 rounded text-[11px] font-mono border transition ${
                targetSite === s
                  ? "bg-white/15 border-white/40 text-white font-bold"
                  : "bg-transparent border-white/10 text-white/50 hover:text-white"
              }`}
            >
              SITE {s}
            </button>
          ))}
          {counterUtil.length > 0 && (
            <button
              onClick={onClearUtil}
              className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded text-white/55 hover:text-[#FF4655] text-[11px] font-mono transition"
            >
              <Trash2 className="w-3.5 h-3.5" /> Reset ({counterUtil.length})
            </button>
          )}
        </div>

        {counterUtil.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {counterUtil.map((u) => (
              <span
                key={u.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white/[0.05] text-[11px] font-mono text-white/90"
              >
                <span className="text-white/50">{u.kind.toUpperCase()}</span>
                <span>{u.callout}</span>
                <button onClick={() => onRemoveUtil(u.id)} className="text-white/40 hover:text-[#FF4655]">
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {autoRecs.length > 0 && (
          <div className="text-[11px] font-mono text-white/75 border-l-2 border-[#10B981] pl-3 py-1 space-y-1">
            {autoRecs.map((r, i) => (
              <div key={r.item.id}>
                {i + 1}. {r.reason}{" "}
                <span className="text-[#10B981] font-bold">(-{r.marginalRiskDrop} risk)</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. COUNTERFACTUAL IMPACT & TIMING SWEEP */}
      {wargameEval && (
        <div className="pt-4 border-t border-white/10 space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">LOS Hazard Index</div>
              <div className="font-display text-2xl font-black text-white leading-tight">
                {wargameEval.baselineRoute.directRoute.compositeScore} →{" "}
                <span className="text-[#10B981]">{wargameEval.counterfactualRoute.directRoute.compositeScore}</span>
              </div>
              <div className="text-[10.5px] font-mono text-[#10B981]">-{wargameEval.riskSavedByUtil} geometric hazard</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">Occluded</div>
              <div className="font-display text-2xl font-black text-white leading-tight">
                {wargameEval.occludedSightlines.length} Op · {wargameEval.clearedTraps.length} Trap
              </div>
              <div className="text-[10.5px] font-mono text-white/45">2.5D raycast</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">Replay Survival</div>
              <div className="font-display text-2xl font-black text-white leading-tight">
                {Math.round(wargameEval.withUtilCleanRate * 100)}%
              </div>
              <div className="text-[10.5px] font-mono text-white/45">
                CI {Math.round(wargameEval.wilsonCI[0] * 100)}–{Math.round(wargameEval.wilsonCI[1] * 100)}%
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-white/60 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> EXECUTE TIMING SHIFT (Δt)
              </span>
              <span className="text-white font-bold">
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
              className="w-full accent-[#FF4655] cursor-pointer"
            />
            <div className="grid grid-cols-6 gap-1 text-[10px] font-mono text-center">
              {wargameEval.timingSweep.map((pt) => (
                <button
                  key={pt.deltaSec}
                  onClick={() => onTimingDeltaChange(pt.deltaSec)}
                  className={`rounded py-1.5 transition ${
                    pt.deltaSec === timingDeltaSec
                      ? "bg-white text-[#080A0F] font-bold"
                      : "bg-white/[0.04] text-white/60 hover:bg-white/[0.08]"
                  }`}
                >
                  <div>{pt.deltaSec > 0 ? `+${pt.deltaSec}s` : `${pt.deltaSec}s`}</div>
                  <div className={pt.deltaSec === timingDeltaSec ? "text-[#080A0F]" : pt.cleanOrSavedRate >= 0.6 ? "text-[#10B981]" : "text-[#FF4655]"}>
                    {Math.round(pt.cleanOrSavedRate * 100)}%
                  </div>
                </button>
              ))}
            </div>
          </div>

          {wargameEval.replayOutcomes.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10.5px] font-mono text-white/45 uppercase mb-1.5">
                Archived Pro Rounds Stress-Test ({wargameEval.replayOutcomes.length})
              </div>
              {wargameEval.replayOutcomes.map((o) => (
                <button
                  key={o.replayId}
                  onClick={() => onOpenReplay(o.replayId)}
                  className="w-full text-left flex items-center justify-between py-1.5 px-2 rounded hover:bg-white/[0.05] text-[11px] font-mono transition border-b border-white/[0.05]"
                >
                  <span className="truncate pr-2 text-white/80">
                    R{o.roundNum} vs {o.opponent}
                    {o.defenderName ? ` · ${o.defenderName} @ ${o.contactCallout}` : ""}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {o.status === "SAVED_BY_UTIL" ? (
                      <span className="text-[#10B981] inline-flex items-center gap-0.5 font-bold">
                        <ShieldCheck className="w-3.5 h-3.5" /> SAVED
                      </span>
                    ) : o.status === "CLEAN_ENTRY" ? (
                      <span className="text-white inline-flex items-center gap-0.5 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" /> CLEAN
                      </span>
                    ) : (
                      <span className="text-[#FF4655] inline-flex items-center gap-0.5 font-bold">
                        <AlertTriangle className="w-3.5 h-3.5" /> CAUGHT
                      </span>
                    )}
                    <PlayCircle className="w-3.5 h-3.5 text-white/35" />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. SPATIAL STACKELBERG-NASH MINIMAX PLAYBOOK */}
      {stackelberg && (
        <div className="pt-4 border-t border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display text-base font-extrabold tracking-wider uppercase text-white flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-[#FF4655]" /> Stackelberg-Nash Minimax
            </span>
            <span className="text-[10.5px] font-mono text-white/55">
              gap {(stackelberg.dualityGap * 100).toFixed(2)}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">Minimax Floor</div>
              <div className="font-display text-3xl font-black text-[#10B981] leading-none mt-0.5">
                {(stackelberg.stackelbergFloorEV * 100).toFixed(1)}%
              </div>
              <div className="text-[10.5px] font-mono text-white/45 mt-0.5">
                vs Hist {(stackelberg.stackelbergEmpiricalEV * 100).toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">Naive 1-Strat Floor</div>
              <div className="font-display text-3xl font-black text-white/75 leading-none mt-0.5">
                {(stackelberg.naiveFloorEV * 100).toFixed(1)}%
              </div>
              <div className="text-[10.5px] font-mono text-[#10B981] mt-0.5">
                +{(stackelberg.minimaxRegretSaved * 100).toFixed(1)}% regret saved
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            {stackelberg.attackStrategies
              .filter((s) => s.mixedWeight >= 0.04)
              .slice(0, 4)
              .map((s) => (
                <div key={s.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-white/85">{s.label}</span>
                    <span className="text-white font-bold">{Math.round(s.mixedWeight * 100)}%</span>
                  </div>
                  <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-[#FF4655]" style={{ width: `${Math.round(s.mixedWeight * 100)}%` }} />
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 4. EXPERIMENTAL SYNTHETIC SANDBOX (COLLAPSED BY DEFAULT — STRICTLY SEPARATED FROM EMPIRICAL GRID PROOF) */}
      <details className="pt-3 border-t border-white/10 group">
        <summary className="cursor-pointer list-none flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] font-mono text-amber-200 hover:bg-amber-500/15 transition">
          <span>⚠ Experimental Synthetic Sandbox (5v5 Monte-Carlo & 6-Gen Co-Evo)</span>
          <span className="text-[10px] text-amber-300/80 group-open:hidden">Show ▾</span>
          <span className="text-[10px] text-amber-300/80 hidden group-open:inline">Hide ▴</span>
        </summary>
        <div className="mt-2.5 px-2.5 py-1.5 rounded bg-black/40 border border-amber-500/20 text-[10px] font-mono text-amber-200/85">
          Disclosure: The rollouts below use heuristic combat odds for tactical stress-testing — use the Walk-Forward Verified GRID metrics & archived round replays above for real match decisions.
        </div>
        <div className="mt-3 space-y-4">
      {monteCarlo && (
        <div className="pt-4 border-t border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-display text-base font-extrabold tracking-wider uppercase text-white">
                5v5 Adaptive Monte-Carlo ({monteCarlo.rollouts} Rollouts)
              </div>
              <div className="text-[10.5px] font-mono text-white/45">
                Closed-loop 2.5D raycast + live defender rotations on contact/smoke
              </div>
            </div>
            <button
              onClick={onPlaySim5v5}
              className="px-3 py-1.5 rounded bg-[#10B981] hover:bg-[#059669] text-[#080A0F] text-[11px] font-mono font-black inline-flex items-center gap-1.5 transition shrink-0"
              title="Animate all 10 simulated agents executing, smoking, rotating, and planting on the 2D/3D War-Table"
            >
              <PlayCircle className="w-3.5 h-3.5" /> Play 5v5 Sim
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">ATK Win Rate</div>
              <div className="font-display text-2xl font-black text-white leading-tight">
                {Math.round(monteCarlo.attackWinRate * 100)}%
              </div>
              <div
                className={`text-[10.5px] font-mono ${
                  monteCarlo.winRateLiftPct >= 0 ? "text-[#10B981]" : "text-[#FF4655]"
                }`}
              >
                {monteCarlo.winRateLiftPct >= 0 ? "+" : ""}
                {monteCarlo.winRateLiftPct}% vs dry ({Math.round(monteCarlo.baselineDryWinRate * 100)}%)
              </div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">Spike Plant</div>
              <div className="font-display text-2xl font-black text-white leading-tight">
                {Math.round(monteCarlo.spikePlantRate * 100)}%
              </div>
              <div className="text-[10.5px] font-mono text-white/45">
                Entry surv {Math.round(monteCarlo.entrySurvivalRate * 100)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-white/45 uppercase">Avg Rotators</div>
              <div className="font-display text-2xl font-black text-white leading-tight">
                {monteCarlo.avgRotatorsArrived.toFixed(1)}
              </div>
              <div className="text-[10.5px] font-mono text-white/45">
                {monteCarlo.avgAttackAlive.toFixed(1)}v{monteCarlo.avgDefendAlive.toFixed(1)} end
              </div>
            </div>
          </div>

          {monteCarlo.ambushHotspots.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-mono text-white/45 uppercase">
                Top Adaptive Ambush Kill-Zones
              </div>
              <div className="flex flex-wrap gap-1.5">
                {monteCarlo.ambushHotspots.slice(0, 3).map((h) => (
                  <span
                    key={h.callout}
                    className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/10 text-[10.5px] font-mono text-white/80"
                  >
                    {h.callout} <span className="text-[#FF4655] font-bold">{h.kills} kills</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. 6-GENERATION RED-vs-BLUE CO-EVOLUTIONARY ARMS RACE (v11 ANTI-ANTI-STRAT SURVIVOR) */}
      <div className="pt-4 border-t border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-display text-base font-extrabold tracking-wider uppercase text-white">
              Red-vs-Blue Co-Evolution Arms Race
            </div>
            <div className="text-[10.5px] font-mono text-white/45">
              6-gen adversarial coach adaptation → Nash Anti-Anti-Strat Survivor
            </div>
          </div>
          <button
            onClick={onRunCoEvo}
            className="px-3 py-1.5 rounded bg-[#FF4655] hover:bg-[#E13B49] text-white text-[11px] font-mono font-bold transition shrink-0"
          >
            {coEvo ? "Re-Evolve 6G" : "Run 6-Gen Race"}
          </button>
        </div>

        {coEvo && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <div className="text-[10px] font-mono text-white/45 uppercase">Naive Collapses</div>
                <div className="font-display text-2xl font-black text-[#FF4655] leading-tight">
                  {Math.round(coEvo.naiveCollapsedWinRate * 100)}%
                </div>
                <div className="text-[10px] font-mono text-white/45">
                  from {Math.round(coEvo.naiveGen1PeakWinRate * 100)}% static
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono text-white/45 uppercase">Survivor Floor</div>
                <div className="font-display text-2xl font-black text-[#10B981] leading-tight">
                  {Math.round(coEvo.survivorWorstCaseWinRate * 100)}%
                </div>
                <div className="text-[10px] font-mono text-[#10B981]">
                  Site {coEvo.survivorSite} Nash
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono text-white/45 uppercase">Regret Shield</div>
                <div className="font-display text-2xl font-black text-white leading-tight">
                  +{Math.max(0, coEvo.survivorRegretShieldPct).toFixed(0)}%
                </div>
                <button
                  onClick={onPlayCoEvoSurvivor}
                  className="text-[10px] font-mono font-bold text-[#10B981] hover:underline"
                >
                  ▶ Play Survivor 3D
                </button>
              </div>
            </div>

            {/* Live 6-Generation Arms Race Convergence SVG */}
            <svg viewBox="0 0 360 88" className="w-full h-[88px] bg-white/[0.02] rounded border border-white/10">
              <line x1="24" y1="70" x2="346" y2="70" stroke="rgba(255,255,255,0.1)" />
              <line x1="24" y1="40" x2="346" y2="40" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
              {/* Naive Gen-1 Collapse Line (Crimson) */}
              <polyline
                fill="none"
                stroke="#FF4655"
                strokeWidth="2"
                strokeDasharray="4 2"
                points={coEvo.generations
                  .map((g, i) => `${30 + i * 60},${72 - Math.round(g.naiveStratWinRate * 56)}`)
                  .join(" ")}
              />
              {/* Co-Evolved Survivor Floor Line (Emerald) */}
              <polyline
                fill="none"
                stroke="#10B981"
                strokeWidth="2.5"
                points={coEvo.generations
                  .map((g, i) => `${30 + i * 60},${72 - Math.round(g.evolvedSurvivorWinRate * 56)}`)
                  .join(" ")}
              />
              {coEvo.generations.map((g, i) => {
                const x = 30 + i * 60;
                return (
                  <g key={g.generation}>
                    <circle cx={x} cy={72 - Math.round(g.evolvedSurvivorWinRate * 56)} r="3.5" fill="#10B981" />
                    <circle cx={x} cy={72 - Math.round(g.naiveStratWinRate * 56)} r="3" fill="#FF4655" />
                    <text x={x} y="83" fill="rgba(255,255,255,0.45)" fontSize="8" fontFamily="monospace" textAnchor="middle">
                      G{g.generation}
                    </text>
                  </g>
                );
              })}
              <text x="344" y="13" fill="#10B981" fontSize="8" fontFamily="monospace" textAnchor="end">
                ― Co-Evolved Survivor · -- Naive Static
              </text>
            </svg>
          </div>
        )}
      </div>
        </div>
      </details>
    </div>
  );
};
