import React from "react";
import { X, ShieldAlert, CheckCircle2, ArrowRight, Scale } from "lucide-react";
import type { Bo3VetoPlan } from "../utils/seriesVeto";

interface Props {
  plan: Bo3VetoPlan;
  onSelectMap: (map: string) => void;
  onClose: () => void;
}

export const Bo3VetoDrawer: React.FC<Props> = ({ plan, onSelectMap, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl rounded-xl border border-white/15 bg-[#0A0E16] shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Scale className="w-4 h-4 text-[#00AEFF]" />
            <div>
              <div className="font-display text-lg font-black uppercase tracking-wider text-white">
                Bo3 Series Map Veto Planner · {plan.c9Name} vs {plan.oppName}
              </div>
              <div className="text-[11px] font-mono text-white/50">
                Empirical-Bayes shrunk round WR edge · Automatic LOW SAMPLE abstention (&lt;2 maps)
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-white/65 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Exact 7-Map Side-Choice Backward-Induction SPNE Strip */}
          {plan.spneStatesEvaluated > 0 && (
            <div className="rounded-lg border border-[#00AEFF]/40 bg-[#00AEFF]/[0.07] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
              <div>
                <span className="text-[#7AD6FF] font-bold">
                  EXACT 7-MAP SPNE BO3 WIN PROB: {plan.spneWinProbPct.toFixed(1)}%
                </span>
                <span className="text-white/50 ml-2">
                  ({plan.spneStatesEvaluated} backward-induction states · real VCT DEF/ATK starting-side asymmetry)
                </span>
              </div>
              <div className={plan.spneLiftOverGreedyPct > 0 ? "text-emerald-300 font-bold" : "text-white/60"}>
                {plan.spneLiftOverGreedyPct > 0
                  ? `+${plan.spneLiftOverGreedyPct.toFixed(2)}% vs Greedy Veto (${plan.greedyWinProbPct.toFixed(1)}%)`
                  : `Matches Greedy Floor (${plan.greedyWinProbPct.toFixed(1)}%)`}
              </div>
            </div>
          )}

          {/* 4-Step Recommended Bo3 Veto Sequence */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/35">
              <div className="text-[10px] font-mono text-rose-300 uppercase font-bold">1. C9 BAN</div>
              <div className="font-display text-xl font-black text-white uppercase mt-0.5">
                {plan.recommendedC9Ban?.map ?? "—"}
              </div>
              <div className="text-[10.5px] font-mono text-rose-200/80 mt-0.5">
                Edge {plan.recommendedC9Ban ? `${plan.recommendedC9Ban.edgePct}%` : "—"} · Opp{" "}
                {plan.recommendedC9Ban ? `${Math.round(plan.recommendedC9Ban.oppWinRate * 100)}%` : "—"}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-white/[0.04] border border-white/15">
              <div className="text-[10px] font-mono text-white/55 uppercase font-bold">2. EXP OPP BAN</div>
              <div className="font-display text-xl font-black text-white uppercase mt-0.5">
                {plan.expectedOppBan?.map ?? "—"}
              </div>
              <div className="text-[10.5px] font-mono text-white/55 mt-0.5">
                C9 {plan.expectedOppBan ? `${Math.round(plan.expectedOppBan.c9WinRate * 100)}%` : "—"} ({plan.expectedOppBan?.c9Games ?? 0}g)
              </div>
            </div>

            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40">
              <div className="text-[10px] font-mono text-emerald-300 uppercase font-bold">3. C9 PICK</div>
              <div className="font-display text-xl font-black text-white uppercase mt-0.5">
                {plan.recommendedC9Pick?.map ?? "—"}
              </div>
              <div className="text-[10.5px] font-mono text-emerald-200/85 mt-0.5">
                Edge{" "}
                {plan.recommendedC9Pick
                  ? `${plan.recommendedC9Pick.edgePct >= 0 ? "+" : ""}${plan.recommendedC9Pick.edgePct}%`
                  : "—"}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35">
              <div className="text-[10px] font-mono text-amber-300 uppercase font-bold">4. EXP OPP PICK</div>
              <div className="font-display text-xl font-black text-white uppercase mt-0.5">
                {plan.expectedOppPick?.map ?? "—"}
              </div>
              <div className="text-[10.5px] font-mono text-amber-200/85 mt-0.5">
                Opp {plan.expectedOppPick ? `${Math.round(plan.expectedOppPick.oppWinRate * 100)}%` : "—"} ({plan.expectedOppPick?.oppGames ?? 0}g)
              </div>
            </div>
          </div>

          {/* Full Map Pool Comparison Table */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-white/45">
              ALL ARCHIVED MAPS (CLICK ANY MAP TO JUMP STRAIGHT TO SCOUT BRIEF)
            </div>
            {plan.rows.map((r) => (
              <div
                key={r.map}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 text-xs font-mono transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display text-base font-extrabold uppercase text-white">
                      {r.map}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                        r.edgePct >= 2
                          ? "bg-emerald-500/20 text-emerald-300"
                          : r.edgePct <= -2
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-white/10 text-white/70"
                      }`}
                    >
                      {r.edgePct >= 0 ? "+" : ""}
                      {r.edgePct}% EDGE
                    </span>
                    {r.lowSample ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px]">
                        <ShieldAlert className="w-3 h-3" /> LOW SAMPLE (C9:{r.c9Games}g / Opp:{r.oppGames}g)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] text-white/50">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" /> C9 {Math.round(r.c9WinRate * 100)}% ({r.c9Games}g) vs Opp{" "}
                        {Math.round(r.oppWinRate * 100)}% ({r.oppGames}g)
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-white/55 truncate mt-0.5">
                    Opp Habit: {r.topOppHabit}
                  </div>
                </div>
                <button
                  onClick={() => {
                    onSelectMap(r.map);
                    onClose();
                  }}
                  disabled={r.oppGames === 0}
                  className="px-2.5 py-1 rounded bg-[#00AEFF]/15 hover:bg-[#00AEFF]/25 border border-[#00AEFF]/40 text-[#7AD6FF] text-[10.5px] font-bold inline-flex items-center gap-1 disabled:opacity-30 shrink-0 transition"
                >
                  Scout <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
