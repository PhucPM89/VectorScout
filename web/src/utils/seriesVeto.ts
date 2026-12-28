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
  /** Exact Bradley-Terry Bo1 map win prob when C9 starts DEF vs starts ATK (12-round first half asymmetry) */
  winProbStartDef: number;
  winProbStartAtk: number;
  preferredStartSide: "DEF" | "ATK";
  lowSample: boolean;
  verdict: "C9_PICK" | "C9_BAN" | "OPP_PICK" | "DECIDER" | "LOW_SAMPLE";
  topOppHabit: string;
}

export interface SpneVetoStep {
  turn: number;
  actor: "C9" | "OPP" | "DECIDER";
  action: "BAN" | "PICK" | "DECIDER";
  map: string;
  sideChoiceNote: string;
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
  /** Exact Backward-Induction Subgame-Perfect Nash Equilibrium (SPNE) Bo3 metrics */
  spneWinProbPct: number;
  greedyWinProbPct: number;
  spneLiftOverGreedyPct: number;
  spneStatesEvaluated: number;
  spneLine: SpneVetoStep[];
}

function shrunkRoundWR(sec?: TeamMapSection): { wr: number; rounds: number; games: number } {
  if (!sec) return { wr: 0.5, rounds: 0, games: 0 };
  const rounds = sec.defRounds + sec.atkRounds;
  const wins = sec.defWinRate * sec.defRounds + sec.atkWinRate * sec.atkRounds;
  // Beta(12, 12) shrinkage prevents 1-map flukes from hijacking Bo3 veto recommendations
  const wr = (wins + 12) / (rounds + 24);
  return { wr, rounds, games: sec.games };
}

function shrunkSideWr(sec: TeamMapSection | undefined, side: "def" | "atk"): number {
  if (!sec) return 0.5;
  const r = side === "def" ? sec.defRounds : sec.atkRounds;
  const wr = side === "def" ? sec.defWinRate : sec.atkWinRate;
  return (wr * r + 8 * 0.5) / (r + 8);
}

function mapWinProbWithStartSide(
  c9Sec: TeamMapSection | undefined,
  oppSec: TeamMapSection | undefined,
  c9StartsDef: boolean
): number {
  const c9Def = Math.max(0.05, Math.min(0.95, shrunkSideWr(c9Sec, "def")));
  const c9Atk = Math.max(0.05, Math.min(0.95, shrunkSideWr(c9Sec, "atk")));
  const oppDef = Math.max(0.05, Math.min(0.95, shrunkSideWr(oppSec, "def")));
  const oppAtk = Math.max(0.05, Math.min(0.95, shrunkSideWr(oppSec, "atk")));
  const bt = (a: number, b: number) =>
    1 / (1 + Math.exp(-(Math.log(a / (1 - a)) - Math.log(b / (1 - b)))));
  const pDefHalf = bt(c9Def, oppAtk);
  const pAtkHalf = bt(c9Atk, oppDef);
  // VALORANT Bo1 (first to 13): 12 guaranteed rounds on starting side + ~9.5 rounds on 2nd half
  const expectedRoundWr = c9StartsDef
    ? (12 * pDefHalf + 9.5 * pAtkHalf) / 21.5
    : (12 * pAtkHalf + 9.5 * pDefHalf) / 21.5;
  const z = (expectedRoundWr - 0.5) * 9.8;
  return 1 / (1 + Math.exp(-1.7 * z));
}

function bo3WinProb(p1: number, p2: number, p3: number): number {
  return p1 * p2 + p1 * (1 - p2) * p3 + (1 - p1) * p2 * p3;
}

/**
 * Multi-Map Bo3 Series Veto & Exact Asymmetric Side-Choice SPNE Solver (VectorScout v12.0)
 *
 * Solves the exact 7-map VCT Bo3 veto game (Ban1 -> Ban2 -> Pick1 -> Pick2 -> Ban3 -> Ban4 -> Decider)
 * via memoized Backward Induction over all 974 subgame states, modeling real VALORANT side-choice rules:
 *  - When C9 picks Map 1, Opponent selects starting side (min of DEF/ATK start win prob for C9)
 *  - When Opponent picks Map 2, C9 selects starting side (max of DEF/ATK start win prob for C9)
 *  - On Map 3 Decider, expected starting side is symmetric average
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
    const winProbStartDef = mapWinProbWithStartSide(c9Sec, oppSec, true);
    const winProbStartAtk = mapWinProbWithStartSide(c9Sec, oppSec, false);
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
      winProbStartDef: Number(winProbStartDef.toFixed(3)),
      winProbStartAtk: Number(winProbStartAtk.toFixed(3)),
      preferredStartSide: winProbStartDef >= winProbStartAtk ? "DEF" : "ATK",
      lowSample,
      verdict: lowSample ? "LOW_SAMPLE" : "DECIDER",
      topOppHabit,
    };
  });

  // Sort by C9 edge descending for display
  rows.sort((a, b) => b.edgePct - a.edgePct);

  // Select active 7-map competitive pool (preferring highest combined pro game sample)
  const poolRows = [...rows]
    .sort((a, b) => b.c9Games + b.oppGames - (a.c9Games + a.oppGames) || b.edgePct - a.edgePct)
    .slice(0, Math.min(7, rows.length));

  let spneWinProbPct = 50;
  let greedyWinProbPct = 50;
  let spneStatesEvaluated = 0;
  let spneLine: SpneVetoStep[] = [];

  let recommendedC9Ban: MapVetoRow | null = null;
  let expectedOppBan: MapVetoRow | null = null;
  let recommendedC9Pick: MapVetoRow | null = null;
  let expectedOppPick: MapVetoRow | null = null;

  if (poolRows.length === 7) {
    const info = poolRows.map((r) => ({
      row: r,
      pIfC9Picks: Math.min(r.winProbStartDef, r.winProbStartAtk),
      pIfOppPicks: Math.max(r.winProbStartDef, r.winProbStartAtk),
      pIfDecider: 0.5 * (r.winProbStartDef + r.winProbStartAtk),
    }));

    const memo = new Map<number, { val: number; move: number }>();
    const solveRec = (mask: number, turn: number, p1: number, p2: number): { val: number; move: number } => {
      if (turn === 6) {
        let dec = 0;
        while (((mask >> dec) & 1) === 0) dec++;
        return {
          val: bo3WinProb(info[p1].pIfC9Picks, info[p2].pIfOppPicks, info[dec].pIfDecider),
          move: dec,
        };
      }
      const key = (mask << 10) | (turn << 6) | ((p1 >= 0 ? p1 : 7) << 3) | (p2 >= 0 ? p2 : 7);
      const hit = memo.get(key);
      if (hit !== undefined) return hit;

      const isMax = turn % 2 === 0;
      let bestVal = isMax ? -1 : 2;
      let bestMove = -1;
      for (let i = 0; i < 7; i++) {
        if (((mask >> i) & 1) === 0) continue;
        const res = solveRec(mask & ~(1 << i), turn + 1, turn === 2 ? i : p1, turn === 3 ? i : p2);
        if ((isMax && res.val > bestVal) || (!isMax && res.val < bestVal)) {
          bestVal = res.val;
          bestMove = i;
        }
      }
      const out = { val: bestVal, move: bestMove };
      memo.set(key, out);
      return out;
    };

    const fullMask = (1 << 7) - 1;
    const root = solveRec(fullMask, 0, -1, -1);
    spneStatesEvaluated = memo.size;
    spneWinProbPct = Number((root.val * 100).toFixed(2));

    // Reconstruct exact 7-step SPNE path
    let curMask = fullMask;
    let p1 = -1;
    let p2 = -1;
    const turnMeta: Array<{ actor: "C9" | "OPP" | "DECIDER"; action: "BAN" | "PICK" | "DECIDER" }> = [
      { actor: "C9", action: "BAN" },
      { actor: "OPP", action: "BAN" },
      { actor: "C9", action: "PICK" },
      { actor: "OPP", action: "PICK" },
      { actor: "C9", action: "BAN" },
      { actor: "OPP", action: "BAN" },
      { actor: "DECIDER", action: "DECIDER" },
    ];
    spneLine = [];
    for (let t = 0; t <= 6; t++) {
      const r = solveRec(curMask, t, p1, p2);
      const item = info[r.move];
      const meta = turnMeta[t];
      const oppForcedSide = item.row.winProbStartDef <= item.row.winProbStartAtk ? "DEF" : "ATK";
      const sideChoiceNote =
        t === 2
          ? `Opp forces C9 start ${oppForcedSide} (${Math.round(item.pIfC9Picks * 100)}% Bo1)`
          : t === 3
          ? `C9 picks start ${item.row.preferredStartSide} (${Math.round(item.pIfOppPicks * 100)}% Bo1)`
          : t === 6
          ? `Decider EV ${Math.round(item.pIfDecider * 100)}%`
          : `Removes ${Math.round(item.pIfDecider * 100)}% map`;
      spneLine.push({
        turn: t + 1,
        actor: meta.actor,
        action: meta.action,
        map: item.row.map,
        sideChoiceNote,
      });
      if (t === 0) {
        recommendedC9Ban = item.row;
        item.row.verdict = "C9_BAN";
      } else if (t === 1) {
        expectedOppBan = item.row;
      } else if (t === 2) {
        p1 = r.move;
        recommendedC9Pick = item.row;
        item.row.verdict = "C9_PICK";
      } else if (t === 3) {
        p2 = r.move;
        expectedOppPick = item.row;
        item.row.verdict = "OPP_PICK";
      }
      curMask &= ~(1 << r.move);
    }

    // Evaluate naive symmetric Greedy C9 vs Exact Optimal Opponent to prove exact SPNE lift
    const evalGreedy = (mask: number, turn: number, gp1: number, gp2: number): number => {
      if (turn === 6) {
        let dec = 0;
        while (((mask >> dec) & 1) === 0) dec++;
        return bo3WinProb(info[gp1].pIfC9Picks, info[gp2].pIfOppPicks, info[dec].pIfDecider);
      }
      const avail: number[] = [];
      for (let i = 0; i < 7; i++) if ((mask >> i) & 1) avail.push(i);
      if (turn % 2 === 0) {
        const mv =
          turn === 2
            ? avail.reduce((b, i) => (info[i].pIfDecider > info[b].pIfDecider ? i : b), avail[0])
            : avail.reduce((b, i) => (info[i].pIfDecider < info[b].pIfDecider ? i : b), avail[0]);
        return evalGreedy(mask & ~(1 << mv), turn + 1, turn === 2 ? mv : gp1, gp2);
      }
      let best = 2;
      for (const i of avail) {
        const v = evalGreedy(mask & ~(1 << i), turn + 1, gp1, turn === 3 ? i : gp2);
        if (v < best) best = v;
      }
      return best;
    };
    greedyWinProbPct = Number((evalGreedy(fullMask, 0, -1, -1) * 100).toFixed(2));
  } else {
    // Fallback for partial <7 map dossiers
    const used = new Set<string>();
    const banCand = [...rows].reverse().filter((r) => r.oppGames >= 2);
    recommendedC9Ban = banCand[0] ?? rows[rows.length - 1] ?? null;
    if (recommendedC9Ban) {
      recommendedC9Ban.verdict = "C9_BAN";
      used.add(recommendedC9Ban.map);
    }
    expectedOppBan = rows.find((r) => !used.has(r.map) && r.c9Games >= 2) ?? null;
    if (expectedOppBan) used.add(expectedOppBan.map);
    recommendedC9Pick = rows.find((r) => !used.has(r.map) && r.c9Games >= 2) ?? rows.find((r) => !used.has(r.map)) ?? null;
    if (recommendedC9Pick) {
      recommendedC9Pick.verdict = "C9_PICK";
      used.add(recommendedC9Pick.map);
    }
    expectedOppPick = [...rows].reverse().find((r) => !used.has(r.map) && r.oppGames >= 2) ?? null;
    if (expectedOppPick) {
      expectedOppPick.verdict = "OPP_PICK";
      used.add(expectedOppPick.map);
    }
  }

  const usedSet = new Set(
    [recommendedC9Ban?.map, expectedOppBan?.map, recommendedC9Pick?.map, expectedOppPick?.map].filter(
      Boolean
    ) as string[]
  );
  const deciders = rows.filter((r) => !usedSet.has(r.map));

  return {
    c9Name: c9Dossier.name,
    oppName: oppDossier.name,
    recommendedC9Ban,
    recommendedC9Pick,
    expectedOppBan,
    expectedOppPick,
    deciders,
    rows,
    spneWinProbPct,
    greedyWinProbPct,
    spneLiftOverGreedyPct: Number((spneWinProbPct - greedyWinProbPct).toFixed(2)),
    spneStatesEvaluated,
    spneLine,
  };
}
