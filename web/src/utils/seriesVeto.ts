import type { TeamDossier, TeamMapSection } from "../types";

export interface MapVetoRow {
  map: string;
  c9Games: number;
  oppGames: number;
  c9Rounds: number;
  oppRounds: number;
  c9WinRate: number; // empirical shrunk round WR 0..1
  oppWinRate: number;
  edgePct: number; // (c9WinRate - oppWinRate) * 100
  lowSample: boolean;
  verdict: "C9_PICK" | "C9_BAN" | "OPP_PICK" | "DECIDER" | "LOW_SAMPLE";
  topOppHabit: string;
}

export interface Bo3VetoPlan {
  c9Name: string;
  oppName: string;
  recommendedC9Ban: MapVetoRow | null;
  recommendedC9Pick: MapVetoRow | null;
  expectedOppBan: MapVetoRow | null;
  expectedOppPick: MapVetoRow | null;
  deciders: MapVetoRow[];
  rows: MapVetoRow[];
}

function shrunkRoundWR(sec?: TeamMapSection): { wr: number; rounds: number; games: number } {
  if (!sec) return { wr: 0.5, rounds: 0, games: 0 };
  const rounds = sec.defRounds + sec.atkRounds;
  const wins = sec.defWinRate * sec.defRounds + sec.atkWinRate * sec.atkRounds;
  // Beta(12, 12) shrinkage prevents 1-map flukes from hijacking Bo3 veto recommendations
  const wr = (wins + 12) / (rounds + 24);
  return { wr, rounds, games: sec.games };
}

/**
 * Multi-Map Bo3 Series Veto & Ban/Pick Advisor (VectorScout v4.0)
 * Computes Empirical-Bayes shrunk map edge between Cloud9 and any scouted opponent,
 * explicitly abstaining/flagging maps with < 2 pro maps recorded.
 */
export function computeBo3VetoPlan(
  c9Dossier: TeamDossier,
  oppDossier: TeamDossier
): Bo3VetoPlan {
  const allMaps = Array.from(
    new Set([...Object.keys(c9Dossier.maps), ...Object.keys(oppDossier.maps)])
  ).sort();

  const rows: MapVetoRow[] = allMaps.map((map) => {
    const c9Sec = c9Dossier.maps[map];
    const oppSec = oppDossier.maps[map];
    const c9 = shrunkRoundWR(c9Sec);
    const opp = shrunkRoundWR(oppSec);
    const edgePct = Number(((c9.wr - opp.wr) * 100).toFixed(1));
    const lowSample = c9.games < 2 || opp.games < 2;
    const topOppHabit =
      oppSec?.callouts?.[0]?.headline ??
      (opp.games > 0 ? `${opp.games} maps archived (${opp.rounds} rds)` : "No opponent VODs in dataset");
    return {
      map,
      c9Games: c9.games,
      oppGames: opp.games,
      c9Rounds: c9.rounds,
      oppRounds: opp.rounds,
      c9WinRate: Number(c9.wr.toFixed(3)),
      oppWinRate: Number(opp.wr.toFixed(3)),
      edgePct,
      lowSample,
      verdict: lowSample ? "LOW_SAMPLE" : "DECIDER",
      topOppHabit,
    };
  });

  // Sort by C9 edge descending
  rows.sort((a, b) => b.edgePct - a.edgePct);

  const used = new Set<string>();

  // 1) Recommended C9 Ban: worst edge where opponent actually plays the map (>= 2 games)
  const banCandidates = [...rows].reverse().filter((r) => r.oppGames >= 2);
  const recommendedC9Ban = banCandidates[0] ?? rows[rows.length - 1] ?? null;
  if (recommendedC9Ban) {
    recommendedC9Ban.verdict = "C9_BAN";
    used.add(recommendedC9Ban.map);
  }

  // 2) Expected Opp Ban: highest C9 comfort/WR map still open
  const oppBanCand = rows.filter((r) => !used.has(r.map) && r.c9Games >= 2);
  const expectedOppBan = oppBanCand[0] ?? null;
  if (expectedOppBan) {
    used.add(expectedOppBan.map);
  }

  // 3) Recommended C9 Pick: best remaining positive-edge map where C9 has >= 2 games
  const c9PickCand = rows.filter((r) => !used.has(r.map) && r.c9Games >= 2);
  const recommendedC9Pick = c9PickCand[0] ?? rows.find((r) => !used.has(r.map)) ?? null;
  if (recommendedC9Pick) {
    recommendedC9Pick.verdict = "C9_PICK";
    used.add(recommendedC9Pick.map);
  }

  // 4) Expected Opp Pick: lowest remaining edge where opponent has >= 2 games
  const oppPickCand = [...rows].reverse().filter((r) => !used.has(r.map) && r.oppGames >= 2);
  const expectedOppPick = oppPickCand[0] ?? null;
  if (expectedOppPick) {
    expectedOppPick.verdict = "OPP_PICK";
    used.add(expectedOppPick.map);
  }

  const deciders = rows.filter((r) => !used.has(r.map));

  return {
    c9Name: c9Dossier.name,
    oppName: oppDossier.name,
    recommendedC9Ban,
    recommendedC9Pick,
    expectedOppBan,
    expectedOppPick,
    deciders,
    rows,
  };
}
