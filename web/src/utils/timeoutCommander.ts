import type { MapData, TeamMapSection } from "../types";
import type { JointBeliefResult } from "./jointBayes";
import type { OptimizedUtilityRecommendation, StackelbergPlaybookResult } from "./stackelberg";
import type { WargameEvaluation } from "./wargame";

export type EnemyEconomy = "full" | "force" | "eco";
export type PersistenceTier = "LOCKED_META" | "PATCH_SHIFTING" | "LOW_N_VOLATILE";

export interface PersistenceRead {
  id: string;
  label: string;
  allRate: number;
  recentRate: number | null;
  driftDelta: number;
  sampleN: number;
  tier: PersistenceTier;
  verdict: string;
}

export interface TimeoutStep {
  clockSec: number;
  clockLabel: string;
  role: "CLEAR" | "SMOKE" | "RECON" | "EXECUTE";
  action: string;
  callout: string;
  detail: string;
}

export interface StageTimeoutCard {
  teamName: string;
  mapName: string;
  enemyEconomy: EnemyEconomy;
  scoreline: string;
  opThreatPct: number;
  opThreatNote: string;
  recommendedSite: string;
  backupSite: string;
  headlineCall: string;
  steps: TimeoutStep[];
  spokenScript: string;
  persistenceReads: PersistenceRead[];
  expectedRiskDrop: number;
  minimaxFloorPct: number;
  regretSavedPct: number;
}

/**
 * Classifies whether a scouting habit is likely to persist in the next match
 * using real cross-patch drift (`recentRate` vs `allRate`) and sample size N.
 */
export function auditHabitPersistence(
  allRate: number,
  recentRate: number | undefined,
  driftDelta: number | undefined,
  sampleN: number
): { tier: PersistenceTier; verdict: string } {
  const drift = Math.abs(driftDelta ?? 0);
  if (sampleN < 12) {
    return { tier: "LOW_N_VOLATILE", verdict: `Low sample (${sampleN} rds) — verify live before committing` };
  }
  if (recentRate !== undefined && drift >= 0.12) {
    const dir = (driftDelta ?? 0) > 0 ? "trending UP" : "fading DOWN";
    return {
      tier: "PATCH_SHIFTING",
      verdict: `Recent patch shift (${(drift * 100).toFixed(0)}pp ${dir}) — weight latest games`,
    };
  }
  return {
    tier: "LOCKED_META",
    verdict: `Stable across patches (${sampleN} rds) — high next-match persistence`,
  };
}

/**
 * Synthesizes a 60-Second Stage Tactical Timeout Call-Card conditioned on live
 * Enemy Economy (Full / Force / Eco), Joint Bayes 0-15s cues, 2.5D Wargame Counter-Util,
 * and OMWU Stackelberg-Nash Equilibrium.
 */
export function buildStageTimeoutCard(
  teamName: string,
  mapData: MapData,
  mapSection: TeamMapSection,
  enemyEconomy: EnemyEconomy,
  scoreline: string,
  jointBelief: JointBeliefResult,
  wargameEval: WargameEvaluation | null,
  stackelberg: StackelbergPlaybookResult | null,
  autoRecs: OptimizedUtilityRecommendation[]
): StageTimeoutCard {
  const defOp = mapSection.weapons.defender?.operator;
  const defOutlaw = mapSection.weapons.defender?.outlaw;
  const baseOpRate = defOp?.buyRate ?? 0;
  const outlawRate = defOutlaw?.buyRate ?? 0;

  let opThreatPct = Math.round(baseOpRate * 100);
  let opThreatNote = defOp
    ? `Full-buy 4D Op active (${opThreatPct}% buy rate · ${Math.round((defOp.fullPresenceCoverage ?? 0) * 100)}% presence tracked).`
    : "No defender Operator presence recorded on this map.";

  if (enemyEconomy === "force") {
    const combined = Math.min(0.85, baseOpRate * 0.35 + outlawRate * 0.85);
    opThreatPct = Math.round(combined * 100);
    opThreatNote = `Force-buy glass-cannon / Outlaw window (${opThreatPct}% sniper hazard) — avoid dry solo peeks.`;
  } else if (enemyEconomy === "eco") {
    opThreatPct = 0;
    opThreatNote = "Enemy on Eco (0% Op) — expect heavy 3-man close-range stack; probe with Recon before committing.";
  }

  // Pick primary & backup target site from Joint Bayes -> Stackelberg -> Dijkstra
  const sortedStack = stackelberg ? [...stackelberg.attackStrategies].sort((a, b) => b.mixedWeight - a.mixedWeight) : [];
  const recommendedSite =
    (jointBelief.spottedCount > 0 || jointBelief.absentCount > 0 ? jointBelief.bestExploitSite : null) ||
    sortedStack[0]?.site ||
    wargameEval?.counterfactualRoute.targetSite ||
    Object.keys(mapData.landmarks.sites)[0] ||
    "A";

  const allSites = Object.keys(mapData.landmarks.sites).sort();
  const backupSite =
    sortedStack.find((s) => s.site !== recommendedSite)?.site ||
    allSites.find((s) => s !== recommendedSite) ||
    recommendedSite;

  // Build 3-step timed IGL callout sequence
  const steps: TimeoutStep[] = [];
  const clearRec = autoRecs.find((r) => r.item.kind === "clear");
  const smokeRec = autoRecs.find((r) => r.item.kind === "smoke");
  const reconRec = autoRecs.find((r) => r.item.kind === "recon");

  if (enemyEconomy === "eco") {
    steps.push({
      clockSec: 3,
      clockLabel: "0:03",
      role: "RECON",
      action: `Probe ${reconRec?.item.callout || `${recommendedSite} Main`} for Eco Stack`,
      callout: reconRec?.item.callout || `${recommendedSite} Main`,
      detail: "Confirm 3-man stack location before crossing choke; pivot instantly if stacked.",
    });
  } else if (clearRec) {
    steps.push({
      clockSec: 4,
      clockLabel: "0:04",
      role: "CLEAR",
      action: clearRec.reason,
      callout: clearRec.item.callout,
      detail: `Cuts direct choke ambush risk by -${clearRec.marginalRiskDrop} pts.`,
    });
  }

  if (enemyEconomy !== "eco" && smokeRec) {
    steps.push({
      clockSec: 8,
      clockLabel: "0:08",
      role: "SMOKE",
      action: smokeRec.reason,
      callout: smokeRec.item.callout,
      detail: `Severs 4D Operator LOS corridor (-${smokeRec.marginalRiskDrop} pts risk).`,
    });
  } else if (reconRec && steps.length < 2) {
    steps.push({
      clockSec: 8,
      clockLabel: "0:08",
      role: "RECON",
      action: reconRec.reason,
      callout: reconRec.item.callout,
      detail: "Exposes default Setup Alpha anchor before final hit.",
    });
  }

  const bestMixPct = Math.round((sortedStack[0]?.mixedWeight ?? 0.5) * 100);
  steps.push({
    clockSec: 14,
    clockLabel: "0:14",
    role: "EXECUTE",
    action: `Hit ${recommendedSite} Site (${bestMixPct}% Nash Mix · Pivot ${backupSite} if stacked)`,
    callout: `${recommendedSite} Site`,
    detail:
      wargameEval && wargameEval.riskSavedByUtil > 0
        ? `Direct ambush risk drops ${wargameEval.baselineRoute.directRoute.compositeScore} → ${wargameEval.counterfactualRoute.directRoute.compositeScore} (-${wargameEval.riskSavedByUtil} pts).`
        : "Follow lowest-risk 2.5D Dijkstra path into site.",
  });

  // Audit top habits for next-match persistence
  const persistenceReads: PersistenceRead[] = [];
  for (const u of mapSection.utility.defender.filter((x) => x.category === "placeable").slice(0, 3)) {
    const cl = u.clusters[0];
    if (!cl) continue;
    const audited = auditHabitPersistence(cl.rate, cl.recentRate, cl.driftDelta, cl.totalRounds);
    persistenceReads.push({
      id: `pers-${u.ability}-${cl.zone}`,
      label: `${u.displayName} @ ${cl.zone}`,
      allRate: cl.rate,
      recentRate: cl.recentRate ?? null,
      driftDelta: cl.driftDelta ?? 0,
      sampleN: cl.totalRounds,
      tier: audited.tier,
      verdict: audited.verdict,
    });
  }
  if (defOp) {
    const drift = defOp.recentBuyRate !== undefined ? defOp.recentBuyRate - defOp.buyRate : 0;
    const audited = auditHabitPersistence(defOp.buyRate, defOp.recentBuyRate, drift, defOp.totalRounds);
    persistenceReads.push({
      id: "pers-def-op",
      label: `4D Operator Defense Buy (${defOp.holders[0]?.player || "Primary"})`,
      allRate: defOp.buyRate,
      recentRate: defOp.recentBuyRate ?? null,
      driftDelta: drift,
      sampleN: defOp.totalRounds,
      tier: audited.tier,
      verdict: audited.verdict,
    });
  }

  const minimaxFloorPct = stackelberg ? Number((stackelberg.stackelbergFloorEV * 100).toFixed(1)) : 50;
  const regretSavedPct = stackelberg ? Number((stackelberg.minimaxRegretSaved * 100).toFixed(1)) : 0;
  const expectedRiskDrop = wargameEval?.riskSavedByUtil ?? 0;

  const headlineCall =
    enemyEconomy === "eco"
      ? `ANTI-ECO PROBE → ${recommendedSite} SITE SPLIT (PIVOT ${backupSite})`
      : `COUNTER-UTIL ${recommendedSite} SITE EXECUTE (${minimaxFloorPct}% MINIMAX FLOOR)`;

  const spokenScript = `Timeout call versus ${teamName} on ${mapSection.map.toUpperCase()}, score ${scoreline}, enemy on ${enemyEconomy} buy. ${steps
    .map((s, i) => `Step ${i + 1} at ${s.clockSec} seconds: ${s.action}.`)
    .join(" ")} Minimax floor guaranteed at ${minimaxFloorPct} percent.`;

  return {
    teamName,
    mapName: mapSection.map.toUpperCase(),
    enemyEconomy,
    scoreline,
    opThreatPct,
    opThreatNote,
    recommendedSite,
    backupSite,
    headlineCall,
    steps,
    spokenScript,
    persistenceReads,
    expectedRiskDrop,
    minimaxFloorPct,
    regretSavedPct,
  };
}
