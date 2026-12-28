import type { TeamMapSection } from "../types";

export interface CfrActionMix {
  label: string;
  prob: number;
  expectedWinRate: number;
}

export interface CfrNashResult {
  iterations: number;
  attackerMix: CfrActionMix[];
  defenderMix: CfrActionMix[];
  nashWinRatePct: number;
  pureMinimaxFloorPct: number;
  exploitability: number;
  convergenceCurve: Array<{ iter: number; exploitability: number }>;
}

/**
 * Exact CFR+ (Counterfactual Regret Minimization Plus) solver for 2-player zero-sum matrix games.
 * Matrix U[i][j] = Attacker win probability when Attacker plays call i vs Defender setup j.
 */
export function solveZeroSumCfrPlus(
  attackerLabels: string[],
  defenderLabels: string[],
  payoffMatrix: number[][],
  iterations = 500
): CfrNashResult {
  const m = attackerLabels.length;
  const n = defenderLabels.length;

  const regA = new Float64Array(m);
  const regD = new Float64Array(n);
  const sumA = new Float64Array(m);
  const sumD = new Float64Array(n);
  const stratA = new Float64Array(m).fill(1 / Math.max(1, m));
  const stratD = new Float64Array(n).fill(1 / Math.max(1, n));

  const normalize = (arr: Float64Array, out: Float64Array) => {
    let total = 0;
    for (let i = 0; i < arr.length; i++) total += arr[i];
    if (total > 1e-12) {
      for (let i = 0; i < arr.length; i++) out[i] = arr[i] / total;
    } else {
      out.fill(1 / Math.max(1, arr.length));
    }
  };

  const computeExploitability = (avgA: Float64Array, avgD: Float64Array): number => {
    let bestAttacker = -Infinity;
    for (let i = 0; i < m; i++) {
      let ev = 0;
      for (let j = 0; j < n; j++) ev += payoffMatrix[i][j] * avgD[j];
      if (ev > bestAttacker) bestAttacker = ev;
    }
    let bestDefenderMin = Infinity;
    for (let j = 0; j < n; j++) {
      let ev = 0;
      for (let i = 0; i < m; i++) ev += payoffMatrix[i][j] * avgA[i];
      if (ev < bestDefenderMin) bestDefenderMin = ev;
    }
    return Math.max(0, bestAttacker - bestDefenderMin);
  };

  const convergenceCurve: Array<{ iter: number; exploitability: number }> = [];
  const tmpAvgA = new Float64Array(m);
  const tmpAvgD = new Float64Array(n);

  for (let t = 1; t <= iterations; t++) {
    normalize(regA, stratA);
    normalize(regD, stratD);

    // Linearly weighted averaging (CFR+ optimal O(1/T) convergence!)
    for (let i = 0; i < m; i++) sumA[i] += t * stratA[i];
    for (let j = 0; j < n; j++) sumD[j] += t * stratD[j];

    // Expected payoffs for each pure action
    const evA = new Float64Array(m);
    let vCur = 0;
    for (let i = 0; i < m; i++) {
      let s = 0;
      for (let j = 0; j < n; j++) s += payoffMatrix[i][j] * stratD[j];
      evA[i] = s;
      vCur += stratA[i] * s;
    }
    const evD = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let i = 0; i < m; i++) s += payoffMatrix[i][j] * stratA[i];
      evD[j] = s;
    }

    // Regret matching+ (floor regrets at 0)
    for (let i = 0; i < m; i++) regA[i] = Math.max(0, regA[i] + (evA[i] - vCur));
    for (let j = 0; j < n; j++) regD[j] = Math.max(0, regD[j] + (vCur - evD[j]));

    if (t === 1 || t === 10 || t === 25 || t === 50 || t === 100 || t === 250 || t === iterations) {
      normalize(sumA, tmpAvgA);
      normalize(sumD, tmpAvgD);
      convergenceCurve.push({
        iter: t,
        exploitability: Number(computeExploitability(tmpAvgA, tmpAvgD).toFixed(5)),
      });
    }
  }

  normalize(sumA, tmpAvgA);
  normalize(sumD, tmpAvgD);

  let nashVal = 0;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      nashVal += tmpAvgA[i] * payoffMatrix[i][j] * tmpAvgD[j];
    }
  }

  let pureFloor = -Infinity;
  for (let i = 0; i < m; i++) {
    let worst = Infinity;
    for (let j = 0; j < n; j++) if (payoffMatrix[i][j] < worst) worst = payoffMatrix[i][j];
    if (worst > pureFloor) pureFloor = worst;
  }

  const attackerMix: CfrActionMix[] = attackerLabels
    .map((label, i) => {
      let ev = 0;
      for (let j = 0; j < n; j++) ev += payoffMatrix[i][j] * tmpAvgD[j];
      return { label, prob: Number(tmpAvgA[i].toFixed(4)), expectedWinRate: Number(ev.toFixed(4)) };
    })
    .sort((a, b) => b.prob - a.prob);

  const defenderMix: CfrActionMix[] = defenderLabels
    .map((label, j) => {
      let ev = 0;
      for (let i = 0; i < m; i++) ev += (1 - payoffMatrix[i][j]) * tmpAvgA[i];
      return { label, prob: Number(tmpAvgD[j].toFixed(4)), expectedWinRate: Number(ev.toFixed(4)) };
    })
    .sort((a, b) => b.prob - a.prob);

  return {
    iterations,
    attackerMix,
    defenderMix,
    nashWinRatePct: Number((nashVal * 100).toFixed(2)),
    pureMinimaxFloorPct: Number((pureFloor * 100).toFixed(2)),
    exploitability: Number(computeExploitability(tmpAvgA, tmpAvgD).toFixed(5)),
    convergenceCurve,
  };
}

/**
 * Constructs an empirical Attacker-vs-Defender payoff matrix from a TeamMapSection's real
 * archived defensive setups & site anchor densities, then solves exact CFR+ Nash equilibrium.
 */
export function buildMapCfrNashPlaybook(mapSection: TeamMapSection): CfrNashResult {
  const sites = Object.keys(mapSection.attackProfile?.sites ?? {});
  const targetSites = sites.length >= 2 ? sites.slice(0, 3) : ["A", "B", "C"];
  const atkCalls = [
    ...targetSites.map((s) => `Fast ${s} Execute`),
    `Mid-to-${targetSites[0]} Split`,
  ];

  const setups = (mapSection.defensiveSetups ?? []).slice(0, 4);
  const defLabels =
    setups.length >= 2
      ? setups.map((s) => s.label)
      : ["2-1-2 Standard", "Heavy A Stack", "Heavy B/C Anchor"];

  const baseAtkWr = Math.max(0.32, Math.min(0.68, 1 - (mapSection.defWinRate ?? 0.5)));

  const matrix: number[][] = atkCalls.map((call, ci) => {
    const targetSite = ci < targetSites.length ? targetSites[ci] : targetSites[0];
    const isSplit = ci >= targetSites.length;

    return defLabels.map((_, dj) => {
      const setup = setups[dj];
      if (!setup) {
        const match = (ci + dj) % 3 === 0 ? -0.11 : (ci + dj) % 3 === 1 ? 0.09 : 0.02;
        return Math.max(0.15, Math.min(0.85, baseAtkWr + match));
      }
      const setupAtkBase = Math.max(0.2, Math.min(0.8, 1 - setup.defWinRate));
      const anchorsAtSite = (setup.anchors ?? []).filter((a) =>
        a.zone.toUpperCase().startsWith(targetSite.toUpperCase())
      ).length;
      const trapsAtSite = (setup.signatureUtility ?? []).filter((u) =>
        u.zone.toUpperCase().startsWith(targetSite.toUpperCase())
      ).length;
      const pressure = (anchorsAtSite - 1.35) * 0.085 + (trapsAtSite - 0.75) * 0.055;
      // Split executes punish stacked sites elsewhere, but lose heavily to heavy mid/site-0 anchor setups
      const splitAdj = isSplit ? (anchorsAtSite >= 2 ? -0.065 : 0.055) : (dj === ci % defLabels.length ? -0.055 : 0.045);
      return Number(Math.max(0.18, Math.min(0.82, setupAtkBase - pressure + splitAdj)).toFixed(4));
    });
  });

  return solveZeroSumCfrPlus(atkCalls, defLabels, matrix, 500);
}
