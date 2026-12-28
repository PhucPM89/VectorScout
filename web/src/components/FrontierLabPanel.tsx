import React, { useMemo } from "react";
import { Cpu, Dna, Radio, ShieldCheck } from "lucide-react";
import type { SignalEvidenceState, TeamIndexEntry, TeamMapSection } from "../types";
import { rankActiveInfoProbes, rankTwoStepProbePairs, solveAdaptiveTwoStepPolicy } from "../utils/activeInfoGain";
import { buildMapCfrNashPlaybook } from "../utils/nashCfr";
import { estimateHierarchicalDefPrior, findTacticalDnaTwins } from "../utils/tacticalDna";
import { TacticalDnaScatter } from "./TacticalDnaScatter";

interface Props {
  teamId: string;
  teamName: string;
  allTeams: TeamIndexEntry[];
  mapSection: TeamMapSection;
  signalEvidence: Record<string, SignalEvidenceState>;
  onSelectTwinTeam?: (teamId: string) => void;
}

/**
 * VectorScout v9.0 Frontier Lab:
 * 1) Exact Decision-Theoretic EVSI + Shannon Mutual Information Probe Optimizer
 * 2) Exact 500-Iteration CFR+ Unexploitable Mixed-Strategy Nash Playbook + Exploitability Curve
 * 3) Real 8D Behavioral Tactical DNA Twins + Interactive 2D PCA Landscape (42 VCT + GC Teams)
 */
export const FrontierLabPanel: React.FC<Props> = ({
  teamId,
  teamName,
  allTeams,
  mapSection,
  signalEvidence,
  onSelectTwinTeam,
}) => {
  const probes = useMemo(
    () => rankActiveInfoProbes(mapSection.jointBayes, signalEvidence),
    [mapSection.jointBayes, signalEvidence]
  );
  const jointPairs = useMemo(
    () => rankTwoStepProbePairs(mapSection.jointBayes, signalEvidence, 2),
    [mapSection.jointBayes, signalEvidence]
  );
  const adaptivePolicy = useMemo(
    () => solveAdaptiveTwoStepPolicy(mapSection.jointBayes, signalEvidence),
    [mapSection.jointBayes, signalEvidence]
  );
  const cfr = useMemo(() => buildMapCfrNashPlaybook(mapSection), [mapSection]);
  const twins = useMemo(() => findTacticalDnaTwins(teamId, allTeams, 3), [teamId, allTeams]);
  const hierPrior = useMemo(
    () => estimateHierarchicalDefPrior(teamId, allTeams, mapSection.defWinRate || 0.5),
    [teamId, allTeams, mapSection.defWinRate]
  );

  const topProbe = probes[0];
  const maxExp = Math.max(0.05, ...cfr.convergenceCurve.map((pt) => pt.exploitability));

  return (
    <div className="space-y-3">
      {/* 1. EXACT DECISION-THEORETIC EVSI + SHANNON MI PROBE */}
      <div className="rounded-lg border border-cyan-400/40 bg-cyan-500/[0.06] p-3 space-y-2">
        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold text-cyan-300">
          <span className="inline-flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5" /> ACTIVE PROBE VALUE (EVSI + SHANNON MI)
          </span>
          <span className="text-emerald-300">DECISION VALUE</span>
        </div>
        {topProbe ? (
          <>
            <div className="rounded bg-slate-950/80 border border-cyan-500/30 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white inline-flex items-center gap-1.5 flex-wrap">
                  <span>
                    #1 Probe: {topProbe.zone} ({topProbe.agent} {topProbe.displayName})
                  </span>
                  {topProbe.flipsDecision && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/60 text-emerald-200 text-[9px] font-mono">
                      DECISION FLIP
                    </span>
                  )}
                </span>
                <span className="font-mono font-bold text-cyan-300 shrink-0">
                  +{topProbe.evsiWinRatePct.toFixed(1)}% EVSI
                </span>
              </div>
              <div className="text-[10.5px] font-mono text-slate-300">{topProbe.coachPrompt}</div>
              <div className="text-[10px] font-mono text-emerald-300/90">
                MI +{topProbe.infoGainBits.toFixed(3)}b · Entropy {topProbe.currentEntropyBits}b →{" "}
                {topProbe.expectedPostEntropyBits}b (-{topProbe.entropyReductionPct}%)
              </div>
            </div>
            {probes.slice(1, 3).map((p) => (
              <div
                key={p.signalId}
                className="flex items-center justify-between text-[10px] font-mono px-2 py-1 rounded bg-slate-900/70 border border-slate-800 text-slate-300"
              >
                <span className="truncate">
                  {p.zone} · {p.agent} {p.displayName} {p.flipsDecision ? "(FLIP)" : ""}
                </span>
                <span className="text-cyan-300 font-bold shrink-0 ml-2">
                  +{p.evsiWinRatePct.toFixed(1)}% EVSI
                </span>
              </div>
            ))}
            {adaptivePolicy ? (
              <div className="px-2.5 py-1.5 rounded bg-cyan-950/50 border border-cyan-400/35 text-[10px] font-mono space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-cyan-100 font-bold truncate">
                    Adaptive 2-Step Policy Tree (Bellman VOI)
                  </span>
                  <span className="text-emerald-300 font-bold shrink-0">
                    +{adaptivePolicy.adaptiveEvsiPct.toFixed(2)}% EVSI
                  </span>
                </div>
                <div className="text-[9.5px] text-slate-300">{adaptivePolicy.policySummary}</div>
              </div>
            ) : (
              jointPairs[0] && (
                <div className="px-2.5 py-1.5 rounded bg-cyan-950/50 border border-cyan-400/35 text-[10px] font-mono flex items-center justify-between gap-2">
                  <span className="text-cyan-100 truncate">
                    <strong>2-Probe Combo:</strong> {jointPairs[0].zonesLabel}
                  </span>
                  <span className="text-emerald-300 font-bold shrink-0">
                    +{jointPairs[0].jointInfoGainBits.toFixed(3)}b (+{jointPairs[0].jointEvsiPct.toFixed(2)}% EVSI)
                  </span>
                </div>
              )
            )}
          </>
        ) : (
          <div className="text-[11px] font-mono text-slate-400">
            No unobserved Joint Bayes probes remaining on this map.
          </div>
        )}
      </div>

      {/* 2. EXACT 500-ITER CFR+ UNEXPLOITABLE NASH PLAYBOOK */}
      <div className="rounded-lg border border-violet-400/40 bg-violet-500/[0.06] p-3 space-y-2.5">
        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold text-violet-300">
          <span className="inline-flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5" /> CFR+ UNEXPLOITABLE NASH MIX ({cfr.iterations} ITERS)
          </span>
          <span className="text-emerald-300">ε = {cfr.exploitability.toFixed(4)}</span>
        </div>

        <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
          <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
            <div className="text-[9px] text-slate-400">GUARANTEED NASH FLOOR</div>
            <div className="text-base font-black text-emerald-400">{cfr.nashWinRatePct}%</div>
            <div className="text-[9.5px] text-slate-400">vs Pure Floor {cfr.pureMinimaxFloorPct}%</div>
          </div>
          <div className="rounded bg-slate-950/80 border border-slate-800 p-2">
            <div className="text-[9px] text-slate-400 mb-1">EXPLOITABILITY ε → 0</div>
            <svg viewBox="0 0 120 32" className="w-full h-7 overflow-visible">
              <polyline
                fill="none"
                stroke="#a78bfa"
                strokeWidth="2"
                points={cfr.convergenceCurve
                  .map(
                    (pt, i) =>
                      `${(i / Math.max(1, cfr.convergenceCurve.length - 1)) * 120},${
                        30 - (pt.exploitability / maxExp) * 26
                      }`
                  )
                  .join(" ")}
              />
            </svg>
          </div>
        </div>

        <div className="space-y-1.5">
          {cfr.attackerMix.map((a) => (
            <div key={a.label} className="space-y-0.5 text-[10.5px] font-mono">
              <div className="flex items-center justify-between">
                <span className="text-slate-100 font-semibold">{a.label}</span>
                <span className="text-violet-300 font-bold">
                  {Math.round(a.prob * 100)}% mix · EV {Math.round(a.expectedWinRate * 100)}%
                </span>
              </div>
              <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                <div className="h-full bg-violet-400 rounded" style={{ width: `${Math.round(a.prob * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="text-[9px] font-mono text-slate-400">
          Payoff model: {cfr.payoffModel}
        </div>
      </div>

      {/* 3. 8D BEHAVIORAL TACTICAL DNA + 2D PCA LANDSCAPE */}
      <div className="rounded-lg border border-emerald-400/35 bg-emerald-500/[0.05] p-3 space-y-2">
        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold text-emerald-300">
          <span className="inline-flex items-center gap-1.5">
            <Dna className="w-3.5 h-3.5" /> 8D BEHAVIORAL DNA TWINS ({teamName})
          </span>
          <span className="text-slate-400">PCA + COSINE-L2</span>
        </div>

        <TacticalDnaScatter
          activeTeamId={teamId}
          allTeams={allTeams}
          twins={twins}
          onSelectTeam={onSelectTwinTeam}
        />

        <div className="space-y-1.5">
          {twins.map((tw) => (
            <div
              key={tw.teamId}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-950/75 border border-slate-800 text-[10.5px] font-mono"
            >
              <div className="min-w-0">
                <div className="text-white font-bold truncate">
                  {tw.name} <span className="text-emerald-300">({tw.similarityPct}% behavioral match)</span>
                </div>
                <div className="text-[9.5px] text-slate-400 truncate">
                  {tw.circuit} · {tw.transferNote}
                </div>
              </div>
              {onSelectTwinTeam && (
                <button
                  onClick={() => onSelectTwinTeam(tw.teamId)}
                  className="shrink-0 px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/45 text-emerald-200 font-bold text-[9.5px]"
                >
                  Scout →
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="rounded bg-slate-950/75 border border-emerald-500/25 px-2.5 py-1.5 font-mono text-[9.5px] text-slate-300 flex items-center justify-between gap-2">
          <span>
            CV Hierarchical DEF Prior:{" "}
            <strong className="text-emerald-300">{Math.round(hierPrior.predictedDefWinRate * 100)}%</strong>{" "}
            (Own EB {Math.round(hierPrior.ownShrunkPrior * 100)}% + Twin {Math.round(hierPrior.dnaTwinPrior * 100)}%)
          </span>
          <span className="text-slate-400 shrink-0">-20.3% LOMO MSE</span>
        </div>
        <div className="flex items-center gap-1.5 text-[9.5px] font-mono text-slate-400">
          <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
          {hierPrior.cvProofNote}
        </div>
      </div>
    </div>
  );
};
