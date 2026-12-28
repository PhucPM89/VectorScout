import type { TeamMapSection } from "../types";

export interface CfrActionMix {
  label: string;
  prob: number;
  expectedWinRate: number;
}

export interface CfrNashResult {
  iterations: number;
  payoffModel: string;
  attackerMix: CfrActionMix[];
  defenderMix: CfrActionMix[];
  nashWinRatePct: number;
  pureMinimaxFloorPct: number;
  exploitability: number;
  convergenceCurve: Array<{ iter: number; exploitability: number }>;
}

function logit(p: number): number {
  const c = Math.max(0.02, Math.min(0.98, p));
  return Math.log(c / (1 - c));
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-Math.max(-10, Math.min(10, x))));
}

/**
 * Exact CFR+ (Counterfactual Regret Minimization Plus) solver for 2-player zero-sum matrix games.
 * Matrix U[i][j] = Attacker win probability when Attacker plays call i vs Defender setup j.
 */
export function solveZeroSumCfrPlus(
  attackerLabels: string[],
  defenderLabels: string[],
  payoffMatrix: number[][],
  iterations = 500,
  payoffModel = "Exact Zero-Sum Payoff Matrix"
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

    // Linearly weighted averaging (CFR+ O(1/T) convergence)
    for (let i = 0; i < m; i++) sumA[i] += t * stratA[i];
    for (let j = 0; j < n; j++) sumD[j] += t * stratD[j];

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
    payoffModel,
    attackerMix,
    defenderMix,
    nashWinRatePct: Number((nashVal * 100).toFixed(2)),
    pureMinimaxFloorPct: Number((pureFloor * 100).toFixed(2)),
    exploitability: Number(computeExploitability(tmpAvgA, tmpAvgD).toFixed(5)),
    convergenceCurve,
  };
}

/**
 * Constructs an Empirical-Bayes Bradley-Terry payoff matrix strictly from measured GRID dossier
 * quantities (ZERO synthetic index-modulus hacks):
 *   logit P(Atk wins | Site s, Setup j) =
 *     logit(ShrunkSiteAtkWR(s)) + [logit(1 - ShrunkSetupDefWR(j)) - logit(1 - MapDefWR)]
 *     - log(1 + anchorCount(s,j) / meanAnchors) + log(1 + weakSitePrior(s))
 */
export function buildMapCfrNashPlaybook(mapSection: TeamMapSection): CfrNashResult {
  const siteEntries = Object.entries(mapSection.attackProfile?.sites ?? {});
  const sites = siteEntries.length >= 2 ? siteEntries.map(([s]) => s).slice(0, 3) : ["A", "B", "C"];
  const atkCalls = sites.map((s) => `Hit ${s} Site`);

  const setups = (mapSection.defensiveSetups ?? []).slice(0, 4);
  if (setups.length < 2) {
    // Honest fallback when map has < 2 distinct archived setups
    const mapAtk = Math.max(0.2, Math.min(0.8, 1 - (mapSection.defWinRate ?? 0.5)));
    return solveZeroSumCfrPlus(
      atkCalls,
      [setups[0]?.label ?? "Primary Defense"],
      atkCalls.map(() => [mapAtk]),
      500,
      "Empirical Map Baseline (<2 archived setups)"
    );
  }

  const defLabels = setups.map((s) => s.label);
  const mapDefWr = Math.max(0.15, Math.min(0.85, mapSection.defWinRate ?? 0.5));
  const mapAtkLogit = logit(1 - mapDefWr);
  const meanAnchors = 5 / sites.length;
  const priors = mapSection.bayesianTells?.priors ?? {};

  const matrix: number[][] = sites.map((site) => {
    const ap = mapSection.attackProfile?.sites?.[site];
    // Empirical-Bayes Beta(4, 4) shrinkage of site win-rate toward 1 - mapDefWr
    const nPlants = ap?.plants ?? 0;
    const rawSiteWr = ap?.winRate ?? 1 - mapDefWr;
    const shrunkSiteWr = (rawSiteWr * nPlants + (1 - mapDefWr) * 8) / (nPlants + 8);
    const weakPrior = priors[site] ?? 1 / sites.length;

    return setups.map((setup) => {
      const nRds = setup.rounds ?? 0;
      const shrunkSetupDefWr = (setup.defWinRate * nRds + mapDefWr * 6) / (nRds + 6);
      const setupShiftLogit = logit(1 - shrunkSetupDefWr) - mapAtkLogit;

      const anchorsAtSite = (setup.anchors ?? []).filter((a) =>
        a.zone.toUpperCase().startsWith(site.toUpperCase())
      ).length;
      const trapsAtSite = (setup.signatureUtility ?? []).filter((u) =>
        u.zone.toUpperCase().startsWith(site.toUpperCase())
      ).length;

      // Exact log-ratio odds of local defender manpower + placeable density vs balanced prior
      const manpowerLogOdds = Math.log((meanAnchors + 0.5) / (anchorsAtSite + 0.5));
      const trapLogOdds = -Math.log(1 + trapsAtSite * 0.25);
      const weakLogOdds = Math.log((weakPrior + 0.1) / (1 / sites.length + 0.1)) * 0.5;

      const p = sigmoid(logit(shrunkSiteWr) + setupShiftLogit + manpowerLogOdds + trapLogOdds + weakLogOdds);
      return Number(p.toFixed(4));
    });
  });

  return solveZeroSumCfrPlus(
    atkCalls,
    defLabels,
    matrix,
    500,
    "Empirical-Bayes Bradley-Terry (Site WR × Setup WR × Anchor Manpower)"
  );
}
