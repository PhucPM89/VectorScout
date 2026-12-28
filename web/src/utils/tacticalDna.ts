import type { TeamIndexEntry } from "../types";

export interface TacticalDnaTwin {
  teamId: string;
  name: string;
  circuit: "VCT Tier 1" | "Game Changers";
  similarityPct: number;
  sharedMaps: string[];
  games: number;
  transferNote: string;
}

const ALL_POOL_MAPS = [
  "abyss",
  "ascent",
  "bind",
  "breeze",
  "corrode",
  "fracture",
  "haven",
  "icebox",
  "lotus",
  "pearl",
  "split",
  "sunset",
];

function buildFeatureVector(t: TeamIndexEntry): number[] {
  const mapSet = new Set((t.maps ?? []).map((m) => m.toLowerCase()));
  const mapVec = ALL_POOL_MAPS.map((m) => (mapSet.has(m) ? 1 : 0));
  const roundsPerGame = Math.min(26, t.rounds / Math.max(1, t.games)) / 26;
  const gameDepth = Math.log1p(t.games) / Math.log1p(80);
  const eventBreadth = Math.min(1, (t.events?.length ?? 1) / 5);
  const patchSpan = Math.min(1, (t.patches?.length ?? 1) / 8);
  const circuitFlag = t.circuit === "VCT Tier 1" ? 0.85 : 0.35;
  return [...mapVec, roundsPerGame * 1.8, gameDepth * 1.4, eventBreadth * 1.1, patchSpan * 0.9, circuitFlag];
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na <= 1e-12 || nb <= 1e-12) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(na) * Math.sqrt(nb))));
}

/**
 * Finds the Top-K Spectral Tactical DNA Twins across all 42 VCT + Game Changers teams.
 * Solves low-sample sparsity for Game Changers rosters by identifying high-sample Tier-1/GC
 * strategic twins sharing map-pool & round-length fingerprints for Empirical-Bayes prior transfer.
 */
export function findTacticalDnaTwins(
  targetTeamId: string,
  allTeams: TeamIndexEntry[],
  topK = 3
): TacticalDnaTwin[] {
  const target = allTeams.find((t) => t.teamId === targetTeamId);
  if (!target) return [];

  const targetVec = buildFeatureVector(target);
  const targetMaps = new Set(target.maps ?? []);

  return allTeams
    .filter((t) => t.teamId !== targetTeamId && t.games >= 4)
    .map((cand) => {
      const sim = cosineSimilarity(targetVec, buildFeatureVector(cand));
      const sharedMaps = (cand.maps ?? []).filter((m) => targetMaps.has(m));
      const transferNote =
        target.circuit === "Game Changers" && cand.circuit === "VCT Tier 1"
          ? `VCT Transfer Prior (${cand.games}g) for sparse GC prep`
          : `Shared ${sharedMaps.length}-map pool twin (${cand.games}g)`;
      return {
        teamId: cand.teamId,
        name: cand.name,
        circuit: cand.circuit,
        similarityPct: Math.round(sim * 100),
        sharedMaps,
        games: cand.games,
        transferNote,
      };
    })
    .sort((a, b) => b.similarityPct - a.similarityPct || b.games - a.games)
    .slice(0, topK);
}
