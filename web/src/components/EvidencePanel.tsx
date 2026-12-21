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
} from "lucide-react";
import type {
  CoachCallout,
  CorpusMeta,
  DamageCalibEntry,
  TeamMapSection,
} from "../types";

export type PanelTab = "callouts" | "tells" | "setups" | "operator" | "matchup" | "physics";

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
  selectedTellId: string | null;
  onSelectTell: (id: string) => void;
  matchupAttackerSection?: TeamMapSection | null;
  matchupDefenderSection?: TeamMapSection | null;
  matchupAttackerName?: string;
  matchupDefenderName?: string;
  onJumpFocus: (focus: CoachCallout["focus"]) => void;
  onOpenReplay: (replayId: string) => void;
  damageCalibration: Record<string, DamageCalibEntry>;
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
  selectedTellId,
  onSelectTell,
  matchupAttackerSection,
  matchupDefenderSection,
  matchupAttackerName,
  matchupDefenderName,
  onJumpFocus,
  onOpenReplay,
  damageCalibration,
  corpus,
}) => {
  const wp = mapSection.weapons[side]?.[selectedWeapon] || null;
  const availableWeapons = Object.keys(mapSection.weapons[side] || {});
  const tells = mapSection.bayesianTells?.tells || [];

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
    <div className="flex flex-col h-full rounded-xl border border-slate-800/90 bg-slate-950/75 backdrop-blur-md overflow-hidden">
      {/* 6-Tab Compact War-Room Navigation */}
      <div className="grid grid-cols-6 border-b border-slate-800/90 bg-slate-900/60 text-[10.5px] font-semibold">
        {(
          [
            ["callouts", "Brief"],
            ["tells", "Bayes Tells"],
            ["setups", "Setups"],
            ["operator", "4D Op"],
            ["matchup", "Matchup"],
            ["physics", "Gate"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => onTabChange(id)}
            className={`py-2.5 px-1 text-center transition border-b-2 truncate ${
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
                  ? `Auditing ${teamName}'s predictability on ${mapSection.map.toUpperCase()} — exposing early Bayesian tells, repetitive Sentinel anchors, and 4D Operator timings before opponents anti-strat them.`
                  : `Actionable, causal tendencies for ${teamName} on ${mapSection.map.toUpperCase()}. Every callout cites exact k/n rounds, Wilson 95% CI, and 1-click 20s 2D replay verification.`}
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
                        c.tag.includes("BAYESIAN")
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/35"
                          : c.severity === "high"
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
                      {isSelfScout ? "Self-Scout Prep:" : "IGL Action:"}
                    </span>
                    {isSelfScout
                      ? `Rivals can read this signal: ${c.counter} Disguise or vary anchors to break predictability.`
                      : c.counter}
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {/* ==================== 2. BAYESIAN EARLY-TELL SIMULATOR ==================== */}
        {tab === "tells" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-emerald-300 mb-1">
                <Zap className="w-3.5 h-3.5" /> BAYESIAN EARLY-TELL SIMULATOR (0–15s)
              </div>
              <p className="text-[11.5px] text-slate-300 leading-snug">
                Click any early defensive ability spotted in the first 15 seconds to update exact empirical posteriors{" "}
                <span className="font-mono text-emerald-300">P(Weak/Solo Site | Spotted Util)</span> on the map.
              </p>
            </div>

            {tells.length === 0 ? (
              <div className="text-xs text-slate-400 p-4 text-center border border-slate-800 rounded-lg">
                No statistically discriminative early tells (lift ≥ 1.18×, Δ ≥ +11%) on this sample size.
              </div>
            ) : (
              tells.map((t) => {
                const active = (selectedTellId || tells[0]?.id) === t.id;
                return (
                  <div
                    key={t.id}
                    onClick={() => onSelectTell(t.id)}
                    className={`cursor-pointer rounded-lg border p-3 transition ${
                      active
                        ? "border-emerald-400/70 bg-emerald-500/10"
                        : "border-slate-800 bg-slate-900/55 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-bold text-yellow-300">
                        IF SPOT: {t.agent} {t.displayName} @ {t.zone}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-[10.5px] font-bold">
                        {t.lift.toFixed(2)}× LIFT
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 mb-1.5">
                      → {t.targetWeakSite} Site Weak/Solo: {Math.round(t.prior * 100)}% →{" "}
                      <span className="text-emerald-400">{Math.round(t.posterior * 100)}%</span> ({t.k}/{t.n} rds)
                    </div>
                    {/* Visual Prior -> Posterior Shift Bar */}
                    <div className="relative h-2 w-full rounded-full bg-slate-800 overflow-hidden mb-2">
                      <div
                        className="absolute inset-y-0 left-0 bg-emerald-400/80 rounded-full transition-all"
                        style={{ width: `${Math.min(100, Math.round(t.posterior * 100))}%` }}
                      />
                      <div
                        className="absolute inset-y-0 w-0.5 bg-slate-100"
                        style={{ left: `${Math.min(99, Math.round(t.prior * 100))}%` }}
                        title={`Baseline Prior: ${Math.round(t.prior * 100)}%`}
                      />
                    </div>
                    <div className="text-[10.5px] font-mono text-slate-400 mb-2">
                      95% CI [{Math.round(t.ci[0] * 100)}–{Math.round(t.ci[1] * 100)}%] · Def WR {Math.round(t.defWinRate * 100)}%
                      {t.opPosterior ? ` · Op @ ${t.opPosterior.zone} (${Math.round(t.opPosterior.rate * 100)}%)` : ""}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(t.sitePosteriors).map(([sname, sp]) => (
                          <span
                            key={sname}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                              sname === t.targetWeakSite
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                : "bg-slate-950 text-slate-400 border border-slate-800"
                            }`}
                          >
                            {sname}: {Math.round(sp.posterior * 100)}%
                          </span>
                        ))}
                      </div>
                      {t.replayId && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenReplay(t.replayId!);
                          }}
                          className="inline-flex items-center gap-1 text-[10.5px] font-mono text-emerald-400 hover:text-emerald-300 shrink-0"
                        >
                          <PlayCircle className="w-3.5 h-3.5" /> Proof
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ==================== 3. DEFENSIVE SETUPS ==================== */}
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

        {/* ==================== 4. FULL-PRESENCE 4D OPERATOR ==================== */}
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

                {/* Anti-Survivorship Full-Presence Coverage Banner */}
                {wp.fullPresenceCoverage !== undefined && (
                  <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/30 p-2.5 text-[11px] font-mono">
                    <div className="flex items-center justify-between text-emerald-300 font-semibold mb-0.5">
                      <span>ANTI-SURVIVORSHIP FULL-PRESENCE</span>
                      <span>{Math.round(wp.fullPresenceCoverage * 100)}% rds tracked</span>
                    </div>
                    <div className="text-slate-400 text-[10.5px]">
                      Kill/Tag-only caught {Math.round((wp.killOnlyCoverage || 0) * 100)}% · Adding passive utility-cast holds ({wp.kindCounts?.hold || 0}) + holder deaths ({wp.kindCounts?.death || 0}) eliminates silent-hold blind spots.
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

        {/* ==================== 5. HEAD-TO-HEAD MATCHUP COLLISION SIMULATOR ==================== */}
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
              <>
                <div className="space-y-2.5">
                  {Object.entries(matchupAttackerSection.attackProfile.sites).map(([sname, sp]) => {
                    // Find defender placeable clusters within 22m of this site
                    const defTraps: Array<{ label: string; rate: number }> = [];
                    for (const u of matchupDefenderSection.utility.defender) {
                      if (u.category !== "placeable") continue;
                      for (const cl of u.clusters) {
                        if (Math.hypot(cl.cx - sp.cx, cl.cy - sp.cy) <= 2200 && cl.rate >= 0.12) {
                          defTraps.push({ label: `${u.displayName} (${Math.round(cl.rate * 100)}%)`, rate: cl.rate });
                        }
                      }
                    }
                    const isDanger = defTraps.length >= 2;
                    return (
                      <div
                        key={sname}
                        className={`rounded-lg border p-3 ${
                          isDanger
                            ? "border-rose-500/40 bg-rose-500/5"
                            : "border-emerald-500/40 bg-emerald-500/5"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-slate-100">{sname} Site Matchup</span>
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                              isDanger
                                ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                                : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                            }`}
                          >
                            {isDanger ? `⚠ KILL-BOX (${defTraps.length} TRAPS)` : "✓ EXPLOIT LANE"}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-300 mb-1.5">
                          {matchupAttackerName} plants: {sp.plants}× ({Math.round(sp.share * 100)}% share) · Post-Plant WR{" "}
                          <strong className={sp.winRate >= 0.5 ? "text-emerald-400" : "text-rose-400"}>
                            {Math.round(sp.winRate * 100)}%
                          </strong>
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {defTraps.length > 0 ? (
                            <span>
                              <strong>{matchupDefenderName} DEF traps:</strong>{" "}
                              {defTraps.slice(0, 4).map((t) => t.label).join(" · ")}
                            </span>
                          ) : (
                            <span className="text-emerald-300">
                              No high-frequency DEF Sentinel placeables anchored within 22m — prioritize fast executes or splits here.
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* ==================== 6. SHIFT-LEFT PHYSICS GATE AUDIT ==================== */}
        {tab === "physics" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between text-[11px] font-mono font-bold text-emerald-300 mb-1">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> SHIFT-LEFT PHYSICS GATE
                </span>
                <span>
                  {passedModels.length} PASS / {rejectedModels.length} REJECTED
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-snug mb-2">
                Every pitch-to-distance ballistic model must beat the median baseline by{" "}
                <strong className="text-emerald-300">≥ +0.30m</strong> on an 80/20 holdout split — or it is automatically rejected and downgraded to an honest Aim Corridor.
              </p>
              {totPl > 0 && (
                <div className="text-[10.5px] font-mono text-sky-300 bg-slate-950/70 rounded px-2 py-1.5 border border-slate-800">
                  2.5D Elevation Grid Placeables ({totPl.toLocaleString()} casts):{" "}
                  <strong>{groundedPct}%</strong> wall/floor grounded · only{" "}
                  <strong>{Math.round(((hitAudit.range_cap || 0) / totPl) * 100)}%</strong> range-capped!
                </div>
              )}
            </div>

            {/* PASSED MODELS */}
            <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-emerald-300 mb-2">
                <Sparkles className="w-3.5 h-3.5" /> PASSED BALLISTIC MODELS (ACTIVE)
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

            {/* REJECTED MODELS (TRANSPARENT HONESTY!) */}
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
                          MAE {info.holdoutMaeMeters.toFixed(2)}m vs {info.baselineMaeMeters.toFixed(2)}m (
                          {(info.gainMeters ?? 0) >= 0 ? "+" : ""}
                          {(info.gainMeters ?? 0).toFixed(2)}m)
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
