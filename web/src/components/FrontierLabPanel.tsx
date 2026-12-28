import React, { useMemo } from "react";
import { Cpu, Dna, Radio, ShieldCheck } from "lucide-react";
import type { SignalEvidenceState, TeamIndexEntry, TeamMapSection } from "../types";
import { rankActiveInfoProbes } from "../utils/activeInfoGain";
import { buildMapCfrNashPlaybook } from "../utils/nashCfr";
import { findTacticalDnaTwins } from "../utils/tacticalDna";

interface Props {
  teamId: string;
  teamName: string;
  allTeams: TeamIndexEntry[];
  mapSection: TeamMapSection;
  signalEvidence: Record<string, SignalEvidenceState>;
  onSelectTwinTeam?: (teamId: string) => void;
}

/**
 * VectorScout v8.0 Frontier Lab:
 * 1) Active Information-Theoretic Probe Optimizer (Shannon Mutual Information I(Setup; Probe | E))
 * 2) Exact 500-Iteration CFR+ Unexploitable Mixed-Strategy Nash Playbook + Exploitability Curve
 * 3) Spectral Tactical DNA Twin Transfer for sparse Game Changers / Tier-1 rosters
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
  const cfr = useMemo(() => buildMapCfrNashPlaybook(mapSection), [mapSection]);
  const twins = useMemo(() => findTacticalDnaTwins(teamId, allTeams, 3), [teamId, allTeams]);

  const topProbe = probes[0];
  const maxExp = Math.max(0.05, ...cfr.convergenceCurve.map((pt) => pt.exploitability));

  return (
    <div className="space-y-3">
      {/* 1. ACTIVE SHANNON INFORMATION-GAIN PROBE */}
      <div className="rounded-lg border border-cyan-400/40 bg-cyan-500/[0.06] p-3 space-y-2">
        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold text-cyan-300">
          <span className="inline-flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5" /> ACTIVE INFO-GAIN PROBE (SHANNON MI)
          </span>
          <span className="text-emerald-300">I(Setup; Probe | E)</span>
        </div>
        {topProbe ? (
          <>
            <div className="rounded bg-slate-950/80 border border-cyan-500/30 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white">
                  #1 Probe: {topProbe.zone} ({topProbe.agent} {topProbe.displayName})
                </span>
                <span className="font-mono font-bold text-cyan-300 shrink-0">
                  +{topProbe.infoGainBits.toFixed(3)} bits
                </span>
              </div>
              <div className="text-[10.5px] font-mono text-slate-300">{topProbe.coachPrompt}</div>
              <div className="text-[10px] font-mono text-emerald-300/90">
                Cuts site uncertainty {topProbe.entropyReductionPct}% ({topProbe.currentEntropyBits}b →{" "}
                {topProbe.expectedPostEntropyBits}b)
              </div>
            </div>
            {probes.slice(1, 3).map((p) => (
              <div
                key={p.signalId}
                className="flex items-center justify-between text-[10px] font-mono px-2 py-1 rounded bg-slate-900/70 border border-slate-800 text-slate-300"
              >
                <span className="truncate">
                  {p.zone} · {p.agent} {p.displayName}
                </span>
                <span className="text-cyan-300 font-bold shrink-0 ml-2">+{p.infoGainBits.toFixed(3)}b</span>
              </div>
            ))}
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
      </div>

      {/* 3. SPECTRAL TACTICAL DNA TWIN TRANSFER (SOLVES GC SPARSITY) */}
      <div className="rounded-lg border border-emerald-400/35 bg-emerald-500/[0.05] p-3 space-y-2">
        <div className="flex items-center justify-between text-[10.5px] font-mono font-bold text-emerald-300">
          <span className="inline-flex items-center gap-1.5">
            <Dna className="w-3.5 h-3.5" /> SPECTRAL TACTICAL DNA TWINS ({teamName})
          </span>
          <span className="text-slate-400">42-TEAM EMBEDDING</span>
        </div>
        <div className="space-y-1.5">
          {twins.map((tw) => (
            <div
              key={tw.teamId}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-950/75 border border-slate-800 text-[10.5px] font-mono"
            >
              <div className="min-w-0">
                <div className="text-white font-bold truncate">
                  {tw.name} <span className="text-emerald-300">({tw.similarityPct}% cosine match)</span>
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
        <div className="flex items-center gap-1.5 text-[9.5px] font-mono text-slate-400">
          <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
          Prevents cold-start blindness on low-sample Game Changers rosters via Empirical-Bayes Twin Priors.
        </div>
      </div>
    </div>
  );
};
