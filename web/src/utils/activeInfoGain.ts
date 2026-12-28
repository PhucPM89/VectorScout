import type { JointBayesModel, SignalEvidenceState } from "../types";
import { evaluateJointBelief, type JointBeliefResult } from "./jointBayes";

export interface ActiveProbeRecommendation {
  signalId: string;
  displayName: string;
  agent: string;
  zone: string;
  baseRate: number;
  infoGainBits: number;
  entropyReductionPct: number;
  currentEntropyBits: number;
  expectedPostEntropyBits: number;
  topSiteIfSeen: string;
  topProbIfSeen: number;
  topSiteIfAbsent: string;
  topProbIfAbsent: number;
  coachPrompt: string;
}

export function shannonEntropyBits(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (p > 1e-12) h -= p * Math.log2(p);
  }
  return h;
}

function normalizedSiteDist(res: JointBeliefResult): { probs: number[]; topSite: string; topProb: number } {
  const entries = Object.entries(res.sitePosteriors);
  if (entries.length === 0) return { probs: [], topSite: "A", topProb: 0 };
  const rawSum = entries.reduce((acc, [, v]) => acc + Math.max(1e-6, v.posterior), 0);
  let topSite = entries[0][0];
  let topProb = -1;
  const probs = entries.map(([site, v]) => {
    const p = Math.max(1e-6, v.posterior) / rawSum;
    if (v.posterior > topProb) {
      topProb = v.posterior;
      topSite = site;
    }
    return p;
  });
  return { probs, topSite, topProb };
}

/**
 * Computes exact Expected Information Gain (Shannon Mutual Information I(WeakSite; Probe | Evidence))
 * for every unobserved early-round signal in the map's Joint Bayes model.
 */
export function rankActiveInfoProbes(
  model: JointBayesModel | undefined,
  currentEvidence: Record<string, SignalEvidenceState>
): ActiveProbeRecommendation[] {
  if (!model || !model.signals || model.signals.length === 0) return [];

  const cur = normalizedSiteDist(evaluateJointBelief(model, currentEvidence));
  const currentH = shannonEntropyBits(cur.probs);

  const recs: ActiveProbeRecommendation[] = [];

  for (const sig of model.signals) {
    const st = currentEvidence[sig.id] ?? "neutral";
    if (st !== "neutral") continue;

    const pSeen = Math.max(0.05, Math.min(0.95, sig.baseRate));
    const pAbsent = 1 - pSeen;

    const resSeen = normalizedSiteDist(evaluateJointBelief(model, { ...currentEvidence, [sig.id]: "spotted" }));
    const resAbsent = normalizedSiteDist(evaluateJointBelief(model, { ...currentEvidence, [sig.id]: "absent" }));

    const hSeen = shannonEntropyBits(resSeen.probs);
    const hAbsent = shannonEntropyBits(resAbsent.probs);
    const expectedH = pSeen * hSeen + pAbsent * hAbsent;

    const ig = Math.max(0, currentH - expectedH);
    const reductionPct = currentH > 1e-6 ? Math.round((ig / currentH) * 1000) / 10 : 0;

    recs.push({
      signalId: sig.id,
      displayName: sig.displayName,
      agent: sig.agent,
      zone: sig.zone,
      baseRate: pSeen,
      infoGainBits: Number(ig.toFixed(4)),
      entropyReductionPct: reductionPct,
      currentEntropyBits: Number(currentH.toFixed(3)),
      expectedPostEntropyBits: Number(expectedH.toFixed(3)),
      topSiteIfSeen: resSeen.topSite,
      topProbIfSeen: resSeen.topProb,
      topSiteIfAbsent: resAbsent.topSite,
      topProbIfAbsent: resAbsent.topProb,
      coachPrompt: `Probe ${sig.zone} for ${sig.agent} ${sig.displayName}: Spotted → hit ${resSeen.topSite} (${Math.round(resSeen.topProb * 100)}%) | Absent → pivot ${resAbsent.topSite} (${Math.round(resAbsent.topProb * 100)}%).`,
    });
  }

  return recs.sort((a, b) => b.infoGainBits - a.infoGainBits);
}
