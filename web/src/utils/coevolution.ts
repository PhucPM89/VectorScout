import type { MapData, MiniReplay, TeamMapSection } from "../types";
import { closestCallout } from "./dijkstra";
import { COUNTER_UTIL_RADIUS, type CounterUtilityItem } from "./wargame";
import { runAdversarial5v5MonteCarlo } from "./monteCarlo5v5";

export interface CoEvoGenerationPoint {
  generation: number;
  blueGenomeLabel: string;
  redAdaptationLabel: string;
  naiveStratWinRate: number; // How badly naive Gen-1 anti-strat collapses against Red's counter-adaptation!
  evolvedSurvivorWinRate: number; // How well Co-Evolved Blue holds against Red's counter-adaptation!
  redAdaptedAnchors: Array<{ x: number; y: number; zone: string }>;
}

export interface CoEvolutionArmsRaceResult {
  generations: CoEvoGenerationPoint[];
  naiveGen1PeakWinRate: number;
  naiveCollapsedWinRate: number;
  survivorWorstCaseWinRate: number;
  survivorRegretShieldPct: number; // survivorWorstCase - naiveCollapsed
  survivorSite: string;
  survivorKit: CounterUtilityItem[];
  survivorPlayableReplay: MiniReplay;
  headline: string;
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates an adversarially adapted clone of the opponent's TeamMapSection where the Red AI Head Coach
 * physically shifts 2-3 defender anchors & traps to HARD-COUNTER Blue's favored execute site!
 */
function adaptRedDefenseAgainstSite(
  mapData: MapData,
  baseSection: TeamMapSection,
  targetSite: string,
  aggressionLevel: number,
  rng: () => number
): { adaptedSection: TeamMapSection; label: string; anchors: Array<{ x: number; y: number; zone: string }> } {
  const siteCoord = mapData.landmarks.sites[targetSite] || Object.values(mapData.landmarks.sites)[0];
  const baseSetup = baseSection.defensiveSetups[0];
  const origAnchors = baseSetup?.anchors || [];

  const adaptedAnchors = origAnchors.map((anc, idx) => {
    // Shift up to 3 defenders toward the attacked site to create an anti-strat crossfire stack!
    const pull = idx < Math.min(3, 1 + aggressionLevel) ? 0.55 + aggressionLevel * 0.12 : 0.15;
    const nx = anc.x + (siteCoord.x - anc.x) * Math.min(0.85, pull) + (rng() - 0.5) * 320;
    const ny = anc.y + (siteCoord.y - anc.y) * Math.min(0.85, pull) + (rng() - 0.5) * 320;
    return {
      ...anc,
      x: nx,
      y: ny,
      zone: closestCallout(mapData, nx, ny),
    };
  });

  const adaptedSection: TeamMapSection = {
    ...baseSection,
    defensiveSetups:
      baseSection.defensiveSetups.length > 0
        ? [{ ...baseSection.defensiveSetups[0], anchors: adaptedAnchors }, ...baseSection.defensiveSetups.slice(1)]
        : baseSection.defensiveSetups,
  };

  return {
    adaptedSection,
    label: `Red stacks ${targetSite} (${Math.min(3, 1 + aggressionLevel)} anchors + crossfire)`,
    anchors: adaptedAnchors.map((a) => ({ x: a.x, y: a.y, zone: a.zone })),
  };
}

/**
 * Generates a Blue tactical execute genome (target site + 3 counter-utility placements around chokepoints)
 */
function buildBlueGenome(
  mapData: MapData,
  siteKey: string,
  rng: () => number,
  genTag: string
): { path: Array<[number, number]>; kit: CounterUtilityItem[]; label: string } {
  const atk = mapData.landmarks.attackerSpawn;
  const site = mapData.landmarks.sites[siteKey] || Object.values(mapData.landmarks.sites)[0];
  const midX = atk.x + (site.x - atk.x) * 0.56 + (rng() - 0.5) * 520;
  const midY = atk.y + (site.y - atk.y) * 0.56 + (rng() - 0.5) * 520;
  const path: Array<[number, number]> = [
    [atk.x, atk.y],
    [midX, midY],
    [site.x, site.y],
  ];

  // Genome encodes Smoke (choke cut), Recon (backsite reveal), and Clear (trap neutralizer)
  const smokeX = site.x + (atk.x - site.x) * 0.25 + (rng() - 0.5) * 280;
  const smokeY = site.y + (atk.y - site.y) * 0.25 + (rng() - 0.5) * 280;
  const reconX = site.x + (rng() - 0.5) * 340;
  const reconY = site.y + (rng() - 0.5) * 340;
  const clearX = midX + (site.x - midX) * 0.45;
  const clearY = midY + (site.y - midY) * 0.45;

  const kit: CounterUtilityItem[] = [
    {
      id: `evo-${genTag}-smoke`,
      kind: "smoke",
      x: smokeX,
      y: smokeY,
      radiusWorld: COUNTER_UTIL_RADIUS.smoke,
      callout: closestCallout(mapData, smokeX, smokeY),
    },
    {
      id: `evo-${genTag}-recon`,
      kind: "recon",
      x: reconX,
      y: reconY,
      radiusWorld: COUNTER_UTIL_RADIUS.recon,
      callout: closestCallout(mapData, reconX, reconY),
    },
    {
      id: `evo-${genTag}-clear`,
      kind: "clear",
      x: clearX,
      y: clearY,
      radiusWorld: COUNTER_UTIL_RADIUS.clear,
      callout: closestCallout(mapData, clearX, clearY),
    },
  ];

  return {
    path,
    kit,
    label: `Site ${siteKey} Split (${kit[0].callout} Smoke + ${kit[1].callout} Recon)`,
  };
}

/**
 * 6-GENERATION RED-vs-BLUE CO-EVOLUTIONARY TACTICAL ARMS RACE (VectorScout v11)
 *
 * Solves the deepest flaw of static anti-stratting: "What happens AFTER the opponent's coach
 * notices our anti-strat and hard-counters it mid-half?"
 * Runs alternating Blue Strat Evolution vs Red Defender Adaptation over 6 generations on real
 * 2.5D Riot map geometry, discovering the Nash-Resilient "ANTI-ANTI-STRAT SURVIVOR"!
 */
export function runCoEvolutionArmsRace(
  mapData: MapData,
  defSection: TeamMapSection,
  initialPath: Array<[number, number]>,
  initialKit: CounterUtilityItem[]
): CoEvolutionArmsRaceResult {
  const rng = makeRng(20270112);
  const siteKeys = Object.keys(mapData.landmarks.sites);
  const primarySite = siteKeys[0] || "A";

  // 1. Evaluate Naive Gen-1 Strat against static GRID Setup Alpha
  const naiveStatic = runAdversarial5v5MonteCarlo(mapData, defSection, initialPath, initialKit, 48, true);
  const naiveGen1PeakWinRate = naiveStatic.attackWinRate;

  // Determine which site initialPath attacks so Red can hard-counter it!
  const endPt = initialPath[initialPath.length - 1] || [mapData.landmarks.sites[primarySite].x, mapData.landmarks.sites[primarySite].y];
  let naiveSite = primarySite;
  let bestD = Infinity;
  for (const sk of siteKeys) {
    const sc = mapData.landmarks.sites[sk];
    const d = Math.hypot(sc.x - endPt[0], sc.y - endPt[1]);
    if (d < bestD) {
      bestD = d;
      naiveSite = sk;
    }
  }

  // Generate pool of candidate Blue genomes across ALL sites (so Blue can evolve counter-adaptations!)
  const bluePool = siteKeys.flatMap((sk) => [
    buildBlueGenome(mapData, sk, rng, `${sk}1`),
    buildBlueGenome(mapData, sk, rng, `${sk}2`),
  ]);

  // Precompute invariant static GRID defense scores ONCE (eliminates 5x redundant recomputation across 6 gens)
  const staticWinRates = bluePool.map(
    (cand) => runAdversarial5v5MonteCarlo(mapData, defSection, cand.path, cand.kit, 32, true).attackWinRate
  );

  const generations: CoEvoGenerationPoint[] = [];
  let redTargetSite = naiveSite;
  let currentRed = adaptRedDefenseAgainstSite(mapData, defSection, redTargetSite, 0, rng);
  let bestSurvivor = bluePool[0];
  let bestSurvivorWorstCase = 0;
  let naiveWorstCase = naiveGen1PeakWinRate;
  let finalReplay: MiniReplay = naiveStatic.playableSimReplay;

  // Run 6 Generations of alternating Co-Evolution
  for (let gen = 1; gen <= 6; gen++) {
    // Red Head Coach adapts defense to punish the most recent dominant Blue site!
    currentRed = adaptRedDefenseAgainstSite(
      mapData,
      defSection,
      redTargetSite,
      Math.min(3, Math.ceil(gen / 2)),
      rng
    );

    // Measure how badly the Naive Gen-1 static strat performs against adapted Red
    const naiveVsAdapted = runAdversarial5v5MonteCarlo(
      mapData,
      currentRed.adaptedSection,
      initialPath,
      initialKit,
      36,
      true
    );
    if (naiveVsAdapted.attackWinRate < naiveWorstCase) {
      naiveWorstCase = naiveVsAdapted.attackWinRate;
    }

    // Blue evolves: evaluate candidate genomes against BOTH base GRID defense AND adapted Red defense
    // (Minimax fitness = min(vsStatic, vsAdapted) -> selects true Anti-Anti-Strat Survivors!)
    let genBestScore = -1;
    let genBestGenome = bluePool[0];
    let genBestMc = naiveVsAdapted;

    for (let ci = 0; ci < bluePool.length; ci++) {
      const cand = bluePool[ci];
      const mcAdapted = runAdversarial5v5MonteCarlo(
        mapData,
        currentRed.adaptedSection,
        cand.path,
        cand.kit,
        32,
        true
      );
      const minimaxFit = Math.min(mcAdapted.attackWinRate, staticWinRates[ci]);
      if (minimaxFit > genBestScore) {
        genBestScore = minimaxFit;
        genBestGenome = cand;
        genBestMc = mcAdapted;
      }
    }

    if (genBestScore >= bestSurvivorWorstCase) {
      bestSurvivorWorstCase = genBestScore;
      bestSurvivor = genBestGenome;
      finalReplay = {
        ...genBestMc.playableSimReplay,
        replayId: "sim-coevo-survivor",
        opponent: `${defSection.map.toUpperCase()} Gen-${gen} Nash Survivor`,
        event: "VectorScout v11 Co-Evolution Arms Race",
      };
    }

    generations.push({
      generation: gen,
      blueGenomeLabel: genBestGenome.label,
      redAdaptationLabel: currentRed.label,
      naiveStratWinRate: naiveVsAdapted.attackWinRate,
      evolvedSurvivorWinRate: genBestScore,
      redAdaptedAnchors: currentRed.anchors,
    });

    // Next generation Red shifts counter-focus to the site Blue just evolved!
    const nextSiteMatch = siteKeys.find((sk) => genBestGenome.label.startsWith(`Site ${sk}`));
    redTargetSite = nextSiteMatch || siteKeys[gen % siteKeys.length];
  }

  const survivorSite =
    siteKeys.find((sk) => bestSurvivor.label.startsWith(`Site ${sk}`)) || primarySite;
  const survivorRegretShieldPct = Number(
    ((bestSurvivorWorstCase - naiveWorstCase) * 100).toFixed(1)
  );

  return {
    generations,
    naiveGen1PeakWinRate,
    naiveCollapsedWinRate: naiveWorstCase,
    survivorWorstCaseWinRate: bestSurvivorWorstCase,
    survivorRegretShieldPct,
    survivorSite,
    survivorKit: bestSurvivor.kit,
    survivorPlayableReplay: finalReplay,
    headline: `Naive Gen-1 strat drops to ${Math.round(naiveWorstCase * 100)}% under Red adaptation — Co-Evolved Site ${survivorSite} Survivor holds ${Math.round(bestSurvivorWorstCase * 100)}% floor (+${Math.max(0, survivorRegretShieldPct)}% shield)!`,
  };
}
