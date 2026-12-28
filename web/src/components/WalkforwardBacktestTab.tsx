import React from "react";
import { AlertTriangle, BarChart3, CheckCircle2, Sparkles } from "lucide-react";
import type { DamageCalibEntry, WalkforwardReport } from "../types";

interface Props {
  walkforward?: WalkforwardReport;
  passedModels: Array<[string, DamageCalibEntry]>;
  rejectedModels: Array<[string, DamageCalibEntry]>;
  totPl: number;
  groundedPct: number;
  hitAudit: Record<string, number>;
}

export const WalkforwardBacktestTab: React.FC<Props> = ({
  walkforward,
  passedModels,
  rejectedModels,
  totPl,
  groundedPct,
  hitAudit,
}) => (
  <div className="space-y-3">
    {walkforward && (
      <div className="rounded-lg border border-sky-500/35 bg-sky-500/5 p-3 space-y-2.5">
        <div className="flex items-center justify-between text-[11px] font-mono font-bold text-sky-300">
          <span className="flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" /> WALK-FORWARD UNSEEN BACKTEST
          </span>
          <span className="text-emerald-300">{walkforward.unseenFutureGames} unseen maps</span>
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
              {walkforward.weakSitePrediction.empiricalBayesBrier.toFixed(4)} vs{" "}
              {walkforward.weakSitePrediction.naivePriorBrier.toFixed(4)}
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
          vs Prior {(walkforward.weakSitePrediction.top1PriorAccuracy * 100).toFixed(1)}% · Beats Raw MLE (
          {walkforward.weakSitePrediction.rawMleBrier.toFixed(4)}) · ECE{" "}
          <strong>{(walkforward.weakSitePrediction.expectedCalibrationError * 100).toFixed(1)}%</strong>
        </div>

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
);
