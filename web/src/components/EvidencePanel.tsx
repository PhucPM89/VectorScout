import React, { useState } from "react";
import {
  Crosshair,
  PlayCircle,
  ShieldAlert,
  Sparkles,
  ArrowRightLeft,
  CheckCircle2,
  Target,
} from "lucide-react";
import type {
  ActiveLayer,
  CoachCallout,
  DamageCalibEntry,
  TeamMapSection,
} from "../types";

interface Props {
  teamName: string;
  isSelfScout: boolean;
  mapSection: TeamMapSection;
  side: "defender" | "attacker";
  selectedWeapon: string;
  onSelectWeapon: (w: string) => void;
  selectedSetupId: string | null;
  onSelectSetup: (id: string) => void;
  onJumpFocus: (focus: CoachCallout["focus"]) => void;
  onOpenReplay: (replayId: string) => void;
  damageCalibration: Record<string, DamageCalibEntry>;
}

export const EvidencePanel: React.FC<Props> = ({
  teamName,
  isSelfScout,
  mapSection,
  side,
  selectedWeapon,
  onSelectWeapon,
  selectedSetupId,
  onSelectSetup,
  onJumpFocus,
  onOpenReplay,
  damageCalibration,
}) => {
  const [tab, setTab] = useState<"callouts" | "operator" | "setups" | "physics">("callouts");
  const wp = mapSection.weapons[side]?.[selectedWeapon] || null;
  const availableWeapons = Object.keys(mapSection.weapons[side] || {});

  return (
    <div className="flex flex-col h-full rounded-xl border border-slate-800/90 bg-slate-950/75 backdrop-blur-md overflow-hidden">
      {/* Panel Header Tabs (auto-sync canvas layer on Setups / 4D Op click) */}
      <div className="grid grid-cols-4 border-b border-slate-800/90 bg-slate-900/50 text-[11px] font-semibold">
        {(
          [
            ["callouts", "Coach Brief"],
            ["setups", "Setups"],
            ["operator", "4D Op/Odin"],
            ["physics", "Model MAE"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setTab(id);
              if (id === "setups") {
                onJumpFocus({ layer: "setups", setupId: selectedSetupId || mapSection.defensiveSetups[0]?.id, side: "defender" });
              } else if (id === "operator") {
                onJumpFocus({ layer: "operator", weapon: selectedWeapon, side });
              }
            }}
            className={`py-2.5 px-2 text-center transition border-b-2 ${
              tab === id
                ? "border-sky-400 text-sky-300 bg-sky-500/10"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {tab === "callouts" && (
          <>
            <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 mb-1">
                <span>{isSelfScout ? "SELF-SCOUT VULNERABILITY AUDIT" : "OPPONENT EXPLOIT BRIEF"}</span>
                <span>{mapSection.games} games · {mapSection.defRounds + mapSection.atkRounds} rds</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isSelfScout
                  ? `Auditing ${teamName}'s own predictability on ${mapSection.map.toUpperCase()} so staff can disguise repetitive Sentinel setups and early Operator timings before opponents anti-strat them.`
                  : `Actionable, statistically grounded tendencies for ${teamName} on ${mapSection.map.toUpperCase()}. Every claim cites exact k/n rounds, 95% Wilson CI, and 1-click 2D replay verification.`}
              </p>
            </div>

            {mapSection.callouts.length === 0 ? (
              <div className="text-xs text-slate-400 p-4 text-center border border-slate-800 rounded-lg">
                Limited round sample on this map — switch to a higher-sample map or inspect raw layers.
              </div>
            ) : (
              mapSection.callouts.map((c) => (
                <div
                  key={c.id}
                  onClick={() => onJumpFocus(c.focus)}
                  className="group cursor-pointer rounded-lg border border-slate-800/90 hover:border-sky-500/50 bg-slate-900/55 hover:bg-slate-900/90 p-3 transition"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                        c.severity === "high"
                          ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                          : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {c.tag}
                    </span>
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
                  <div className="text-xs font-semibold text-slate-100 group-hover:text-sky-200 mb-1">
                    {c.headline}
                  </div>
                  <div className="text-[11px] font-mono text-sky-300/90 mb-2">{c.evidence}</div>
                  <div className="text-[11.5px] text-slate-300 bg-slate-950/70 border border-slate-800/80 rounded p-2 leading-snug">
                    <span className="text-emerald-400 font-semibold mr-1">
                      {isSelfScout ? "Self-Scout Prep:" : "Counter:"}
                    </span>
                    {isSelfScout
                      ? `Rivals can exploit this tendency: ${c.counter} Mix alternate anchors/timings to break predictability.`
                      : c.counter}
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {tab === "setups" && (
          <div className="space-y-3">
            <div className="text-[11px] font-mono text-slate-400">
              DEFENSIVE SETUP ARCHETYPES · {mapSection.defRounds} DEF ROUNDS
            </div>
            {mapSection.defensiveSetups.length === 0 ? (
              <div className="text-xs text-slate-400 p-4 text-center border border-slate-800 rounded-lg">
                Need at least 4 defense rounds on this map to cluster defensive archetypes.
              </div>
            ) : (
              mapSection.defensiveSetups.map((s) => {
                const active = (selectedSetupId || mapSection.defensiveSetups[0]?.id) === s.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      onSelectSetup(s.id);
                      onJumpFocus({ layer: "setups", setupId: s.id, side: "defender" });
                    }}
                    className={`cursor-pointer rounded-lg border p-3 transition ${
                      active
                        ? "border-sky-400/70 bg-sky-500/10"
                        : "border-slate-800 bg-slate-900/50 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-slate-100">{s.label}</span>
                      <span className="text-xs font-mono font-bold text-sky-300">
                        {Math.round(s.frequency * 100)}%
                      </span>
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
                          <span
                            key={i}
                            className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono"
                          >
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
              })
            )}
          </div>
        )}

        {tab === "operator" && (
          <div className="space-y-3">
            {/* Weapon sub-selector */}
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
                {/* Top KPI Grid */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
                    <div className="text-[10px] font-mono text-slate-400">BUY FREQUENCY</div>
                    <div className="text-lg font-mono font-bold text-slate-100">
                      {Math.round(wp.buyRate * 100)}%
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-400">
                      {wp.buyRounds}/{wp.totalRounds} rds · CI {Math.round(wp.buyCI[0] * 100)}–{Math.round(wp.buyCI[1] * 100)}%
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/70 border border-slate-800 p-2.5">
                    <div className="text-[10px] font-mono text-slate-400">WIN RATE IMPACT</div>
                    <div
                      className={`text-lg font-mono font-bold ${
                        wp.winRateDelta >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {wp.winRateDelta >= 0 ? "+" : ""}
                      {Math.round(wp.winRateDelta * 100)}%
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-400">
                      {Math.round(wp.winRateWith * 100)}% w/ vs {Math.round(wp.winRateWithout * 100)}% w/o
                    </div>
                  </div>
                </div>

                {/* Primary Holders & 0-20s Aggression Index */}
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
                            {h.buyRounds} {h.buyRounds === 1 ? "buy" : "buys"} · {h.kills}{" "}
                            {h.kills === 1 ? "kill" : "kills"}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[10.5px] font-mono">
                          <span className="text-rose-400">0–20s: {h.earlyEvents}</span>
                          <span className="text-sky-400">20–40s: {h.midEvents}</span>
                          <span className="text-amber-400">40s+: {h.lateEvents}</span>
                          <span className="ml-auto text-slate-400">
                            {Math.round(h.aggressiveEarlyPct * 100)}% early
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4D Zone x Round-Clock Matrix */}
                {wp.zoneTiming.length > 0 && (
                  <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-sky-300 mb-2">
                      <Target className="w-3.5 h-3.5" /> ZONE × ROUND-CLOCK HEAT MATRIX
                    </div>
                    <table className="w-full text-[11px] font-mono">
                      <thead>
                        <tr className="text-slate-400 border-b border-slate-800">
                          <th className="text-left pb-1">Zone</th>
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

                {/* Mid-Round Weapon Transfer Chains */}
                <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
                  <div className="flex items-center justify-between text-[11px] font-mono text-sky-300 mb-1.5">
                    <span className="flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5" /> WEAPON TRANSFER CHAINS
                    </span>
                    <span className="text-slate-300">{wp.transferCount} detected</span>
                  </div>
                  {wp.transfers.length === 0 ? (
                    <div className="text-[11px] text-slate-400">
                      No mid-round pickup/transfer engagements recorded on this map.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {wp.transfers.slice(0, 5).map((tr, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between text-[11px] font-mono text-slate-300 bg-slate-950/70 rounded px-2 py-1"
                        >
                          <span>
                            {tr.from} → <strong className="text-sky-300">{tr.to}</strong> ({tr.zone}, t={tr.t}s)
                          </span>
                          {tr.replayId && (
                            <button
                              onClick={() => onOpenReplay(tr.replayId!)}
                              className="text-emerald-400 hover:underline ml-2"
                            >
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

        {tab === "physics" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-emerald-300 mb-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> SCIENTIFIC INTEGRITY & ANTI-HALLUCINATION
              </div>
              <ul className="text-[11.5px] text-slate-300 space-y-1.5 list-disc pl-4 leading-snug">
                <li>
                  <strong>Placeable Utility (Cypher/KJ/Vyse/Chamber):</strong> 3D aim ray projected onto empirical walkable/wall-boundary grids built from millions of real pro coordinates — clamped to authentic ability placement range.
                </li>
                <li>
                  <strong>Recon / Smokes / Flashes:</strong> Rendered strictly as observed cast origin + 2D aim corridor cone. We <em>never</em> fabricate ballistic landing coords without damage telemetry.
                </li>
                <li>
                  <strong>Damaging Utility (Mollies/Nades/Bolts):</strong> Pitch-angle ridge regressor calibrated on GRID <code className="text-sky-300">player-damaged-player</code> pairs with strict 80/20 holdout MAE below.
                </li>
                <li>
                  <strong>GRID Hygiene:</strong> <code className="text-sky-300">session_valid=True</code>, rollback (<code className="text-sky-300">!</code>) exclusion, and <code className="text-sky-300">gap_exceeded</code> nearest-frame selection enforced across all series.
                </li>
              </ul>
            </div>

            <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-sky-300 mb-2">
                <Sparkles className="w-3.5 h-3.5" /> 80/20 HOLDOUT SPATIAL MAE (METERS)
              </div>
              <table className="w-full text-[11px] font-mono">
                <thead>
                  <tr className="text-slate-400 border-b border-slate-800">
                    <th className="text-left pb-1">Ability</th>
                    <th className="text-right pb-1">Pairs</th>
                    <th className="text-right pb-1">Holdout MAE</th>
                    <th className="text-right pb-1">Baseline</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(damageCalibration)
                    .sort((a, b) => b[1].trainSamples - a[1].trainSamples)
                    .map(([ab, info]) => (
                      <tr key={ab} className="border-b border-slate-800/50 last:border-0">
                        <td className="py-1 text-slate-200">{ab}</td>
                        <td className="py-1 text-right text-slate-400">
                          {info.trainSamples + info.holdoutSamples}
                        </td>
                        <td className="py-1 text-right text-emerald-400 font-semibold">
                          {info.holdoutMaeMeters.toFixed(2)}m
                        </td>
                        <td className="py-1 text-right text-slate-500">
                          {info.baselineMaeMeters.toFixed(2)}m
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
