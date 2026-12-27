import type { MapData, MiniReplay, TeamMapSection } from "../types";
import { closestCallout } from "./dijkstra";
import {
  COUNTER_UTIL_RADIUS,
  isBlockedByMapWall,
  isBlockedBySmoke,
  type CounterUtilityItem,
} from "./wargame";

export type ForkInterventionKind = "smoke_kill_angle" | "site_pivot_call" | "flash_trade_swing";

export interface ParallelRealityForkResult {
  forkSec: number;
  intervention: ForkInterventionKind;
  interventionLabel: string;
  originalKillSummary: string;
  originalKillPrevented: boolean;
  realWinner: "attacker" | "defender";
  forkedAttackerWinRate: number;
  forkedSurvivalRate: number;
  /** Full playable MiniReplay: EXACT real GRID pro tracks for [0..forkSec], then FORKED reality [forkSec..25s]! */
  forkedReplay: MiniReplay;
  /** Original real GRID pro positions after forkSec for ghost comparison */
  originalPostForkKills: number;
  forkedAvgPostForkDeaths: number;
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

function interpolateTrack(track: Array<[number, number, number]>, tSec: number): [number, number] {
  if (!track || track.length === 0) return [0, 0];
  if (tSec <= track[0][0]) return [track[0][1], track[0][2]];
  for (let i = 1; i < track.length; i++) {
    if (track[i][0] >= tSec) {
      const prev = track[i - 1];
      const curr = track[i];
      const span = Math.max(1e-3, curr[0] - prev[0]);
      const frac = Math.max(0, Math.min(1, (tSec - prev[0]) / span));
      return [prev[1] + (curr[1] - prev[1]) * frac, prev[2] + (curr[2] - prev[2]) * frac];
    }
  }
  const last = track[track.length - 1];
  return [last[1], last[2]];
}

function stepSafe(
  mapData: MapData,
  ax: number,
  ay: number,
  tx: number,
  ty: number,
  maxStep: number
): [number, number] {
  const dx = tx - ax;
  const dy = ty - ay;
  const d = Math.hypot(dx, dy);
  if (d < 1e-3) return [ax, ay];
  const s = Math.min(d, maxStep);
  const nx = ax + (dx / d) * s;
  const ny = ay + (dy / d) * s;
  if (!isBlockedByMapWall(mapData, ax, ay, nx, ny)) return [nx, ny];
  const px = ax + (-dy / d) * s * 0.6;
  const py = ay + (dx / d) * s * 0.6;
  if (!isBlockedByMapWall(mapData, ax, ay, px, py)) return [px, py];
  return [ax, ay];
}

/**
 * REAL-PRO-ROUND "PARALLEL TIMELINE FORK" ENGINE (VectorScout v12)
 *
 * Takes ANY real archived GRID pro round (`realReplay`), freezes exact real pro player positions
 * at second `forkSec`, injects a coach intervention (Smoke blocking the real killer's exact angle,
 * Site Pivot call to the alternate bomb site, or Flash-Trade swing), and simulates the parallel
 * universe forward on real 2.5D Riot map geometry!
 */
export function forkRealProRound(
  mapData: MapData,
  _defSection: TeamMapSection,
  realReplay: MiniReplay,
  forkSec: number,
  intervention: ForkInterventionKind,
  extraCounterUtil: CounterUtilityItem[] = []
): ParallelRealityForkResult {
  const clampedFork = Math.max(1, Math.min(16, Math.round(forkSec)));

  // Find the first real GRID kill occurring AT or AFTER forkSec so we can target/prevent it!
  const targetKill =
    realReplay.kills.find((k) => k.t >= clampedFork) || realReplay.kills[0] || null;
  const originalPostForkKills = realReplay.kills.filter((k) => k.t >= clampedFork).length;

  const sites = Object.entries(mapData.landmarks.sites);
  const defaultSite = sites[0]?.[1] || { x: 0, y: 0 };

  // Build injected counterfactual smoke/flash right at the real killer's sightline!
  const injectedSmokes: CounterUtilityItem[] = [...extraCounterUtil.filter((u) => u.kind === "smoke")];
  let interventionLabel = "";
  let pivotTarget: [number, number] = [defaultSite.x, defaultSite.y];

  if (intervention === "smoke_kill_angle") {
    const mx = targetKill ? (targetKill.kx + targetKill.vx) * 0.5 : defaultSite.x;
    const my = targetKill ? (targetKill.ky + targetKill.vy) * 0.5 : defaultSite.y;
    const callout = closestCallout(mapData, mx, my);
    injectedSmokes.push({
      id: "fork-smoke",
      kind: "smoke",
      x: mx,
      y: my,
      radiusWorld: COUNTER_UTIL_RADIUS.smoke * 1.15,
      callout,
    });
    interventionLabel = targetKill
      ? `Counter-Smoke @ ${callout} (cuts ${targetKill.weapon} kill LOS)`
      : `Counter-Smoke @ ${callout} (cuts anchor crossfire LOS)`;
    if (realReplay.plant) pivotTarget = [realReplay.plant.x, realReplay.plant.y];
  } else if (intervention === "site_pivot_call") {
    // Redirect attackers toward the FURTHEST alternate bomb site away from the ambush!
    const refX = targetKill ? targetKill.kx : defaultSite.x;
    const refY = targetKill ? targetKill.ky : defaultSite.y;
    let bestSite = sites[0];
    let bestDist = -1;
    for (const s of sites) {
      const d = Math.hypot(s[1].x - refX, s[1].y - refY);
      if (d > bestDist) {
        bestDist = d;
        bestSite = s;
      }
    }
    pivotTarget = bestSite ? [bestSite[1].x, bestSite[1].y] : [defaultSite.x, defaultSite.y];
    interventionLabel = `IGL Mid-Round Pivot → Site ${bestSite?.[0] || "ALT"}`;
  } else {
    interventionLabel = `Coordinated Flash + Double-Swing Trade (+26% duel edge)`;
    if (realReplay.plant) pivotTarget = [realReplay.plant.x, realReplay.plant.y];
  }

  const rng = makeRng(clampedFork * 997 + intervention.length * 131);
  const rollouts = 64;
  let atkWins = 0;
  let preventedCount = 0;
  let postDeathsSum = 0;
  let repReplay: MiniReplay | null = null;

  for (let r = 0; r < rollouts; r++) {
    const record = r === 0;
    // Initialize every real pro player from their EXACT real GRID telemetry at t = forkSec!
    const agents = Object.entries(realReplay.players).map(([pid, info]) => {
      const [x, y] = interpolateTrack(realReplay.tracks[pid], clampedFork);
      const alreadyDead = realReplay.kills.some((k) => k.t < clampedFork && k.victimPid === pid);
      return {
        pid,
        ...info,
        x,
        y,
        alive: !alreadyDead,
      };
    });

    const tracks: Record<string, Array<[number, number, number]>> = {};
    const kills: MiniReplay["kills"] = realReplay.kills.filter((k) => k.t < clampedFork);
    const casts: MiniReplay["casts"] = realReplay.casts.filter((c) => c.t < clampedFork);

    if (record) {
      for (const ag of agents) {
        const hist = (realReplay.tracks[ag.pid] || []).filter(([t]) => t <= clampedFork);
        tracks[ag.pid] = hist.length > 0 ? hist.map((p) => [...p] as [number, number, number]) : [[0, ag.x, ag.y]];
      }
      for (const sm of injectedSmokes) {
        casts.push({
          t: clampedFork,
          tid: "fork-coach",
          side: "attacker",
          ab: "FORK SMOKE",
          cat: "smoke",
          ox: agCentroid(agents, "attacker")[0],
          oy: agCentroid(agents, "attacker")[1],
          px: sm.x,
          py: sm.y,
          vx: sm.x,
          vy: sm.y,
        });
      }
    }

    let planted = Boolean(realReplay.plant && realReplay.plant.t < clampedFork);
    let plantPt = realReplay.plant || null;
    let postForkDeaths = 0;

    for (let sec = clampedFork + 1; sec <= 24; sec++) {
      const atks = agents.filter((a) => a.side === "attacker" && a.alive);
      const defs = agents.filter((d) => d.side === "defender" && d.alive);
      if (atks.length === 0 || defs.length === 0) break;

      // Move attackers toward pivotTarget (or flank) & defenders rotate toward attacker centroid!
      const [acx, acy] = agCentroid(agents, "attacker");
      for (const a of atks) {
        const [nx, ny] = stepSafe(mapData, a.x, a.y, pivotTarget[0], pivotTarget[1], 490);
        a.x = nx;
        a.y = ny;
      }
      for (const d of defs) {
        const [nx, ny] = stepSafe(mapData, d.x, d.y, acx, acy, 380);
        d.x = nx;
        d.y = ny;
      }

      // Resolve 2.5D raycast + smoke-occluded engagements in the Forked Timeline
      for (const a of atks) {
        if (!a.alive) continue;
        for (const d of defs) {
          if (!d.alive) continue;
          const dist = Math.hypot(a.x - d.x, a.y - d.y);
          if (dist > 2200) continue;
          if (isBlockedByMapWall(mapData, a.x, a.y, d.x, d.y)) continue;
          if (isBlockedBySmoke(a.x, a.y, d.x, d.y, injectedSmokes)) continue;

          let atkOdds = 0.48;
          if (intervention === "flash_trade_swing") atkOdds += 0.24;
          if (intervention === "smoke_kill_angle") atkOdds += 0.14;
          if (intervention === "site_pivot_call") atkOdds += 0.12;
          if (rng() < 0.45) {
            if (rng() < atkOdds) {
              d.alive = false;
              if (record) {
                kills.push({
                  t: sec,
                  killerTid: a.tid,
                  killerPid: a.pid,
                  kx: a.x,
                  ky: a.y,
                  victimPid: d.pid,
                  vx: d.x,
                  vy: d.y,
                  weapon: "Fork Vandal",
                });
              }
            } else {
              a.alive = false;
              postForkDeaths++;
              if (record) {
                kills.push({
                  t: sec,
                  killerTid: d.tid,
                  killerPid: d.pid,
                  kx: d.x,
                  ky: d.y,
                  victimPid: a.pid,
                  vx: a.x,
                  vy: a.y,
                  weapon: "Phantom",
                });
              }
            }
            break;
          }
        }
      }

      if (!planted && atks.some((a) => a.alive && Math.hypot(a.x - pivotTarget[0], a.y - pivotTarget[1]) < 950)) {
        planted = true;
        plantPt = { x: pivotTarget[0], y: pivotTarget[1], t: sec };
      }

      if (record) {
        for (const ag of agents) tracks[ag.pid].push([sec, ag.x, ag.y]);
      }
    }

    const atkAlive = agents.filter((a) => a.side === "attacker" && a.alive).length;
    const defAlive = agents.filter((d) => d.side === "defender" && d.alive).length;
    const atkWon = defAlive === 0 || (atkAlive > 0 && (atkAlive > defAlive || (planted && atkAlive === defAlive)));
    if (atkWon) atkWins++;
    postDeathsSum += postForkDeaths;

    const origVictimSurvived = targetKill
      ? Boolean(agents.find((a) => a.pid === targetKill.victimPid)?.alive)
      : true;
    if (origVictimSurvived) preventedCount++;

    if (record) {
      repReplay = {
        ...realReplay,
        replayId: `fork-${realReplay.replayId}-${clampedFork}`,
        opponent: `FORK @${clampedFork}s (${realReplay.opponent})`,
        event: `VectorScout v12 Parallel Reality Fork`,
        won: atkWon,
        score: atkWon ? "FORKED ATK WIN" : "FORKED DEF HOLD",
        winType: interventionLabel,
        tracks,
        casts,
        kills,
        plant: plantPt,
      };
    }
  }

  const victimName = targetKill ? realReplay.players[targetKill.victimPid]?.name || "Entry" : "Entry";
  const killerName = targetKill ? realReplay.players[targetKill.killerPid]?.name || "Defender" : "Defender";
  const originalKillSummary = targetKill
    ? `Real @ ${targetKill.t.toFixed(1)}s: ${killerName} killed ${victimName} (${targetKill.weapon})`
    : `No lethal ambush in original round`;

  return {
    forkSec: clampedFork,
    intervention,
    interventionLabel,
    originalKillSummary,
    originalKillPrevented: preventedCount / rollouts >= 0.5,
    realWinner:
      (realReplay.teamSide === "attacker" && realReplay.won) ||
      (realReplay.teamSide === "defender" && !realReplay.won)
        ? "attacker"
        : "defender",
    forkedAttackerWinRate: Number((atkWins / rollouts).toFixed(3)),
    forkedSurvivalRate: Number((preventedCount / rollouts).toFixed(3)),
    forkedReplay: repReplay!,
    originalPostForkKills,
    forkedAvgPostForkDeaths: Number((postDeathsSum / rollouts).toFixed(2)),
  };
}

function agCentroid(
  agents: Array<{ side: string; alive: boolean; x: number; y: number }>,
  side: string
): [number, number] {
  const list = agents.filter((a) => a.side === side && a.alive);
  if (list.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const a of list) {
    sx += a.x;
    sy += a.y;
  }
  return [sx / list.length, sy / list.length];
}
