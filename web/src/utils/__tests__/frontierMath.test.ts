import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { rankActiveInfoProbes, rankTwoStepProbePairs, shannonEntropyBits } from "../activeInfoGain";
import { buildMapCfrNashPlaybook, solveZeroSumCfrPlus } from "../nashCfr";
import { behavioralDnaSimilarity, cosineSimilarity, findTacticalDnaTwins } from "../tacticalDna";
import type { TeamMapSection, VectorScoutIndex } from "../../types";

describe("VectorScout v9.0 — Exact EVSI, CFR+ Nash & Real 8D Behavioral PCA DNA Twins", () => {
  it("satisfies EVSI >= 0 and Shannon Mutual Information non-negativity on real G2 Lotus", () => {
    const g2Path = path.resolve(__dirname, "../../../public/data/teams/96.json");
    const g2 = JSON.parse(fs.readFileSync(g2Path, "utf8"));
    const lotus = g2.maps.lotus as TeamMapSection;

    expect(shannonEntropyBits([0.5, 0.5])).toBeCloseTo(1.0, 5);
    const probes = rankActiveInfoProbes(lotus.jointBayes, {});
    expect(probes.length).toBeGreaterThan(0);
    for (const pr of probes) {
      expect(pr.infoGainBits).toBeGreaterThanOrEqual(0);
      expect(pr.evsiWinRatePct).toBeGreaterThanOrEqual(0);
      expect(pr.expectedPostEntropyBits).toBeLessThanOrEqual(pr.currentEntropyBits + 1e-6);
    }
    expect(probes[0].infoGainBits).toBeGreaterThan(0);
  });

  it("converges CFR+ exploitability near zero and beats or matches pure Minimax floor", () => {
    const res = solveZeroSumCfrPlus(
      ["Fast A", "Split B", "Trap C"],
      ["Stack A", "Default", "Stack C"],
      [
        [0.25, 0.65, 0.72],
        [0.62, 0.48, 0.55],
        [0.7, 0.58, 0.22],
      ],
      500
    );
    expect(res.exploitability).toBeLessThan(0.015);
    const sumP = res.attackerMix.reduce((a, b) => a + b.prob, 0);
    expect(sumP).toBeCloseTo(1.0, 2);
    expect(res.nashWinRatePct).toBeGreaterThanOrEqual(res.pureMinimaxFloorPct - 0.1);

    const g2Path = path.resolve(__dirname, "../../../public/data/teams/96.json");
    const g2 = JSON.parse(fs.readFileSync(g2Path, "utf8"));
    const mapNash = buildMapCfrNashPlaybook(g2.maps.lotus);
    expect(mapNash.exploitability).toBeLessThan(0.02);
    expect(mapNash.attackerMix.length).toBeGreaterThanOrEqual(3);
  });

  it("produces non-saturated 8D behavioral DNA twins & valid 2D PCA coordinates across all 42 teams", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
    expect(behavioralDnaSimilarity([1, 0, 0], [0, 1, 0])).toBeLessThan(0.9);

    const idxPath = path.resolve(__dirname, "../../../public/data/index.json");
    const idx = JSON.parse(fs.readFileSync(idxPath, "utf8")) as VectorScoutIndex;
    expect(idx.teams.filter((t) => Array.isArray(t.pca2d) && Array.isArray(t.behavioralDna)).length).toBe(42);

    const g2Twins = findTacticalDnaTwins("96", idx.teams, 3);
    expect(g2Twins).toHaveLength(3);
    // Non-saturated behavioral scores (< 99%)
    expect(g2Twins[0].similarityPct).toBeLessThan(99);
    expect(g2Twins[0].similarityPct).toBeGreaterThanOrEqual(g2Twins[1].similarityPct);
  });
});

describe("VectorScout v10.0 — 2-Step Joint Probe Information Monotonicity", () => {
  it("proves 2-probe Joint Mutual Information dominates single-probe MI on real G2 Lotus", () => {
    const g2Path = path.resolve(__dirname, "../../../public/data/teams/96.json");
    const g2 = JSON.parse(fs.readFileSync(g2Path, "utf8"));
    const lotus = g2.maps.lotus as TeamMapSection;

    const singles = rankActiveInfoProbes(lotus.jointBayes, {});
    const pairs = rankTwoStepProbePairs(lotus.jointBayes, {}, 2);
    expect(pairs.length).toBeGreaterThanOrEqual(1);
    expect(pairs[0].jointInfoGainBits).toBeGreaterThanOrEqual(singles[0].infoGainBits - 1e-6);
    expect(pairs[0].jointEvsiPct).toBeGreaterThanOrEqual(0);
  });

  it("maintains strict simplex & finite bounds on CFR+ across multiple maps", () => {
    const g2Path = path.resolve(__dirname, "../../../public/data/teams/96.json");
    const g2 = JSON.parse(fs.readFileSync(g2Path, "utf8"));
    for (const sec of Object.values(g2.maps).slice(0, 3) as TeamMapSection[]) {
      const res = buildMapCfrNashPlaybook(sec);
      expect(res.exploitability).toBeLessThan(0.02);
      const sumA = res.attackerMix.reduce((s, x) => s + x.prob, 0);
      const sumD = res.defenderMix.reduce((s, x) => s + x.prob, 0);
      expect(sumA).toBeCloseTo(1, 2);
      expect(sumD).toBeCloseTo(1, 2);
    }
  });

  it("ensures every team in 42-team index has bounded 2D PCA coordinates in [-1, 1]", () => {
    const idxPath = path.resolve(__dirname, "../../../public/data/index.json");
    const idx = JSON.parse(fs.readFileSync(idxPath, "utf8")) as VectorScoutIndex;
    for (const t of idx.teams) {
      expect(t.pca2d).toBeDefined();
      expect(t.pca2d![0]).toBeGreaterThanOrEqual(-1.001);
      expect(t.pca2d![0]).toBeLessThanOrEqual(1.001);
      expect(t.pca2d![1]).toBeGreaterThanOrEqual(-1.001);
      expect(t.pca2d![1]).toBeLessThanOrEqual(1.001);
    }
  });
});
