import React from "react";
import {
  Crosshair,
  PlayCircle,
  ShieldAlert,
  Sparkles,
  ArrowRightLeft,
  CheckCircle2,
  Target,
  Zap,
  AlertTriangle,
  Swords,
  Route,
  BarChart3,
  RotateCcw,
} from "lucide-react";
import type {
  CoachCallout,
  CorpusMeta,
  DamageCalibEntry,
  SignalEvidenceState,
  TeamMapSection,
  WalkforwardReport,
} from "../types";
import type { JointBeliefResult } from "../utils/jointBayes";
import type { AntiStratComparison } from "../utils/dijkstra";
import { evaluateSiteMatchup } from "../utils/matchup";
import type { CounterUtilKind, CounterUtilityItem, WargameEvaluation } from "../utils/wargame";
import type { OptimizedUtilityRecommendation, StackelbergPlaybookResult } from "../utils/stackelberg";
import type { MonteCarlo5v5Result } from "../utils/monteCarlo5v5";
import type { CoEvolutionArmsRaceResult } from "../utils/coevolution";
import { WargamePanel } from "./WargamePanel";
import { auditCalloutSample } from "../utils/abstention";

export type PanelTab = "callouts" | "tells" | "route" | "wargame" | "setups" | "operator" | "backtest" | "matchup";

interface Props {
  tab: PanelTab;
  onTabChange: (t: PanelTab) => void;
  teamName: string;
  isSelfScout: boolean;
  mapSection: TeamMapSection;
  side: "defender" | "attacker";
  selectedWeapon: string;
  onSelectWeapon: (w: string) => void;
  selectedSetupId: string | null;
  onSelectSetup: (id: string) => void;
  // Multi-Signal Joint Bayes
  jointBelief: JointBeliefResult;
  signalEvidence: Record<string, SignalEvidenceState>;
  onToggleSignalEvidence: (sigId: string, next: SignalEvidenceState) => void;
  onResetSignalEvidence: () => void;
  // 2.5D Dijkstra Anti-Strat Route Planner
  routeTargetSite: string;
  onRouteTargetSiteChange: (s: string) => void;
  routeComparison: AntiStratComparison | null;
  onResetRouteStart: () => void;
  availableSites: string[];
  // v5 Counterfactual Wargame & Spatial Stackelberg-Nash
  wargameTool: CounterUtilKind;
  onSelectWargameTool: (t: CounterUtilKind) => void;
  counterUtil: CounterUtilityItem[];
  onRemoveCounterUtil: (id: string) => void;
  onClearCounterUtil: () => void;
  customWaypoints: Array<[number, number]>;
  onClearCustomWaypoints: () => void;
  onAutoOptimizeUtil: () => void;
  autoUtilRecs: OptimizedUtilityRecommendation[];
  timingDeltaSec: number;
  onTimingDeltaChange: (dt: number) => void;
  wargameEval: WargameEvaluation | null;
  stackelberg: StackelbergPlaybookResult | null;
  monteCarlo: MonteCarlo5v5Result | null;
  onPlaySim5v5: () => void;
  coEvo: CoEvolutionArmsRaceResult | null;
  onRunCoEvo: () => void;
  onPlayCoEvoSurvivor: () => void;
  // Matchup
  matchupAttackerSection?: TeamMapSection | null;
  matchupDefenderSection?: TeamMapSection | null;
  matchupAttackerName?: string;
  matchupDefenderName?: string;
  onJumpFocus: (focus: CoachCallout["focus"]) => void;
  onOpenReplay: (replayId: string) => void;
  damageCalibration: Record<string, DamageCalibEntry>;
  walkforward?: WalkforwardReport;
  corpus: CorpusMeta;
}

export const EvidencePanel: React.FC<Props> = ({
  tab,
  onTabChange,
  teamName,
  isSelfScout,
  mapSection,
  side,
  selectedWeapon,
  onSelectWeapon,
  selectedSetupId,
  onSelectSetup,
  jointBelief,
  signalEvidence,
  onToggleSignalEvidence,
  onResetSignalEvidence,
  routeTargetSite,
  onRouteTargetSiteChange,
  routeComparison,
  onResetRouteStart,
  availableSites,
  wargameTool,
  onSelectWargameTool,
  counterUtil,
  onRemoveCounterUtil,
  onClearCounterUtil,
  customWaypoints,
  onClearCustomWaypoints,
  onAutoOptimizeUtil,
  autoUtilRecs,
  timingDeltaSec,
  onTimingDeltaChange,
  wargameEval,
  stackelberg,
  monteCarlo,
  onPlaySim5v5,
  coEvo,
  onRunCoEvo,
  onPlayCoEvoSurvivor,
  matchupAttackerSection,
  matchupDefenderSection,
  matchupAttackerName,
  matchupDefenderName,
  onJumpFocus,
  onOpenReplay,
  damageCalibration,
  walkforward,
  corpus,
}) => {
  const wp = mapSection.weapons[side]?.[selectedWeapon] || null;
  const availableWeapons = Object.keys(mapSection.weapons[side] || {});
  const jointSignals = mapSection.jointBayes?.signals || [];

  const passedModels = Object.entries(damageCalibration)
    .filter(([, v]) => v.gatePassed !== false)
    .sort((a, b) => (b[1].gainMeters ?? 0) - (a[1].gainMeters ?? 0));
  const rejectedModels = Object.entries(damageCalibration)
    .filter(([, v]) => v.gatePassed === false)
    .sort((a, b) => b[1].trainSamples - a[1].trainSamples);

  const hitAudit = corpus.placeableHitAudit || {};
  const totPl = Object.values(hitAudit).reduce((s, v) => s + v, 0);
  const groundedPct = totPl > 0 ? Math.round((((hitAudit.wall || 0) + (hitAudit.floor || 0)) / totPl) * 100) : 0;

  return (
    <div className="flex flex-col h-full bg-[#0C0F15] overflow-hidden">
      {/* Crisp Editorial 7-Tab Navigation */}
      <div className="grid grid-cols-7 border-b border-white/10 bg-[#0A0D12] text-[10.5px] font-mono font-semibold">
        {(
          [
            ["callouts", "Brief"],
            ["wargame", "Wargame"],
            ["tells", "Bayes"],
            ["route", "Dijkstra"],
            ["setups", "Setups"],
            ["operator", "4D Op"],
            ["backtest", "Proof"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => onTabChange(id)}
            className={`py-3 px-1 text-center transition border-b-2 truncate ${
              tab === id
                ? "border-[#FF4655] text-white bg-white/[0.04]"
                : "border-transparent text-white/45 hover:text-white/80"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {tab === "wargame" && (
          <WargamePanel
            activeTool={wargameTool}
            onSelectTool={onSelectWargameTool}
            counterUtil={counterUtil}
            onRemoveUtil={onRemoveCounterUtil}
            onClearUtil={onClearCounterUtil}
            customWaypoints={customWaypoints}
            onClearWaypoints={onClearCustomWaypoints}
            onAutoOptimize={onAutoOptimizeUtil}
            autoRecs={autoUtilRecs}
            timingDeltaSec={timingDeltaSec}
            onTimingDeltaChange={onTimingDeltaChange}
            targetSite={routeTargetSite}
            availableSites={availableSites}
            onTargetSiteChange={onRouteTargetSiteChange}
            wargameEval={wargameEval}
            stackelberg={stackelberg}
            monteCarlo={monteCarlo}
            onPlaySim5v5={onPlaySim5v5}
            coEvo={coEvo}
            onRunCoEvo={onRunCoEvo}
            onPlayCoEvoSurvivor={onPlayCoEvoSurvivor}
            onOpenReplay={onOpenReplay}
          />
        )}
        {/* ==================== 1. COACH BRIEF ==================== */}
        {tab === "callouts" && (
          <>
            <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 mb-1">
                <span>{isSelfScout ? "SELF-SCOUT VULNERABILITY AUDIT" : "OPPONENT EXPLOIT BRIEF"}</span>
                <span>{mapSection.games}g · {mapSection.defRounds + mapSection.atkRounds} rds</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isSelfScout
                  ? `Auditing ${teamName}'s predictability on ${mapSection.map.toUpperCase()} using official Riot callouts, Empirical Bayes joint tells, and 2.5D Dijkstra route vulnerability.`
                  : `Actionable, out-of-sample verified tendencies for ${teamName} on ${mapSection.map.toUpperCase()}. Every callout cites official pro callouts, Wilson 95% CI, and 1-click 20s 2D replay proof.`}
              </p>
            </div>

            {walkforward && (
              <button
                onClick={() => onTabChange("backtest")}
                className="w-full text-left rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/15 px-3 py-2 transition flex items-center justify-between gap-2 text-[10.5px] font-mono"
              >
                <span className="text-emerald-300 font-bold inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  WALK-FORWARD VERIFIED ({walkforward.unseenFutureGames} unseen maps · ECE {(walkforward.weakSitePrediction.expectedCalibrationError * 100).toFixed(1)}% · {walkforward.placeableHotzonePrecisionAt3.liftVsRandom}× lift)
                </span>
                <span className="text-emerald-200 underline shrink-0">Proof →</span>
              </button>
            )}

            {mapSection.callouts.map((c) => {
              const sampleAudit = auditCalloutSample(c.evidence, mapSection.defRounds + mapSection.atkRounds, 15);
              return (
              <div
                key={c.id}
                onClick={() => onJumpFocus(c.focus)}
                className="group cursor-pointer rounded-lg border border-slate-800/90 hover:border-sky-500/50 bg-slate-900/55 hover:bg-slate-900/90 p-3 transition"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                        c.tag.includes("BAYESIAN")
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/35"
                          : c.severity === "high"
                          ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                          : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {c.tag}
                    </span>
                    {sampleAudit.lowSample && (
                      <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/45 inline-flex items-center gap-1">
                        <AlertTriangle className="w-2.5 h-2.5" /> {sampleAudit.label}
                      </span>
                    )}
                  </div>
                  {c.replayId && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenReplay(c.replayId!);
                      }}
                      className="inline-flex items-center gap-1 text-[10.5px] font-mono text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded transition"
                    >
                      <PlayCircle className="w-3 h-3" /> Verify 20s
                    </button>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-100 group-hover:text-sky-200 mb-1">{c.headline}</div>
                <div className="text-[11px] font-mono text-sky-300/90 mb-2">{c.evidence}</div>
                <div className="text-[11.5px] text-slate-300 bg-slate-950/70 border border-slate-800/80 rounded p-2 leading-snug">
                  <span className="text-emerald-400 font-semibold mr-1">
                    {isSelfScout ? "Self-Scout Prep:" : "IGL Action:"}
                  </span>
                  {isSelfScout
                    ? `Rivals can read this signal: ${c.counter} Disguise or vary anchors to break predictability.`
                    : c.counter}
                </div>
              </div>
              );
            })}
          </>
        )}

        {/* ==================== 2. LIVE MULTI-SIGNAL JOINT BAYESIAN BELIEF ENGINE ==================== */}
        {tab === "tells" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-emerald-300">
                  <Zap className="w-3.5 h-3.5" /> MULTI-SIGNAL JOINT BAYES (0–15s)
                </span>
                {(jointBelief.spottedCount > 0 || jointBelief.absentCount > 0) && (
                  <button
                    onClick={onResetSignalEvidence}
                    className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-300 hover:text-white bg-slate-900 border border-slate-700 px-1.5 py-0.5 rounded"
                  >
                    <RotateCcw className="w-2.5 h-2.5" /> Reset
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-300 leading-snug mb-2">
                Toggle multiple 0–15s defensive cues as <strong className="text-yellow-300">SPOTTED (✓)</strong> or{" "}
                <strong className="text-rose-300">ABSENT (✕)</strong>. Empirical Bayes shrinkage updates live joint posteriors & feeds directly into the Dijkstra Anti-Strat router.
              </p>

              {/* Live Site Posterior Summary Strip */}
              <div className="grid grid-cols-3 gap-1.5">
                {Object.entries(jointBelief.sitePosteriors).map(([sname, sp]) => {
                  const isBest = sname === jointBelief.bestExploitSite;
                  return (
                    <div
                      key={sname}
                      className={`rounded-md p-2 border font-mono ${
                        isBest
                          ? "bg-emerald-500/15 border-emerald-400/60"
                          : "bg-slate-950/70 border-slate-800"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="font-bold text-slate-200">{sname} WEAK</span>
                        <span className={sp.delta >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {sp.delta >= 0 ? "+" : ""}
                          {Math.round(sp.delta * 100)}%
                        </span>
                      </div>
                      <div className={`text-base font-bold ${isBest ? "text-emerald-300" : "text-slate-100"}`}>
                        {Math.round(sp.posterior * 100)}%
                      </div>
                      <div className="relative h-1.5 w-full rounded-full bg-slate-800 overflow-hidden mt-1">
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full ${isBest ? "bg-emerald-400" : "bg-sky-400"}`}
                          style={{ width: `${Math.min(100, Math.round(sp.posterior * 100))}%` }}
                        />
                        <div
                          className="absolute inset-y-0 w-0.5 bg-white"
                          style={{ left: `${Math.min(99, Math.round(sp.prior * 100))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>
                  Evidence: {jointBelief.spottedCount} spotted · {jointBelief.absentCount} absent
                </span>
                <span>ESS ≈ {jointBelief.effectiveSampleSize} rds (α={mapSection.jointBayes?.alpha ?? 5})</span>
              </div>
            </div>

            {/* Interactive 3-State Signal Matrix */}
            {jointSignals.length === 0 ? (
              <div className="text-xs text-slate-400 p-4 text-center border border-slate-800 rounded-lg">
                Need more defense rounds on this map to fit a multi-signal Joint Bayes model.
              </div>
            ) : (
              <div className="space-y-1.5">
                {jointSignals.map((sig) => {
                  const st = signalEvidence[sig.id] || "neutral";
                  return (
                    <div
                      key={sig.id}
                      className={`rounded-lg border p-2.5 transition ${
                        st === "spotted"
                          ? "border-yellow-400/60 bg-yellow-500/10"
                          : st === "absent"
                          ? "border-rose-400/50 bg-rose-500/10"
                          : "border-slate-800 bg-slate-900/55"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {sig.agent} {sig.displayName} <span className="text-sky-300">@ {sig.zone}</span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-400">
                            Base {Math.round(sig.baseRate * 100)}% ({sig.observedRounds} rds) ·{" "}
                            {sig.direction === "STACKS" ? (
                              <span className="text-amber-300">Stacks {sig.topSite} ({sig.singleLift.toFixed(2)}× weak)</span>
                            ) : (
                              <span className="text-emerald-300">Exploit {sig.topSite} ({sig.singleLift.toFixed(2)}×)</span>
                            )}
                          </div>
                        </div>

                        {/* 3-State Evidence Toggle: SPOTTED | OFF | ABSENT */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => onToggleSignalEvidence(sig.id, st === "spotted" ? "neutral" : "spotted")}
                            className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition ${
                              st === "spotted"
                                ? "bg-yellow-400 text-slate-950 border-yellow-300"
                                : "bg-slate-950 text-slate-300 border-slate-700 hover:border-yellow-400/60"
                            }`}
                            title="Mark spotted in 0–15s"
                          >
                            ✓ SPOT
                          </button>
                          <button
                            onClick={() => onToggleSignalEvidence(sig.id, st === "absent" ? "neutral" : "absent")}
                            className={`px-2 py-1 rounded text-[10px] font-mono font-bold border transition ${
                              st === "absent"
                                ? "bg-rose-500 text-white border-rose-400"
                                : "bg-slate-950 text-slate-400 border-slate-700 hover:border-rose-400/60"
                            }`}
                            title="Mark confirmed absent in 0–15s"
                          >
                            ✕ NO
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== 3. 2.5D DIJKSTRA ANTI-STRAT ROUTE PLANNER ==================== */}
        {tab === "route" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-emerald-300">
                  <Route className="w-3.5 h-3.5" /> 2.5D DIJKSTRA ANTI-STRAT ROUTER
                </span>
                <button
                  onClick={onResetRouteStart}
                  className="text-[10px] font-mono text-sky-300 hover:underline"
                >
                  Reset Spawn
                </button>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug mb-2">
                Minimizes empirical ambush exposure across <strong>2.5D Placeables + 4D Op Sightlines + Joint Bayesian Anchors</strong>. Click anywhere on the map to move your Start waypoint.
              </p>

              {/* Target Bomb Site Picker */}
              <div className="flex items-center gap-1">
                {(["auto", ...availableSites] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => onRouteTargetSiteChange(s)}
                    className={`flex-1 py-1 rounded text-[10.5px] font-mono uppercase border transition ${
                      routeTargetSite === s
                        ? "bg-emerald-500/25 border-emerald-400 text-emerald-200 font-bold"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {s === "auto" ? "AUTO BEST" : `SITE ${s}`}
                  </button>
                ))}
              </div>
            </div>

            {routeComparison && (
              <>
                {/* Direct Default vs Optimal Anti-Strat KPI Comparison */}
                <div className="grid grid-cols-3 gap-2 font-mono">
                  <div className="rounded-lg bg-slate-900/70 border border-rose-500/35 p-2">
                    <div className="text-[9.5px] text-rose-300">DEFAULT PATH</div>
                    <div className="text-lg font-bold text-rose-400">
                      {routeComparison.directRoute.compositeScore}
                      <span className="text-[10px] text-slate-500">/100</span>
                    </div>
                    <div className="text-[10px] text-slate-400">{routeComparison.directRoute.distanceMeters}m</div>
                  </div>
                  <div className="rounded-lg bg-slate-900/70 border border-emerald-500/45 p-2">
                    <div className="text-[9.5px] text-emerald-300">DIJKSTRA OPT</div>
                    <div className="text-lg font-bold text-emerald-400">
                      {routeComparison.optimalRoute.compositeScore}
                      <span className="text-[10px] text-slate-500">/100</span>
                    </div>
                    <div className="text-[10px] text-slate-400">{routeComparison.optimalRoute.distanceMeters}m</div>
                  </div>
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 p-2">
                    <div className="text-[9.5px] text-emerald-200">RISK SAVED</div>
                    <div className="text-lg font-bold text-emerald-300">-{routeComparison.riskReductionPct}%</div>
                    <div className="text-[10px] text-emerald-200/80">Site {routeComparison.targetSite}</div>
                  </div>
                </div>

                {/* Live Ambush Risk Curve SVG Sparkline (Direct Red vs Optimal Emerald) */}
                <div className="rounded-lg bg-slate-900/65 border border-slate-800 p-3">
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-sky-300 mb-2">
                    <span>AMBUSH RISK CURVE ALONG ROUTE (0% → 100%)</span>
                    <span className="text-slate-400">Peak {routeComparison.directRoute.peakRisk} vs {routeComparison.optimalRoute.peakRisk}</span>
                  </div>
                  <svg viewBox="0 0 260 76" className="w-full h-20 overflow-visible">
                    <line x1="0" y1="70" x2="260" y2="70" stroke="#1e293b" strokeWidth="1" />
                    <line x1="0" y1="35" x2="260" y2="35" stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
                    {/* Direct Route Risk */}
                    <polyline
                      fill="none"
                      stroke="#fb7185"
                      strokeWidth="2"
                      strokeDasharray="4 3"
                      points={routeComparison.directRoute.riskProfile
                        .map((p) => `${(p.pct / 100) * 260},${70 - (p.risk / 100) * 62}`)
                        .join(" ")}
                    />
                    {/* Optimal Dijkstra Route Risk */}
                    <polyline
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="2.4"
                      points={routeComparison.optimalRoute.riskProfile
                        .map((p) => `${(p.pct / 100) * 260},${70 - (p.risk / 100) * 62}`)
                        .join(" ")}
                    />
                  </svg>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mt-1">
                    <span>Traps {routeComparison.optimalRoute.trapShare}% · Op {routeComparison.optimalRoute.opShare}% · Anchor {routeComparison.optimalRoute.anchorShare}%</span>
                  </div>
                </div>

                {/* All-Site Risk Ranking */}
                <div className="grid grid-cols-3 gap-1.5">
                  {routeComparison.allSiteScores.map((sc) => (
                    <button
                      key={sc.site}
                      onClick={() => onRouteTargetSiteChange(sc.site)}
                      className={`rounded-md p-2 border text-left font-mono text-[10.5px] transition ${
                        sc.site === routeComparison.targetSite
                          ? "bg-emerald-500/15 border-emerald-400/60 text-emerald-200"
                          : "bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700"
                      }`}
                    >
                      <div className="font-bold">Site {sc.site}</div>
                      <div className="text-emerald-400">Opt: {sc.optimalRisk}</div>
                      <div className="text-slate-500 text-[9.5px]">Dir: {sc.directRisk}</div>
                    </button>
                  ))}
                </div>

                {/* Choke Hazards on Default Route + Counter-Utility Shopping List */}
                <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3 space-y-2">
                  <div className="text-[10.5px] font-mono text-rose-300 font-semibold">
                    CHOKE-POINT HAZARDS BYPASSED / ENCOUNTERED
                  </div>
                  {routeComparison.directRoute.hazards.length === 0 ? (
                    <div className="text-[11px] text-emerald-300">No major trap/Op hazards detected along this lane.</div>
                  ) : (
                    routeComparison.directRoute.hazards.map((hz, i) => (
                      <div key={i} className="text-[11px] bg-slate-950/75 rounded p-2 border border-slate-800/80">
                        <div className="flex items-center justify-between font-mono text-[10.5px] mb-0.5">
                          <span className="text-rose-300 font-bold">{hz.callout} · {hz.kind}</span>
                          <span className="text-amber-300">Risk {hz.risk}</span>
                        </div>
                        <div className="text-slate-300">{hz.detail}</div>
                      </div>
                    ))
                  )}
                  <div className="pt-1 border-t border-slate-800">
                    <div className="text-[10.5px] font-mono text-emerald-300 font-semibold mb-1">
                      RECOMMENDED EXECUTE UTILITY KIT
                    </div>
                    <ul className="text-[11px] text-slate-300 space-y-1 list-disc pl-4">
                      {routeComparison.optimalRoute.recommendedCounterUtil.map((rec, i) => (
                        <li key={i}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ==================== 4. DEFENSIVE SETUPS ==================== */}
        {tab === "setups" && (
          <div className="space-y-3">
            <div className="text-[11px] font-mono text-slate-400">
              DEFENSIVE SETUP ARCHETYPES · {mapSection.defRounds} DEF ROUNDS
            </div>
            {mapSection.defensiveSetups.map((s) => {
              const active = (selectedSetupId || mapSection.defensiveSetups[0]?.id) === s.id;
              return (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectSetup(s.id);
                    onJumpFocus({ layer: "setups", setupId: s.id, side: "defender" });
                  }}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    active ? "border-sky-400/70 bg-sky-500/10" : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-bold text-slate-100">{s.label}</span>
                    <span className="text-xs font-mono font-bold text-sky-300">{Math.round(s.frequency * 100)}%</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400 mb-2">
                    <span>{s.rounds}/{s.totalDefRounds} rds</span>
                    <span>·</span>
                    <span className={s.defWinRate >= 0.5 ? "text-emerald-400" : "text-rose-400"}>
                      Def WR {Math.round(s.defWinRate * 100)}% (CI {Math.round(s.defWinCI[0] * 100)}–{Math.round(s.defWinCI[1] * 100)}%)
                    </span>
                  </div>
                  {s.signatureUtility.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-2">
                      {s.signatureUtility.map((su, i) => (
                        <span key={i} className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono">
                          {su.displayName} @ {su.zone} ({Math.round(su.rate * 100)}%)
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-300 bg-slate-950/70 rounded p-2 border border-slate-800/80 mb-2">
                    <ShieldAlert className="w-3 h-3 inline mr-1 text-emerald-400" />
                    {s.counterStrat}
                  </div>
                  {s.replayId && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenReplay(s.replayId!);
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-400 hover:text-emerald-300"
                    >
                      <PlayCircle className="w-3.5 h-3.5" /> Play verified setup round
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ==================== 5. FULL-PRESENCE 4D OPERATOR ==================== */}
        {tab === "operator" && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5">
              {(["operator", "odin", "outlaw"] as const).map((w) => {
                const has = availableWeapons.includes(w);
                return (
                  <button
                    key={w}
                    onClick={() => {
                      onSelectWeapon(w);
                      onJumpFocus({ layer: "operator", weapon: w, side });
                    }}
                    disabled={!has}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-mono uppercase border transition ${
                      selectedWeapon === w
                        ? "bg-rose-500/20 border-rose-400/60 text-rose-200 font-bold"
                        : has
                        ? "bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700"
                        : "bg-slate-950 border-slate-900 text-slate-600 cursor-not-allowed"
                    }`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>

            {!wp ? (
              <div className="text-xs text-slate-400 p-4 text-center border border-slate-800 rounded-lg">
                No {selectedWeapon.toUpperCase()} usage recorded for {teamName} on {side} side of {mapSection.map}.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
                    <div className="text-[10px] font-mono text-slate-400">BUY FREQUENCY</div>
                    <div className="text-lg font-mono font-bold text-slate-100">{Math.round(wp.buyRate * 100)}%</div>
                    <div className="text-[10.5px] font-mono text-slate-400">
                      {wp.buyRounds}/{wp.totalRounds} rds · CI {Math.round(wp.buyCI[0] * 100)}–{Math.round(wp.buyCI[1] * 100)}%
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
                    <div className="text-[10px] font-mono text-slate-400">WIN RATE IMPACT</div>
                    <div className={`text-lg font-mono font-bold ${wp.winRateDelta >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {wp.winRateDelta >= 0 ? "+" : ""}
                      {Math.round(wp.winRateDelta * 100)}%
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-400">
                      {Math.round(wp.winRateWith * 100)}% w/ vs {Math.round(wp.winRateWithout * 100)}% w/o
                    </div>
                  </div>
                </div>

                {wp.fullPresenceCoverage !== undefined && (
                  <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/30 p-2.5 text-[11px] font-mono">
                    <div className="flex items-center justify-between text-emerald-300 font-semibold mb-0.5">
                      <span>ANTI-SURVIVORSHIP FULL-PRESENCE</span>
                      <span>{Math.round(wp.fullPresenceCoverage * 100)}% rds tracked</span>
                    </div>
                    <div className="text-slate-400 text-[10.5px]">
                      Kill/Tag-only caught {Math.round((wp.killOnlyCoverage || 0) * 100)}% · Passive utility-cast holds ({wp.kindCounts?.hold || 0}) + holder deaths ({wp.kindCounts?.death || 0}) expose silent holds.
                    </div>
                  </div>
                )}

                <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-sky-300 mb-2">
                    <Crosshair className="w-3.5 h-3.5" /> PRIMARY HOLDERS & CLOCK PROFILE
                  </div>
                  <div className="space-y-2">
                    {wp.holders.map((h) => (
                      <div key={h.player} className="text-xs border-b border-slate-800/70 pb-2 last:border-0 last:pb-0">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-100">{h.player}</span>
                          <span className="font-mono text-[11px] text-slate-300">
                            {h.buyRounds} {h.buyRounds === 1 ? "buy" : "buys"} · {h.kills} {h.kills === 1 ? "kill" : "kills"}
                            {h.holds ? ` · ${h.holds} holds` : ""}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[10.5px] font-mono">
                          <span className="text-rose-400">0–20s: {h.earlyEvents}</span>
                          <span className="text-sky-400">20–40s: {h.midEvents}</span>
                          <span className="text-amber-400">40s+: {h.lateEvents}</span>
                          <span className="ml-auto text-slate-400">{Math.round(h.aggressiveEarlyPct * 100)}% early</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {wp.zoneTiming.length > 0 && (
                  <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-sky-300 mb-2">
                      <Target className="w-3.5 h-3.5" /> CALLOUT × ROUND-CLOCK HEAT MATRIX
                    </div>
                    <table className="w-full text-[11px] font-mono">
                      <thead>
                        <tr className="text-slate-400 border-b border-slate-800">
                          <th className="text-left pb-1">Callout</th>
                          <th className="text-right pb-1 text-rose-400">0–20s</th>
                          <th className="text-right pb-1 text-sky-400">20–40s</th>
                          <th className="text-right pb-1 text-amber-400">40s+</th>
                        </tr>
                      </thead>
                      <tbody>
                        {wp.zoneTiming.map((z) => (
                          <tr key={z.zone} className="border-b border-slate-800/50 last:border-0">
                            <td className="py-1 text-slate-200">{z.zone}</td>
                            <td className="py-1 text-right text-rose-300">{z["0-20s"]}</td>
                            <td className="py-1 text-right text-sky-300">{z["20-40s"]}</td>
                            <td className="py-1 text-right text-amber-300">{z["40s+"]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
                  <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5" /> WEAPON TRANSFER CHAINS
                    </span>
                    <span className="text-slate-300">{wp.transferCount} detected</span>
                  </div>
                  {wp.transfers.length === 0 ? (
                    <div className="text-[11px] text-slate-400">No mid-round pickup/transfer engagements on this map.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {wp.transfers.slice(0, 5).map((tr, i) => (
                        <div key={i} className="flex items-center justify-between text-[11px] font-mono text-slate-300 bg-slate-950/70 rounded px-2 py-1">
                          <span>
                            {tr.from} → <strong className="text-sky-300">{tr.to}</strong> ({tr.zone}, t={tr.t}s)
                          </span>
                          {tr.replayId && (
                            <button onClick={() => onOpenReplay(tr.replayId!)} className="text-emerald-400 hover:underline ml-2">
                              Play
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ==================== 6. HEAD-TO-HEAD MATCHUP COLLISION SIMULATOR ==================== */}
        {tab === "matchup" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-sky-300 mb-1">
                <Swords className="w-3.5 h-3.5" /> HEAD-TO-HEAD COLLISION ENGINE
              </div>
              <p className="text-[11.5px] text-slate-300 leading-snug">
                Overlaying <strong className="text-rose-300">{matchupAttackerName || "Cloud9"} (ATK)</strong> plant tendencies onto{" "}
                <strong className="text-cyan-300">{matchupDefenderName || teamName} (DEF)</strong> Sentinel placeables & 0–20s Operator cones.
              </p>
            </div>

            {!matchupAttackerSection?.attackProfile || !matchupDefenderSection ? (
              <div className="text-xs text-slate-400 p-4 text-center border border-slate-800 rounded-lg">
                Both teams need recorded rounds on <strong>{mapSection.map.toUpperCase()}</strong> to compute live spatial collisions. Pick a shared map (e.g., Lotus, Haven, Ascent, Split).
              </div>
            ) : (
              <div className="space-y-2.5">
                {Object.entries(matchupAttackerSection.attackProfile.sites).map(([sname, sp]) => {
                  const res = evaluateSiteMatchup(sp, matchupDefenderSection);
                  const cardCls =
                    res.verdict === "killbox"
                      ? "border-rose-500/40 bg-rose-500/5"
                      : res.verdict === "contested"
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-emerald-500/40 bg-emerald-500/5";
                  const badgeCls =
                    res.verdict === "killbox"
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                      : res.verdict === "contested"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30";
                  return (
                    <div key={sname} className={`rounded-lg border p-3 ${cardCls}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-slate-100">{sname} Site Matchup</span>
                        <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${badgeCls}`}>
                          {res.label}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-300 mb-1.5">
                        {matchupAttackerName} plants: {sp.plants}× ({Math.round(sp.share * 100)}% share) · Post-Plant WR{" "}
                        <strong className={sp.winRate >= 0.5 ? "text-emerald-400" : "text-rose-400"}>{Math.round(sp.winRate * 100)}%</strong>
                        {res.opExposureCount > 0 && (
                          <span className="text-rose-300"> · {res.opExposureCount} Op beam{res.opExposureCount > 1 ? "s" : ""}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-300">
                        {res.defTraps.length > 0 ? (
                          <span>
                            <strong>{matchupDefenderName} DEF traps:</strong> {res.defTraps.slice(0, 4).map((t) => t.label).join(" · ")}
                          </span>
                        ) : res.verdict === "exploit" ? (
                          <span className="text-emerald-300">Low DEF trap &amp; Op hazard + ≥50% post-plant WR — prime execute target.</span>
                        ) : (
                          <span className="text-amber-300">Low Sentinel traps, but Op angles / negative post-plant WR require utility clear.</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ==================== 7. CHRONOLOGICAL WALK-FORWARD BACKTEST + PHYSICS GATE ==================== */}
        {tab === "backtest" && (
          <div className="space-y-3">
            {/* Walk-Forward Out-of-Sample Proof Card */}
            {walkforward && (
              <div className="rounded-lg border border-sky-500/35 bg-sky-500/5 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-mono font-bold text-sky-300">
                  <span className="flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5" /> WALK-FORWARD UNSEEN BACKTEST
                  </span>
                  <span className="text-emerald-300">
                    {walkforward.unseenFutureGames} unseen maps
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  Strict chronological 70/30 split across <strong>{walkforward.teamMapSplitsEvaluated}</strong> team-map histories (
                  <strong>{walkforward.unseenFutureDefRounds.toLocaleString()}</strong> unseen future defense rounds, zero leakage).
                </p>

                <div className="grid grid-cols-3 gap-1.5 font-mono">
                  <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
                    <div className="text-[9px] text-slate-400">BRIER SKILL</div>
                    <div className="text-sm font-bold text-emerald-400">
                      +{walkforward.weakSitePrediction.brierSkillScorePct.toFixed(1)}%
                    </div>
                    <div className="text-[9.5px] text-slate-500">
                      {walkforward.weakSitePrediction.empiricalBayesBrier.toFixed(4)} vs {walkforward.weakSitePrediction.naivePriorBrier.toFixed(4)}
                    </div>
                  </div>
                  <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
                    <div className="text-[9px] text-slate-400">PLACEABLE P@3</div>
                    <div className="text-sm font-bold text-cyan-300">
                      {Math.round(walkforward.placeableHotzonePrecisionAt3.precisionAt3 * 100)}%
                    </div>
                    <div className="text-[9.5px] text-emerald-300">
                      {walkforward.placeableHotzonePrecisionAt3.liftVsRandom}× vs rand
                    </div>
                  </div>
                  <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
                    <div className="text-[9px] text-slate-400">OP TOP-2 ZONE</div>
                    <div className="text-sm font-bold text-rose-300">
                      {Math.round(walkforward.operatorZoneTop2Prediction.top2HitRate * 100)}%
                    </div>
                    <div className="text-[9.5px] text-emerald-300">
                      {walkforward.operatorZoneTop2Prediction.liftVsUniform}× vs unif
                    </div>
                  </div>
                </div>

                <div className="text-[10.5px] font-mono text-slate-300 bg-slate-950/70 rounded px-2 py-1.5 border border-slate-800">
                  Weak-Site Top-1 Acc (Unseen):{" "}
                  <strong className="text-emerald-300">
                    {(walkforward.weakSitePrediction.top1ModelAccuracy * 100).toFixed(1)}%
                  </strong>{" "}
                  vs Prior {(walkforward.weakSitePrediction.top1PriorAccuracy * 100).toFixed(1)}% ·{" "}
                  Beats Raw MLE ({walkforward.weakSitePrediction.rawMleBrier.toFixed(4)}) · ECE{" "}
                  <strong>{(walkforward.weakSitePrediction.expectedCalibrationError * 100).toFixed(1)}%</strong>
                </div>

                {/* Calibration Reliability Bars (Predicted vs Actual Unseen!) */}
                {walkforward.weakSitePrediction.calibrationCurve.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono text-slate-400">
                      OUT-OF-SAMPLE CALIBRATION (PREDICTED vs OBSERVED UNSEEN)
                    </div>
                    {walkforward.weakSitePrediction.calibrationCurve.map((b) => (
                      <div key={b.bin} className="flex items-center gap-2 text-[10px] font-mono">
                        <span className="w-12 text-slate-400">{b.bin}</span>
                        <div className="flex-1 relative h-2 rounded bg-slate-800 overflow-hidden">
                          <div
                            className="absolute inset-y-0 left-0 bg-sky-400/80 rounded"
                            style={{ width: `${Math.round(b.observedRate * 100)}%` }}
                          />
                          <div
                            className="absolute inset-y-0 w-0.5 bg-yellow-300"
                            style={{ left: `${Math.round(b.predictedMean * 100)}%` }}
                          />
                        </div>
                        <span className="w-20 text-right text-slate-300">
                          {Math.round(b.predictedMean * 100)}%→{Math.round(b.observedRate * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Shift-Left Physics Gate Summary */}
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between text-[11px] font-mono font-bold text-emerald-300 mb-1">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> SHIFT-LEFT PHYSICS GATE
                </span>
                <span>
                  {passedModels.length} PASS / {rejectedModels.length} REJECTED
                </span>
              </div>
              {totPl > 0 && (
                <div className="text-[10.5px] font-mono text-sky-300 bg-slate-950/70 rounded px-2 py-1.5 border border-slate-800">
                  2.5D Placeables ({totPl.toLocaleString()} casts): <strong>{groundedPct}%</strong> wall/floor grounded ·{" "}
                  <strong>{Math.round(((hitAudit.range_cap || 0) / totPl) * 100)}%</strong> max-range.
                </div>
              )}
            </div>

            <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-300 mb-2">
                <Sparkles className="w-3.5 h-3.5" /> PASSED 3D BALLISTIC MODELS (ACTIVE)
              </div>
              <table className="w-full text-[11px] font-mono">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="text-left pb-1">Ability</th>
                    <th className="text-right pb-1">MAE</th>
                    <th className="text-right pb-1">Base</th>
                    <th className="text-right pb-1">Gain</th>
                  </tr>
                </thead>
                <tbody>
                  {passedModels.map(([ab, info]) => (
                    <tr key={ab} className="border-b border-slate-800/50 last:border-0">
                      <td className="py-1 text-slate-200">{ab}</td>
                      <td className="py-1 text-right text-emerald-400 font-semibold">{info.holdoutMaeMeters.toFixed(2)}m</td>
                      <td className="py-1 text-right text-slate-500">{info.baselineMaeMeters.toFixed(2)}m</td>
                      <td className="py-1 text-right text-emerald-300">+{(info.gainMeters ?? 0).toFixed(2)}m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {rejectedModels.length > 0 && (
              <div className="rounded-lg bg-slate-900/60 border border-amber-500/30 p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-mono text-amber-300 mb-2">
                  <AlertTriangle className="w-3.5 h-3.5" /> REJECTED BY PHYSICS GATE (DOWNGRADED)
                </div>
                <div className="space-y-1.5">
                  {rejectedModels.map(([ab, info]) => (
                    <div key={ab} className="text-[10.5px] font-mono bg-slate-950/70 rounded px-2 py-1.5 border border-slate-800/80">
                      <div className="flex items-center justify-between text-amber-200">
                        <span className="font-semibold">{ab}</span>
                        <span>
                          MAE {info.holdoutMaeMeters.toFixed(2)}m vs {info.baselineMaeMeters.toFixed(2)}m
                        </span>
                      </div>
                      <div className="text-slate-400 text-[10px] mt-0.5">{info.rejectionReason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
