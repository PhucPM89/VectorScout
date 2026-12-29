import type { MapData, MiniReplay, TeamMapSection } from "../types";
import { closestCallout } from "./dijkstra";
import { isBlockedByMapWall, isBlockedBySmoke, type CounterUtilityItem } from "./wargame";

export interface Sim5v5Event {
  t: number;
  kind: "kill" | "smoke" | "clear" | "rotate" | "plant";
  text: string;
  x: number;
  y: number;
}

export interface MonteCarlo5v5Result {
  rollouts: number;
  attackWinRate: number;
  baselineDryWinRate: number;
  winRateLiftPct: number;
  spikePlantRate: number;
  entrySurvivalRate: number;
  avgRotatorsArrived: number;
  avgAttackAlive: number;
  avgDefendAlive: number;
  /** World-space kill-choke hotspots where adaptive defenders most frequently ambush attackers */
  ambushHotspots: Array<{ x: number; y: number; callout: string; kills: number }>;
  /** Full 1Hz-interpolated representative 5v5 simulation formatted as a playable MiniReplay! */
  playableSimReplay: MiniReplay;
  keyEvents: Sim5v5Event[];
}

/** Deterministic fast PRNG (Mulberry32) so simulations are 100% reproducible & auditable */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimAgent {
  id: string;
  name: string;
  agent: string;
  side: "attacker" | "defender";
  x: number;
  y: number;
  alive: boolean;
  isOp: boolean;
  alerted: boolean;
  homeX: number;
  homeY: number;
}

function stepToward(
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
  const step = Math.min(d, maxStep);
  const nx = ax + (dx / d) * step;
  const ny = ay + (dy / d) * step;
  if (!isBlockedByMapWall(mapData, ax, ay, nx, ny)) {
    return [nx, ny];
  }
  // Wall-slide fallback perpendicular nudge along corridor
  const px = ax + (-dy / d) * step * 0.65;
  const py = ay + (dx / d) * step * 0.65;
  if (!isBlockedByMapWall(mapData, ax, ay, px, py)) return [px, py];
  return [ax, ay];
}

function runSingle5v5Rollout(
  mapData: MapData,
  defSection: TeamMapSection,
  attackPath: Array<[number, number]>,
  counterUtil: CounterUtilityItem[],
  rng: () => number,
  recordReplay: boolean
): {
  attackWon: boolean;
  planted: boolean;
  entrySurvived: boolean;
  rotatorsArrived: number;
  atkAlive: number;
  defAlive: number;
  ambushPts: Array<[number, number]>;
  replay?: MiniReplay;
  events: Sim5v5Event[];
} {
  const smokes = counterUtil.filter((u) => u.kind === "smoke");
  const clears = counterUtil.filter((u) => u.kind === "clear");
  const recons = counterUtil.filter((u) => u.kind === "recon");

  const atkSpawn = mapData.landmarks.attackerSpawn;
  const siteList = Object.values(mapData.landmarks.sites);
  const firstSite = siteList[0];
  const startPt: [number, number] = attackPath[0] || (atkSpawn ? [atkSpawn.x, atkSpawn.y] : [0, 0]);
  const sitePt: [number, number] = attackPath[attackPath.length - 1] || (firstSite ? [firstSite.x, firstSite.y] : [0, 0]);

  // Seed 5 Attackers staggered slightly around execute start
  const atkNames = ["OXY", "Xeppaa", "v1c", "mitch", "neT"];
  const atkAgents = ["Jett", "Sova", "Omen", "Fade", "Cypher"];
  const attackers: SimAgent[] = atkNames.map((name, i) => ({
    id: `atk-${i}`,
    name,
    agent: atkAgents[i],
    side: "attacker",
    x: startPt[0] + (i - 2) * 110,
    y: startPt[1] + ((i % 2) - 0.5) * 110,
    alive: true,
    isOp: false,
    alerted: false,
    homeX: startPt[0],
    homeY: startPt[1],
  }));

  // Seed 5 Adaptive Defenders from real GRID Setup Alpha anchors (or site centers)
  const primarySetup = defSection.defensiveSetups[0];
  const siteCoords: Array<[number, number]> = siteList.map((s) => [s.x, s.y]);
  const opSightlines = defSection.weapons.defender?.operator?.sightlines || [];
  const defenders: SimAgent[] = [];

  if (primarySetup && primarySetup.anchors.length > 0) {
    let idx = 0;
    for (const anc of primarySetup.anchors) {
      if (defenders.length >= 5) break;
      const jx = (rng() - 0.5) * 420;
      const jy = (rng() - 0.5) * 420;
      const x = anc.x + jx;
      const y = anc.y + jy;
      defenders.push({
        id: `def-${idx}`,
        name: `DEF-${idx + 1}`,
        agent: anc.topAgent || ["Viper", "Omen", "Killjoy", "Fade", "Chamber"][idx % 5],
        side: "defender",
        x,
        y,
        alive: true,
        isOp: idx === 0 && opSightlines.length > 0,
        alerted: false,
        homeX: x,
        homeY: y,
      });
      idx++;
    }
  }
  while (defenders.length < 5) {
    const sc = siteCoords[defenders.length % Math.max(1, siteCoords.length)] || [0, 0];
    const x = sc[0] + (rng() - 0.5) * 500;
    const y = sc[1] + (rng() - 0.5) * 500;
    defenders.push({
      id: `def-${defenders.length}`,
      name: `DEF-${defenders.length + 1}`,
      agent: ["Viper", "Omen", "Killjoy", "Fade", "Chamber"][defenders.length % 5],
      side: "defender",
      x,
      y,
      alive: true,
      isOp: false,
      alerted: false,
      homeX: x,
      homeY: y,
    });
  }

  // Real defender placeable traps (reduced if cleared by attacker Shock/Molly!)
  const activeTraps: Array<{ x: number; y: number; rate: number }> = [];
  for (const u of defSection.utility.defender) {
    if (u.category !== "placeable") continue;
    for (const cl of u.clusters.slice(0, 2)) {
      const cleared = clears.some((c) => Math.hypot(cl.cx - c.x, cl.cy - c.y) <= c.radiusWorld + 220);
      if (!cleared && rng() < cl.rate) {
        activeTraps.push({ x: cl.cx, y: cl.cy, rate: cl.rate });
      }
    }
  }

  const allAgents = [...attackers, ...defenders];
  const tracks: Record<string, Array<[number, number, number]>> = {};
  const kills: MiniReplay["kills"] = [];
  const casts: MiniReplay["casts"] = [];
  const events: Sim5v5Event[] = [];
  const ambushPts: Array<[number, number]> = [];

  if (recordReplay) {
    for (const ag of allAgents) tracks[ag.id] = [[0, ag.x, ag.y]];
    for (const u of counterUtil) {
      casts.push({
        t: 2.5,
        tid: "sim-atk",
        side: "attacker",
        ab: u.kind.toUpperCase(),
        cat: u.kind === "smoke" ? "smoke" : "recon",
        ox: startPt[0],
        oy: startPt[1],
        px: u.x,
        py: u.y,
        vx: u.x - startPt[0],
        vy: u.y - startPt[1],
      });
    }
  }

  let siteAlertTime: number | null = null;
  let planted = false;
  let rotatorsCount = 0;
  const alertedIds = new Set<string>();
  const wpCount = Math.max(1, attackPath.length);
  const speedPerSec = 520; // Authentic VALORANT tactical push pace

  for (let sec = 1; sec <= 22; sec++) {
    const progress = Math.min(1, sec / 13.0);
    const wpIdx = Math.min(wpCount - 1, Math.floor(progress * wpCount));
    const targetWp = attackPath[wpIdx] || sitePt;

    // 1. Advance living attackers along coach's execute path (staggered entry -> trade -> support)
    for (let i = 0; i < attackers.length; i++) {
      const a = attackers[i];
      if (!a.alive) continue;
      const delayFactor = Math.max(0, sec - i * 0.65);
      if (delayFactor <= 0) continue;
      const spreadX = ((i % 3) - 1) * 140;
      const spreadY = (Math.floor(i / 3) - 0.5) * 140;
      const [nx, ny] = stepToward(mapData, a.x, a.y, targetWp[0] + spreadX, targetWp[1] + spreadY, speedPerSec);
      a.x = nx;
      a.y = ny;

      // Trap trigger check: alerts defenders & slows/damages entry!
      for (const tr of activeTraps) {
        if (Math.hypot(a.x - tr.x, a.y - tr.y) < 340) {
          if (siteAlertTime === null) {
            siteAlertTime = sec;
            if (recordReplay) {
              events.push({
                t: sec,
                kind: "rotate",
                text: `Trap triggered @ ${closestCallout(mapData, tr.x, tr.y)} — defenders rotating!`,
                x: tr.x,
                y: tr.y,
              });
            }
          }
          if (rng() < 0.24) {
            a.alive = false;
            ambushPts.push([a.x, a.y]);
            if (recordReplay) {
              kills.push({
                t: sec,
                killerTid: "sim-def",
                killerPid: "def-0",
                kx: tr.x,
                ky: tr.y,
                victimPid: a.id,
                vx: a.x,
                vy: a.y,
                weapon: "Sentinel Trap",
              });
            }
          }
        }
      }
    }

    // 2. Adaptive Defenders react to Smoke/Contact/Trap and ROTATE dynamically across 2.5D corridors!
    if (siteAlertTime === null && (smokes.length > 0 && sec >= 4)) {
      siteAlertTime = sec;
    }

    for (const d of defenders) {
      if (!d.alive) continue;
      const distToSite = Math.hypot(d.x - sitePt[0], d.y - sitePt[1]);
      if (siteAlertTime !== null && sec >= siteAlertTime + 1 && distToSite > 950) {
        if (!d.alerted) {
          d.alerted = true;
          alertedIds.add(d.id);
        }
        // Rotator sprints dynamically toward execute site to pinch attackers!
        const [nx, ny] = stepToward(mapData, d.x, d.y, sitePt[0], sitePt[1], 560);
        d.x = nx;
        d.y = ny;
        if (Math.hypot(d.x - sitePt[0], d.y - sitePt[1]) <= 1350 && !alertedIds.has(`${d.id}-arr`)) {
          alertedIds.add(`${d.id}-arr`);
          rotatorsCount++;
        }
      }
    }

    // 3. Real 2.5D Wall-Raycast + Smoke-Occluded Gunfight Resolution (zero-alloc inner loop)
    for (let ai = 0; ai < attackers.length; ai++) {
      const a = attackers[ai];
      if (!a.alive) continue;
      for (let di = 0; di < defenders.length; di++) {
        const d = defenders[di];
        if (!d.alive) continue;
        const ddx = a.x - d.x;
        const ddy = a.y - d.y;
        if (ddx * ddx + ddy * ddy > 6250000) continue; // 2500^2
        if (isBlockedByMapWall(mapData, a.x, a.y, d.x, d.y)) continue;

        const smokeBlocked = sec >= 3 && sec <= 18 && isBlockedBySmoke(a.x, a.y, d.x, d.y, smokes);
        if (smokeBlocked) continue;

        if (siteAlertTime === null) siteAlertTime = sec;

        let reconExposed = false;
        for (let ri = 0; ri < recons.length; ri++) {
          const rc = recons[ri];
          const rdx = d.x - rc.x;
          const rdy = d.y - rc.y;
          const rLim = rc.radiusWorld + 480;
          if (rdx * rdx + rdy * rdy <= rLim * rLim) {
            reconExposed = true;
            break;
          }
        }
        // Base duel odds: defender holds angle advantage (56%) or Op advantage (70%), flipped by Recon reveal or trap clear
        let atkDuelWin = d.isOp ? 0.30 : 0.44;
        if (reconExposed) atkDuelWin += 0.24;
        if (clears.length > 0) atkDuelWin += 0.06;
        // Zero-allocation teammate trade count (<750cm = 562500 sq)
        let tradingAllies = 0;
        for (let oi = 0; oi < attackers.length; oi++) {
          if (oi === ai) continue;
          const o = attackers[oi];
          if (!o.alive) continue;
          const tdx = o.x - a.x;
          const tdy = o.y - a.y;
          if (tdx * tdx + tdy * tdy < 562500) tradingAllies++;
        }
        atkDuelWin = Math.min(0.84, Math.max(0.18, atkDuelWin + tradingAllies * 0.08));

        if (rng() < 0.62) {
          if (rng() < atkDuelWin) {
            d.alive = false;
            if (recordReplay) {
              kills.push({
                t: sec,
                killerTid: "sim-atk",
                killerPid: a.id,
                kx: a.x,
                ky: a.y,
                victimPid: d.id,
                vx: d.x,
                vy: d.y,
                weapon: "Vandal",
              });
              events.push({ t: sec, kind: "kill", text: `${a.name} eliminates ${d.name}`, x: d.x, y: d.y });
            }
          } else {
            a.alive = false;
            ambushPts.push([a.x, a.y]);
            if (recordReplay) {
              kills.push({
                t: sec,
                killerTid: "sim-def",
                killerPid: d.id,
                kx: d.x,
                ky: d.y,
                victimPid: a.id,
                vx: a.x,
                vy: a.y,
                weapon: d.isOp ? "Operator" : "Phantom",
              });
              events.push({ t: sec, kind: "kill", text: `${d.name} ambushes ${a.name}`, x: a.x, y: a.y });
            }
          }
          break;
        }
      }
    }

    // 4. Spike Plant Check
    const aliveAtk = attackers.filter((a) => a.alive);
    const aliveDef = defenders.filter((d) => d.alive);
    if (!planted && sec >= 11 && aliveAtk.some((a) => Math.hypot(a.x - sitePt[0], a.y - sitePt[1]) < 950)) {
      planted = true;
      if (recordReplay) {
        events.push({ t: sec, kind: "plant", text: `Spike planted @ ${closestCallout(mapData, sitePt[0], sitePt[1])}!`, x: sitePt[0], y: sitePt[1] });
      }
    }

    if (recordReplay) {
      for (const ag of allAgents) tracks[ag.id].push([sec, ag.x, ag.y]);
    }
    if (aliveAtk.length === 0 || aliveDef.length === 0) break;
  }

  const atkAlive = attackers.filter((a) => a.alive).length;
  const defAlive = defenders.filter((d) => d.alive).length;
  // Post-plant conversion edge: spike planted + equal numbers favors attackers (~62%)
  const attackWon =
    defAlive === 0 ||
    (atkAlive > 0 && (atkAlive > defAlive || (planted && atkAlive === defAlive && rng() < 0.62)));

  let plantTime: number | null = null;
  let replay: MiniReplay | undefined;
  if (recordReplay) {
    const plantEv = events.find((e) => e.kind === "plant");
    plantTime = plantEv ? plantEv.t : null;
    const players: MiniReplay["players"] = {};
    for (const ag of allAgents) {
      players[ag.id] = {
        name: ag.name,
        agent: ag.agent,
        tid: ag.side === "attacker" ? "sim-atk" : "sim-def",
        side: ag.side,
      };
    }
    replay = {
      replayId: "sim-5v5-live",
      seriesId: "sim-5v5",
      opponent: `${defSection.map.toUpperCase()} Adaptive 5v5 Sim`,
      event: "VectorScout v10 Closed-Loop Sim",
      patch: defSection.patches[0] || "v10",
      roundNum: 1,
      teamSide: "defender",
      won: attackWon,
      winType: planted ? "Spike Plant Execute" : attackWon ? "Elimination" : "Defender Hold",
      score: attackWon ? "ATK WIN" : "DEF HOLD",
      players,
      tracks,
      casts,
      kills,
      plant: plantTime !== null ? { x: sitePt[0], y: sitePt[1], t: plantTime } : null,
    };
  }

  return {
    attackWon,
    planted,
    entrySurvived: attackers[0].alive,
    rotatorsArrived: rotatorsCount,
    atkAlive,
    defAlive,
    ambushPts,
    replay,
    events,
  };
}

/**
 * Runs 160 closed-loop 5v5 Adversarial Monte-Carlo rollouts (both Dry Baseline & With Counter-Utility)
 * on official 2.5D Riot map geometry with adaptive rotating defenders!
 */
export function runAdversarial5v5MonteCarlo(
  mapData: MapData,
  defSection: TeamMapSection,
  attackPath: Array<[number, number]>,
  counterUtil: CounterUtilityItem[],
  rollouts = 160,
  skipBaselineDry = false
): MonteCarlo5v5Result {
  const rngDry = makeRng(1337);
  const rngUtil = makeRng(4242);

  let dryWins = 0;
  if (!skipBaselineDry) {
    for (let i = 0; i < rollouts; i++) {
      const r = runSingle5v5Rollout(mapData, defSection, attackPath, [], rngDry, false);
      if (r.attackWon) dryWins++;
    }
  }

  let utilWins = 0;
  let plants = 0;
  let entrySurv = 0;
  let rotSum = 0;
  let atkAliveSum = 0;
  let defAliveSum = 0;
  const ambushBins = new Map<string, { x: number; y: number; callout: string; kills: number }>();

  let representativeReplay: MiniReplay | null = null;
  let representativeEvents: Sim5v5Event[] = [];
  let winReplay: MiniReplay | null = null;
  let winEvents: Sim5v5Event[] = [];

  for (let i = 0; i < rollouts; i++) {
    const wantRec = i === 0 || (!winReplay && i < 16);
    const r = runSingle5v5Rollout(mapData, defSection, attackPath, counterUtil, rngUtil, wantRec);
    if (r.attackWon) utilWins++;
    if (r.planted) plants++;
    if (r.entrySurvived) entrySurv++;
    rotSum += r.rotatorsArrived;
    atkAliveSum += r.atkAlive;
    defAliveSum += r.defAlive;

    if (i === 0 && r.replay) {
      representativeReplay = r.replay;
      representativeEvents = r.events;
    }
    if (!winReplay && r.attackWon && r.replay) {
      winReplay = r.replay;
      winEvents = r.events;
    }

    for (const [ax, ay] of r.ambushPts) {
      const c = closestCallout(mapData, ax, ay);
      const cur = ambushBins.get(c);
      if (cur) {
        cur.kills += 1;
        cur.x = (cur.x * (cur.kills - 1) + ax) / cur.kills;
        cur.y = (cur.y * (cur.kills - 1) + ay) / cur.kills;
      } else {
        ambushBins.set(c, { x: ax, y: ay, callout: c, kills: 1 });
      }
    }
  }

  const attackWinRate = Number((utilWins / rollouts).toFixed(4));
  const baselineDryWinRate = Number((dryWins / rollouts).toFixed(4));
  const ambushHotspots = Array.from(ambushBins.values())
    .sort((a, b) => b.kills - a.kills)
    .slice(0, 4);

  const chosenReplay = attackWinRate >= 0.5 && winReplay ? winReplay : representativeReplay!;
  const chosenEvents = attackWinRate >= 0.5 && winReplay ? winEvents : representativeEvents;

  return {
    rollouts,
    attackWinRate,
    baselineDryWinRate,
    winRateLiftPct: Number(((attackWinRate - baselineDryWinRate) * 100).toFixed(1)),
    spikePlantRate: Number((plants / rollouts).toFixed(4)),
    entrySurvivalRate: Number((entrySurv / rollouts).toFixed(4)),
    avgRotatorsArrived: Number((rotSum / rollouts).toFixed(2)),
    avgAttackAlive: Number((atkAliveSum / rollouts).toFixed(2)),
    avgDefendAlive: Number((defAliveSum / rollouts).toFixed(2)),
    ambushHotspots,
    playableSimReplay: chosenReplay,
    keyEvents: chosenEvents.slice(0, 8),
  };
}
