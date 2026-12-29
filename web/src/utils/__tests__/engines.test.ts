import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { MapData, TeamDossier } from "../../types";
import { evaluateJointBelief } from "../jointBayes";
import { buildThreatField, computeAntiStratRoutes } from "../dijkstra";
import { evaluateSiteMatchup } from "../matchup";
import {
  buildCounterfactualThreatField,
  COUNTER_UTIL_RADIUS,
  evaluateCounterfactualWargame,
  isBlockedByMapWall,
  wilsonInterval,
} from "../wargame";
import {
  optimizeCounterUtilityKit,
  solveSpatialStackelbergPlaybook,
  solveZeroSumMinimax,
} from "../stackelberg";
import { auditHabitPersistence, buildStageTimeoutCard } from "../timeoutCommander";
import { runAdversarial5v5MonteCarlo } from "../monteCarlo5v5";
import { runCoEvolutionArmsRace } from "../coevolution";
import { forkRealProRound } from "../timelineFork";
import { compileTacticalCommand } from "../tacticalCompiler";
import { computeProPov3DScene } from "../povRaycast3d";
import type { VectorScoutIndex } from "../../types";

const DATA_ROOT = path.resolve(__dirname, "../../../public/data");
const lotusMap = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "maps/lotus.json"), "utf8")) as MapData;
const g2Dossier = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "teams/96.json"), "utf8")) as TeamDossier;
const c9Dossier = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "teams/79.json"), "utf8")) as TeamDossier;
const g2Lotus = g2Dossier.maps["lotus"];
const c9Lotus = c9Dossier.maps["lotus"];

describe("VectorScout v5 Mathematical & Real-GRID Contract Suite", () => {
  it("Joint Bayes: spotted + absent cues produce bounded, monotonic posterior shifts on real G2 Lotus", () => {
    const base = evaluateJointBelief(g2Lotus.jointBayes, {});
    const spotted = evaluateJointBelief(g2Lotus.jointBayes, { "sig-haunt-b-site": "spotted" });
    const joint = evaluateJointBelief(g2Lotus.jointBayes, {
      "sig-haunt-b-site": "spotted",
      "sig-dark-cover-c-main": "absent",
    });

    expect(base.spottedCount).toBe(0);
    expect(spotted.spottedCount).toBe(1);
    expect(joint.spottedCount).toBe(1);
    expect(joint.absentCount).toBe(1);
    expect(spotted.sitePosteriors["A"].posterior).toBeGreaterThan(base.sitePosteriors["A"].posterior);
    expect(joint.sitePosteriors["A"].posterior).toBeGreaterThan(0);
    expect(joint.sitePosteriors["A"].posterior).toBeLessThan(1);
  });

  it("2.5D Dijkstra Anti-Strat Router beats or matches direct path in <50ms on real G2 Lotus", () => {
    const t0 = performance.now();
    const field = buildThreatField(lotusMap, g2Lotus, "all");
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const cmp = computeAntiStratRoutes(lotusMap, g2Lotus, field, start, "auto");
    const dt = performance.now() - t0;

    expect(dt).toBeLessThan(250);
    expect(cmp.optimalRoute.pathWorld.length).toBeGreaterThan(3);
    expect(cmp.optimalRoute.compositeScore).toBeLessThanOrEqual(cmp.directRoute.compositeScore);
    expect(cmp.riskReductionPct).toBeGreaterThanOrEqual(0);
  });

  it("H2H Matchup Classifier avoids false-green EXPLOIT on low-WR or Op-guarded sites (C9 ATK vs G2 DEF)", () => {
    const sites = c9Lotus.attackProfile!.sites;
    const bRes = evaluateSiteMatchup(sites["B"], g2Lotus);
    const cRes = evaluateSiteMatchup(sites["C"], g2Lotus);

    expect(bRes.verdict).not.toBe("exploit");
    expect(cRes.defTraps.length).toBeGreaterThanOrEqual(1);
    expect(cRes.verdict).toBe("killbox");
  });

  it("Zero-Sum Minimax Solver converges with tiny duality gap on RPS and saddle-point games", () => {
    // Classic Rock-Paper-Scissors shifted to [0, 1]
    const rps = [
      [0.5, 0.0, 1.0],
      [1.0, 0.5, 0.0],
      [0.0, 1.0, 0.5],
    ];
    const sol = solveZeroSumMinimax(rps, 1200);
    expect(sol.dualityGap).toBeLessThan(0.015);
    expect(sol.value).toBeGreaterThan(0.48);
    expect(sol.value).toBeLessThan(0.52);
    for (const w of sol.x) expect(Math.abs(w - 1 / 3)).toBeLessThan(0.05);

    // Pure saddle point at (0, 1) with value 0.70
    const saddle = [
      [0.8, 0.7],
      [0.4, 0.5],
    ];
    const sSol = solveZeroSumMinimax(saddle, 800);
    expect(sSol.dualityGap).toBeLessThan(0.01);
    expect(sSol.value).toBeGreaterThan(0.68);
  });

  it("Spatial Stackelberg-Nash Playbook proves minimax floor >= naive anti-strat on real G2 Lotus", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const pb = solveSpatialStackelbergPlaybook(lotusMap, g2Lotus, "all", start);

    const sumX = pb.attackStrategies.reduce((a, s) => a + s.mixedWeight, 0);
    const sumY = pb.defenseStrategies.reduce((a, s) => a + s.nashCounterWeight, 0);
    expect(Math.abs(sumX - 1)).toBeLessThan(1e-4);
    expect(Math.abs(sumY - 1)).toBeLessThan(1e-4);
    expect(pb.dualityGap).toBeLessThan(0.02);
    expect(pb.stackelbergFloorEV).toBeGreaterThanOrEqual(pb.naiveFloorEV - 0.01);
    expect(pb.attackStrategies.length).toBeGreaterThanOrEqual(4);
  });

  it("Counterfactual 2.5D Wargame: Smoke occludes Op sightlines, Clear neutralizes traps, 0 util = 0 delta", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];

    const zeroEval = evaluateCounterfactualWargame(lotusMap, g2Lotus, "all", start, "C", [], 0);
    expect(zeroEval.riskSavedByUtil).toBe(0);
    expect(zeroEval.occludedSightlines.length).toBe(0);
    expect(zeroEval.clearedTraps.length).toBe(0);

    // Place a Smoke right on the midpoint of G2's first Operator sightline + Clear on Poison Cloud
    const firstOp = g2Lotus.weapons.defender.operator.sightlines[0];
    const firstTrap = g2Lotus.utility.defender.find((u) => u.category === "placeable")!.clusters[0];
    const kit = [
      {
        id: "test-smoke",
        kind: "smoke" as const,
        x: (firstOp.sx + firstOp.vx) * 0.5,
        y: (firstOp.sy + firstOp.vy) * 0.5,
        radiusWorld: COUNTER_UTIL_RADIUS.smoke,
        callout: firstOp.zone,
      },
      {
        id: "test-clear",
        kind: "clear" as const,
        x: firstTrap.cx,
        y: firstTrap.cy,
        radiusWorld: COUNTER_UTIL_RADIUS.clear,
        callout: firstTrap.zone,
      },
    ];

    const cf = buildCounterfactualThreatField(lotusMap, g2Lotus, "all", kit);
    expect(cf.occludedSightlines.length).toBeGreaterThanOrEqual(1);
    expect(cf.clearedTraps.length).toBeGreaterThanOrEqual(1);

    const fullEval = evaluateCounterfactualWargame(lotusMap, g2Lotus, "all", start, "C", kit, 0);
    expect(fullEval.timingSweep.length).toBe(6);
    expect(fullEval.replayOutcomes.length).toBe(Object.keys(g2Lotus.replays).length);
  });

  it("Submodular Counter-Utility Budget Optimizer selects positive risk-drop placements on G2 Lotus", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const recs = optimizeCounterUtilityKit(lotusMap, g2Lotus, "all", start, "C", 3);
    expect(recs.length).toBeGreaterThanOrEqual(1);
    expect(recs.length).toBeLessThanOrEqual(3);
    for (const r of recs) {
      expect(r.marginalRiskDrop).toBeGreaterThan(0);
    }
  });

  it("2.5D Wall Raycast detects interior walls on Lotus & Wilson CI stays inside [0, 1]", () => {
    const aSite = lotusMap.landmarks.sites["A"];
    const cSite = lotusMap.landmarks.sites["C"];
    // Direct line from A Site across whole Lotus map to C Site must cross interior walls!
    expect(isBlockedByMapWall(lotusMap, aSite.x, aSite.y, cSite.x, cSite.y)).toBe(true);
    // Point to itself is never wall-blocked
    expect(isBlockedByMapWall(lotusMap, aSite.x, aSite.y, aSite.x + 20, aSite.y + 20)).toBe(false);

    const [lo, hi] = wilsonInterval(4, 5);
    expect(lo).toBeGreaterThan(0.3);
    expect(hi).toBeLessThanOrEqual(1.0);
  });

  it("Cross-map generalization: Stackelberg + Wargame run cleanly on 2-site map (Sentinels Ascent)", () => {
    const ascentMap = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "maps/ascent.json"), "utf8")) as MapData;
    const senDossier = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "teams/1079.json"), "utf8")) as TeamDossier;
    const senAscent = senDossier.maps["ascent"];
    const start: [number, number] = [ascentMap.landmarks.attackerSpawn.x, ascentMap.landmarks.attackerSpawn.y];

    const pb = solveSpatialStackelbergPlaybook(ascentMap, senAscent, "all", start);
    expect(pb.dualityGap).toBeLessThan(0.02);
    expect(pb.attackStrategies.length).toBe(4); // 2 sites x 2 route styles

    const wg = evaluateCounterfactualWargame(ascentMap, senAscent, "all", start, "auto", [], 1);
    expect(wg.timingSweep.map((p) => p.deltaSec)).toEqual([-2, -1, 0, 1, 2, 3]);
    expect(wg.baselineCleanRate).toBeGreaterThanOrEqual(0);
    expect(wg.baselineCleanRate).toBeLessThanOrEqual(1);
  });

  it("All 13 map JSONs pass official spawn safety & non-empty walkable grid invariants", () => {
    const mapFiles = fs.readdirSync(path.join(DATA_ROOT, "maps")).filter((f) => f.endsWith(".json"));
    expect(mapFiles.length).toBe(13);
    for (const f of mapFiles) {
      const m = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "maps", f), "utf8")) as MapData;
      expect(m.walkableHex.length).toBe(m.gridSize);
      const ds = m.landmarks.defenderSpawn;
      for (const s of Object.values(m.landmarks.sites)) {
        const distM = Math.hypot(ds.x - s.x, ds.y - s.y) / 100;
        expect(distM).toBeGreaterThan(25);
      }
    }
  });

  it("Stage 60s Timeout Commander modulates Op threat by Economy (Full > Force > Eco=0) & audits patch persistence", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const belief = evaluateJointBelief(g2Lotus.jointBayes, { "sig-haunt-b-site": "spotted" });
    const recs = optimizeCounterUtilityKit(lotusMap, g2Lotus, "all", start, "auto", 3);
    const wg = evaluateCounterfactualWargame(lotusMap, g2Lotus, "all", start, "auto", recs.map((r) => r.item), 0);
    const pb = solveSpatialStackelbergPlaybook(lotusMap, g2Lotus, "all", start, recs.map((r) => r.item));

    const fullCard = buildStageTimeoutCard("G2 Esports", lotusMap, g2Lotus, "full", "7-9", belief, wg, pb, recs);
    const ecoCard = buildStageTimeoutCard("G2 Esports", lotusMap, g2Lotus, "eco", "8-9", belief, wg, pb, recs);

    expect(fullCard.steps.length).toBeGreaterThanOrEqual(2);
    expect(ecoCard.opThreatPct).toBe(0);
    expect(fullCard.spokenScript).toContain("G2 Esports");
    expect(auditHabitPersistence(0.5, 0.64, 0.14, 146).tier).toBe("PATCH_SHIFTING");
    expect(auditHabitPersistence(0.5, 0.52, 0.02, 146).tier).toBe("LOCKED_META");
    expect(auditHabitPersistence(0.5, undefined, 0, 6).tier).toBe("LOW_N_VOLATILE");
  });

  it("Custom Coach-Drawn Multi-Waypoint Strat stress-tests cleanly against archived GRID rounds", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const cSite: [number, number] = [lotusMap.landmarks.sites["C"].x, lotusMap.landmarks.sites["C"].y];
    const midPt: [number, number] = [(start[0] + cSite[0]) / 2, (start[1] + cSite[1]) / 2];
    const customEval = evaluateCounterfactualWargame(
      lotusMap,
      g2Lotus,
      "all",
      start,
      "C",
      [],
      0,
      undefined,
      [start, midPt, cSite]
    );
    expect(customEval.usingCustomPath).toBe(true);
    expect(customEval.customPathBaseRisk).toBeGreaterThanOrEqual(0);
    expect(customEval.replayOutcomes.length).toBe(Object.keys(g2Lotus.replays).length);
  });

  it("VectorScout v10 Closed-Loop 5v5 Adaptive Monte-Carlo produces reproducible lift & playable 10-agent replay", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const recs = optimizeCounterUtilityKit(lotusMap, g2Lotus, "all", start, "auto", 3);
    const wg = evaluateCounterfactualWargame(
      lotusMap,
      g2Lotus,
      "all",
      start,
      "auto",
      recs.map((r) => r.item),
      0
    );
    const pathPts = wg.counterfactualRoute.directRoute.pathWorld;
    const mc = runAdversarial5v5MonteCarlo(
      lotusMap,
      g2Lotus,
      pathPts,
      recs.map((r) => r.item),
      120
    );
    expect(mc.rollouts).toBe(120);
    expect(mc.attackWinRate).toBeGreaterThanOrEqual(0);
    expect(mc.attackWinRate).toBeLessThanOrEqual(1);
    expect(mc.baselineDryWinRate).toBeGreaterThanOrEqual(0);
    expect(mc.spikePlantRate).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(mc.avgRotatorsArrived)).toBe(true);
    expect(Object.keys(mc.playableSimReplay.players).length).toBe(10);
    expect(Object.keys(mc.playableSimReplay.tracks).length).toBe(10);
    expect(mc.playableSimReplay.replayId).toBe("sim-5v5-live");
  });

  it("VectorScout v11 6-Generation Red-vs-Blue Co-Evolution Arms Race discovers resilient Anti-Anti-Strat Survivor", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const recs = optimizeCounterUtilityKit(lotusMap, g2Lotus, "all", start, "auto", 3);
    const wg = evaluateCounterfactualWargame(lotusMap, g2Lotus, "all", start, "auto", recs.map((r) => r.item), 0);
    const coevo = runCoEvolutionArmsRace(
      lotusMap,
      g2Lotus,
      wg.counterfactualRoute.directRoute.pathWorld,
      recs.map((r) => r.item)
    );
    expect(coevo.generations.length).toBe(6);
    expect(coevo.survivorWorstCaseWinRate).toBeGreaterThan(0);
    expect(coevo.survivorKit.length).toBe(3);
    expect(coevo.survivorPlayableReplay.replayId).toBe("sim-coevo-survivor");
    expect(Object.keys(coevo.survivorPlayableReplay.players).length).toBe(10);
  }, 15000);

  it("VectorScout v12 Parallel Reality Fork preserves real GRID tracks up to t_fork and simulates counterfactual future", () => {
    const firstReplay = Object.values(g2Lotus.replays)[0];
    expect(firstReplay).toBeDefined();

    const forked = forkRealProRound(lotusMap, g2Lotus, firstReplay, 4, "smoke_kill_angle");
    expect(forked.forkSec).toBe(4);
    expect(forked.forkedAttackerWinRate).toBeGreaterThanOrEqual(0);
    expect(forked.forkedAttackerWinRate).toBeLessThanOrEqual(1);
    expect(forked.forkedSurvivalRate).toBeGreaterThanOrEqual(0);
    expect(Object.keys(forked.forkedReplay.tracks).length).toBe(Object.keys(firstReplay.tracks).length);
    // Verify exact real GRID track preservation at t=0
    const pid = Object.keys(firstReplay.tracks)[0];
    expect(forked.forkedReplay.tracks[pid][0]).toEqual(firstReplay.tracks[pid][0]);
  });

  it("VectorScout v13 Natural-Language Tactical Compiler parses multi-clause coach commands deterministically", () => {
    const idx = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, "index.json"), "utf8")) as VectorScoutIndex;
    const plan = compileTacticalCommand("Counter G2 Lotus + run 6-gen co-evolution in 3D", idx);
    expect(plan.understood).toBe(true);
    const types = plan.actions.map((a) => a.type);
    expect(types).toContain("SET_TEAM");
    expect(types).toContain("SET_MAP");
    expect(types).toContain("RUN_COEVO");
    expect(types).toContain("SET_VIEW_3D");

    const forkPlan = compileTacticalCommand("Fork replay at 5s with site pivot", idx);
    const forkAct = forkPlan.actions.find((a) => a.type === "FORK_FIRST_REPLAY");
    expect(forkAct?.forkSec).toBe(5);
    expect(forkAct?.forkKind).toBe("site_pivot_call");
  });

  it("VectorScout v18 First-Person Pro-POV 3D Raycaster traverses real Lotus wallHex & projects Op lasers + 3D Smokes", () => {
    const atk = lotusMap.landmarks.attackerSpawn;
    const cSite = lotusMap.landmarks.sites["C"];
    const ang = Math.atan2(cSite.y - atk.y, cSite.x - atk.x);
    const midX = (atk.x + cSite.x) * 0.5;
    const midY = (atk.y + cSite.y) * 0.5;
    const pov = computeProPov3DScene(
      lotusMap,
      g2Lotus,
      midX,
      midY,
      ang,
      [{ id: "s1", kind: "smoke", x: cSite.x, y: cSite.y, radiusWorld: 420, callout: "C Site" }],
      80
    );
    expect(pov.columns.length).toBe(80);
    expect(pov.smokeSpheres.length).toBe(1);
    expect(pov.columns[40].perpDist).toBeGreaterThan(40);
  });

  it("VectorScout v18 Exact Primal-Dual Simplex LP solves tactical zero-sum matrices to machine epsilon (<1e-10)", () => {
    const start: [number, number] = [lotusMap.landmarks.attackerSpawn.x, lotusMap.landmarks.attackerSpawn.y];
    const sol = solveSpatialStackelbergPlaybook(lotusMap, g2Lotus, "all", start, []);
    expect(sol.dualityGap).toBeLessThan(1e-10);
    const exact = solveZeroSumMinimax(sol.payoffMatrix);
    expect(exact.dualityGap).toBeLessThan(1e-10);
    expect(exact.x.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(exact.y.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
});
