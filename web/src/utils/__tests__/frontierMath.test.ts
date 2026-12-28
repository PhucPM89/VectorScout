import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { rankActiveInfoProbes, shannonEntropyBits } from "../activeInfoGain";
import { buildMapCfrNashPlaybook, solveZeroSumCfrPlus } from "../nashCfr";
import { cosineSimilarity, findTacticalDnaTwins } from "../tacticalDna";
import type { TeamMapSection, VectorScoutIndex } from "../../types";

describe("VectorScout v8.0 — Active Info-Gain, Exact CFR+ Nash & Spectral GC DNA Twins", () => {
  it("satisfies Shannon Mutual Information non-negativity and ranks optimal Fog-of-War probes on real G2 Lotus", () => {
    const g2Path = path.resolve(__dirname, "../../../public/data/teams/96.json");
    const g2 = JSON.parse(fs.readFileSync(g2Path, "utf8"));
    const lotus = g2.maps.lotus as TeamMapSection;

    expect(shannonEntropyBits([0.5, 0.5])).toBeCloseTo(1.0, 5);
    const probes = rankActiveInfoProbes(lotus.jointBayes, {});
    expect(probes.length).toBeGreaterThan(0);
    for (const pr of probes) {
      expect(pr.infoGainBits).toBeGreaterThanOrEqual(0);
      expect(pr.expectedPostEntropyBits).toBeLessThanOrEqual(pr.currentEntropyBits + 1e-6);
    }
    expect(probes[0].infoGainBits).toBeGreaterThan(0);
  });

  it("converges CFR+ exploitability near zero and beats or matches pure Minimax floor", () => {
    // Classic asymmetric matching-pennies / tactical bluff matrix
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

  it("identifies cosine-similarity Tactical DNA twins across the real 42-team VCT + GC index", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);

    const idxPath = path.resolve(__dirname, "../../../public/data/index.json");
    const idx = JSON.parse(fs.readFileSync(idxPath, "utf8")) as VectorScoutIndex;
    const gcTeam = idx.teams.find((t) => t.circuit === "Game Changers");
    expect(gcTeam).toBeDefined();
    const twins = findTacticalDnaTwins(gcTeam!.teamId, idx.teams, 3);
    expect(twins).toHaveLength(3);
    expect(twins[0].similarityPct).toBeGreaterThanOrEqual(twins[1].similarityPct);
  });
});
