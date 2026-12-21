import type { JointBayesModel, SignalEvidenceState } from "../types";

function sigmoid(x: number): number {
  const c = Math.max(-18, Math.min(18, x));
  return 1 / (1 + Math.exp(-c));
}

function logit(p: number): number {
  const c = Math.max(1e-4, Math.min(1 - 1e-4, p));
  return Math.log(c / (1 - c));
}

export interface JointBeliefResult {
  sitePosteriors: Record<
    string,
    {
      prior: number;
      posterior: number;
      lift: number;
      delta: number;
    }
  >;
  bestExploitSite: string | null;
  spottedCount: number;
  absentCount: number;
  effectiveSampleSize: number;
}

/**
 * Exact client-side mirror of etl/backtest.py Empirical Bayes Joint Log-Odds Engine.
 * Supports simultaneous SPOTTED (+) and CONFIRMED ABSENT (-) evidence toggles.
 */
export function evaluateJointBelief(
  model: JointBayesModel | undefined,
  evidence: Record<string, SignalEvidenceState>
): JointBeliefResult {
  if (!model || !model.priors) {
    return {
      sitePosteriors: {},
      bestExploitSite: null,
      spottedCount: 0,
      absentCount: 0,
      effectiveSampleSize: 0,
    };
  }

  const sites = Object.keys(model.priors);
  const logits: Record<string, number> = {};
  for (const s of sites) {
    logits[s] = logit(model.priors[s]);
  }

  let spottedCount = 0;
  let absentCount = 0;
  let ess = model.nTrain;

  for (const sig of model.signals) {
    const st = evidence[sig.id] || "neutral";
    if (st === "spotted") {
      spottedCount += 1;
      ess = Math.max(3, ess * Math.max(0.18, sig.baseRate));
      for (const s of sites) {
        logits[s] += sig.logOddsPresent[s] || 0;
      }
    } else if (st === "absent") {
      absentCount += 1;
      ess = Math.max(3, ess * Math.max(0.25, 1 - sig.baseRate));
      for (const s of sites) {
        logits[s] += sig.logOddsAbsent[s] || 0;
      }
    }
  }

  const sitePosteriors: JointBeliefResult["sitePosteriors"] = {};
  let bestSite: string | null = null;
  let bestPost = -1;

  for (const s of sites) {
    const prior = model.priors[s];
    const post = sigmoid(logits[s]);
    const lift = post / Math.max(0.01, prior);
    sitePosteriors[s] = {
      prior,
      posterior: post,
      lift,
      delta: post - prior,
    };
    if (post > bestPost) {
      bestPost = post;
      bestSite = s;
    }
  }

  return {
    sitePosteriors,
    bestExploitSite: bestSite,
    spottedCount,
    absentCount,
    effectiveSampleSize: Math.round(ess),
  };
}
