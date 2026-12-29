import type { MapData, MiniReplay, TeamMapSection, TimeFilter, WeaponSightline } from "../types";
import {
  buildThreatField,
  closestCallout,
  computeAntiStratRoutes,
  type AntiStratComparison,
  type ThreatField,
} from "./dijkstra";

export type CounterUtilKind = "smoke" | "clear" | "recon" | "route";

export interface CounterUtilityItem {
  id: string;
  kind: CounterUtilKind;
  x: number;
  y: number;
  radiusWorld: number; // cm (smoke=520, clear=480, recon=1400)
  callout: string;
}

export interface ReplayStressOutcome {
  replayId: string;
  roundNum: number;
  opponent: string;
  score: string;
  status: "CLEAN_ENTRY" | "SAVED_BY_UTIL" | "CAUGHT";
  contactTimeSec: number | null;
  defenderName: string | null;
  defenderAgent: string | null;
  contactCallout: string | null;
  contactPoint: [number, number] | null;
}

export interface TimingPerturbationPoint {
  deltaSec: number;
  cleanOrSavedRate: number;
  caughtCount: number;
  savedCount: number;
  totalReplays: number;
}

export interface WargameEvaluation {
  baselineField: ThreatField;
  counterfactualField: ThreatField;
  baselineRoute: AntiStratComparison;
  counterfactualRoute: AntiStratComparison;
  riskSavedByUtil: number; // direct path risk points saved by counter-utility
  optimalRiskSavedByUtil: number; // optimal path risk points saved
  occludedSightlines: Array<{ player: string; zone: string; sx: number; sy: number; vx: number; vy: number }>;
  clearedTraps: Array<{ ability: string; displayName: string; zone: string; rate: number; cx: number; cy: number }>;
  replayOutcomes: ReplayStressOutcome[];
  baselineCleanRate: number;
  withUtilCleanRate: number;
  wilsonCI: [number, number];
  timingSweep: TimingPerturbationPoint[];
  usingCustomPath: boolean;
  customPathBaseRisk?: number;
  customPathUtilRisk?: number;
}

export const COUNTER_UTIL_RADIUS: Record<CounterUtilKind, number> = {
  smoke: 520,
  clear: 480,
  recon: 1400,
  route: 180,
};

export function scoreCustomPathOnField(
  mapData: MapData,
  field: ThreatField,
  waypoints: Array<[number, number]>
): number {
  if (waypoints.length < 2) return 0;
  const g = field.gridSize;
  const { minX, maxX, minY, maxY } = mapData.bounds;
  const cw = (maxX - minX) / g;
  const ch = (maxY - minY) / g;
  let sum = 0;
  let peak = 0;
  let samples = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [x1, y1] = waypoints[i];
    const [x2, y2] = waypoints[i + 1];
    const steps = Math.max(4, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 160));
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const wx = x1 + (x2 - x1) * f;
      const wy = y1 + (y2 - y1) * f;
      const c = Math.max(0, Math.min(g - 1, Math.floor((wx - minX) / cw)));
      const r = Math.max(0, Math.min(g - 1, Math.floor((wy - minY) / ch)));
      const v = field.totalRisk[r * g + c] || 0;
      sum += v;
      if (v > peak) peak = v;
      samples += 1;
    }
  }
  const avg = samples > 0 ? sum / samples : 0;
  return Math.min(100, Math.round((0.55 * avg + 0.45 * peak) * 100));
}

const wallGridCache = new WeakMap<MapData, Uint8Array>();

export function getDecodedWallGrid(mapData: MapData): Uint8Array | null {
  const wallHex = mapData.wallHex;
  if (!wallHex || wallHex.length === 0) return null;
  const cached = wallGridCache.get(mapData);
  if (cached) return cached;
  const g = mapData.gridSize;
  const grid = new Uint8Array(g * g);
  for (let r = 0; r < g; r++) {
    const hex = wallHex[r];
    if (!hex) continue;
    const hexLen = hex.length;
    for (let c = 0; c < g; c++) {
      const charIdx = hexLen - 1 - (c >> 2);
      if (charIdx >= 0 && charIdx < hexLen) {
        const nibble = parseInt(hex[charIdx], 16);
        if ((nibble >> (c & 3)) & 1) grid[r * g + c] = 1;
      }
    }
  }
  wallGridCache.set(mapData, grid);
  return grid;
}

export function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-4) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function wilsonInterval(k: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 0];
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

/**
 * 2.5D Wall Raycast using mapData.wallHex (Bresenham/DDA sampling).
 * Returns true if a solid interior wall blocks direct Line-of-Sight between A and B.
 */
export function isBlockedByMapWall(
  mapData: MapData,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): boolean {
  const wallGrid = getDecodedWallGrid(mapData);
  if (!wallGrid) return false;
  const g = mapData.gridSize;
  const { minX, maxX, minY, maxY } = mapData.bounds;
  const invCw = g / (maxX - minX);
  const invCh = g / (maxY - minY);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const stepUnit = Math.max(80, Math.min((maxX - minX) / g, (maxY - minY) / g));
  const steps = Math.max(4, Math.min(96, Math.ceil(dist / stepUnit)));
  const invSteps = 1 / steps;
  for (let i = 2; i < steps - 1; i++) {
    const f = i * invSteps;
    const c = Math.floor((x1 + dx * f - minX) * invCw);
    const r = Math.floor((y1 + dy * f - minY) * invCh);
    if (r >= 0 && r < g && c >= 0 && c < g && wallGrid[r * g + c] === 1) {
      return true;
    }
  }
  return false;
}

export function isBlockedBySmoke(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  smokes: CounterUtilityItem[]
): boolean {
  for (const sm of smokes) {
    if (pointToSegmentDist(sm.x, sm.y, x1, y1, x2, y2) <= sm.radiusWorld) {
      return true;
    }
  }
  return false;
}

const baseThreatFieldCache = new WeakMap<TeamMapSection, Map<string, ThreatField>>();

function getCachedBaseThreatField(
  mapData: MapData,
  defSection: TeamMapSection,
  timeFilter: TimeFilter,
  siteWeakPosteriors?: Record<string, { posterior: number }>
): ThreatField {
  if (siteWeakPosteriors && Object.keys(siteWeakPosteriors).length > 0) {
    return buildThreatField(mapData, defSection, timeFilter, siteWeakPosteriors);
  }
  let byKey = baseThreatFieldCache.get(defSection);
  if (!byKey) {
    byKey = new Map<string, ThreatField>();
    baseThreatFieldCache.set(defSection, byKey);
  }
  const key = `${mapData.map}:${timeFilter}`;
  let cached = byKey.get(key);
  if (!cached) {
    cached = buildThreatField(mapData, defSection, timeFilter, undefined);
    byKey.set(key, cached);
  }
  return cached;
}

function cloneThreatField(src: ThreatField): ThreatField {
  return {
    gridSize: src.gridSize,
    walkable: src.walkable,
    placeableRisk: src.placeableRisk,
    operatorRisk: new Float32Array(src.operatorRisk),
    anchorRisk: new Float32Array(src.anchorRisk),
    totalRisk: new Float32Array(src.totalRisk),
  };
}

/**
 * Rebuilds a ThreatField under Counter-Utility interventions:
 *   - Smoke occludes 4D Operator beams intersecting the smoke sphere & softens anchor crossfire behind it
 *   - Clear (Shock/Molly) removes Defender placeable traps inside its blast radius
 *   - Recon exposes defender anchors in radius (-55% ambush surprise risk)
 */
export function buildCounterfactualThreatField(
  mapData: MapData,
  defSection: TeamMapSection,
  timeFilter: TimeFilter,
  counterUtil: CounterUtilityItem[],
  siteWeakPosteriors?: Record<string, { posterior: number }>
): {
  field: ThreatField;
  occludedSightlines: WargameEvaluation["occludedSightlines"];
  clearedTraps: WargameEvaluation["clearedTraps"];
} {
  if (counterUtil.length === 0) {
    return {
      field: getCachedBaseThreatField(mapData, defSection, timeFilter, siteWeakPosteriors),
      occludedSightlines: [],
      clearedTraps: [],
    };
  }

  const smokes = counterUtil.filter((u) => u.kind === "smoke");
  const clears = counterUtil.filter((u) => u.kind === "clear");
  const recons = counterUtil.filter((u) => u.kind === "recon");

  const clearedTraps: WargameEvaluation["clearedTraps"] = [];
  const filteredDefenderUtil =
    clears.length === 0
      ? defSection.utility.defender
      : defSection.utility.defender.map((u) => {
          if (u.category !== "placeable") return u;
          const remaining = u.clusters.filter((cl) => {
            const hitByClear = clears.some((c) => {
              const lim = c.radiusWorld + 180;
              const dx = cl.cx - c.x;
              const dy = cl.cy - c.y;
              return dx * dx + dy * dy <= lim * lim;
            });
            if (hitByClear) {
              clearedTraps.push({
                ability: u.ability,
                displayName: u.displayName,
                zone: cl.zone,
                rate: cl.rate,
                cx: cl.cx,
                cy: cl.cy,
              });
              return false;
            }
            return true;
          });
          return { ...u, clusters: remaining };
        });

  const occludedSightlines: WargameEvaluation["occludedSightlines"] = [];
  const origOp = defSection.weapons.defender?.operator;
  let patchedWeapons = defSection.weapons;
  if (origOp && smokes.length > 0) {
    const keptSightlines: WeaponSightline[] = [];
    for (const sl of origOp.sightlines) {
      if (timeFilter !== "all" && sl.bucket !== timeFilter) {
        keptSightlines.push(sl);
        continue;
      }
      if (isBlockedBySmoke(sl.sx, sl.sy, sl.vx, sl.vy, smokes)) {
        occludedSightlines.push({
          player: sl.player,
          zone: sl.zone,
          sx: sl.sx,
          sy: sl.sy,
          vx: sl.vx,
          vy: sl.vy,
        });
      } else {
        keptSightlines.push(sl);
      }
    }
    if (occludedSightlines.length > 0) {
      patchedWeapons = {
        ...defSection.weapons,
        defender: {
          ...defSection.weapons.defender,
          operator: {
            ...origOp,
            sightlines: keptSightlines,
          },
        },
      };
    }
  }

  let field: ThreatField;
  if (clearedTraps.length === 0 && occludedSightlines.length === 0) {
    // Fast path: no traps cleared & no sightlines occluded — clone cached base field in ~0.02ms!
    const base = getCachedBaseThreatField(mapData, defSection, timeFilter, siteWeakPosteriors);
    field = smokes.length > 0 || recons.length > 0 ? cloneThreatField(base) : base;
  } else {
    const patchedSection: TeamMapSection = {
      ...defSection,
      utility: {
        ...defSection.utility,
        defender: filteredDefenderUtil,
      },
      weapons: patchedWeapons,
    };
    field = buildThreatField(mapData, patchedSection, timeFilter, siteWeakPosteriors);
  }

  // Apply Smoke & Recon anchor attenuation strictly inside tight circular bounding boxes (zero full-grid scan!)
  if (smokes.length > 0 || recons.length > 0) {
    const g = field.gridSize;
    const { minX, maxX, minY, maxY } = mapData.bounds;
    const cw = (maxX - minX) / g;
    const ch = (maxY - minY) / g;
    const invCw = 1 / cw;
    const invCh = 1 / ch;

    const touched = new Uint8Array(g * g);
    const opMult = new Float32Array(g * g);
    const ancMult = new Float32Array(g * g);

    const markCircle = (cx: number, cy: number, rad: number, oScale: number, aScale: number) => {
      const r2 = rad * rad;
      const c0 = Math.max(0, Math.floor((cx - rad - minX) * invCw));
      const c1 = Math.min(g - 1, Math.ceil((cx + rad - minX) * invCw));
      const r0 = Math.max(0, Math.floor((cy - rad - minY) * invCh));
      const r1 = Math.min(g - 1, Math.ceil((cy + rad - minY) * invCh));
      for (let r = r0; r <= r1; r++) {
        const dy = minY + (r + 0.5) * ch - cy;
        const dy2 = dy * dy;
        const rowOff = r * g;
        for (let c = c0; c <= c1; c++) {
          const idx = rowOff + c;
          if (!field.walkable[idx]) continue;
          const dx = minX + (c + 0.5) * cw - cx;
          if (dx * dx + dy2 <= r2) {
            if (!touched[idx]) {
              touched[idx] = 1;
              opMult[idx] = oScale;
              ancMult[idx] = aScale;
            } else {
              if (oScale < opMult[idx]) opMult[idx] = oScale;
              if (aScale < ancMult[idx]) ancMult[idx] = aScale;
            }
          }
        }
      }
    };

    for (const sm of smokes) markCircle(sm.x, sm.y, sm.radiusWorld * 1.15, 0.12, 0.55);
    for (const rc of recons) markCircle(rc.x, rc.y, rc.radiusWorld, 1.0, 0.45);

    const nCells = g * g;
    for (let idx = 0; idx < nCells; idx++) {
      if (!touched[idx]) continue;
      field.operatorRisk[idx] *= opMult[idx];
      field.anchorRisk[idx] *= ancMult[idx];
      field.totalRisk[idx] = Math.min(
        1.0,
        field.placeableRisk[idx] * 0.62 + field.operatorRisk[idx] * 0.55 + field.anchorRisk[idx] * 0.45
      );
    }
  }

  return { field, occludedSightlines, clearedTraps };
}

function interpolateTrack(pts: Array<[number, number, number]>, t: number): [number, number] | null {
  if (!pts || pts.length === 0) return null;
  if (t <= pts[0][0]) return [pts[0][1], pts[0][2]];
  if (t >= pts[pts.length - 1][0]) return [pts[pts.length - 1][1], pts[pts.length - 1][2]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [t0, x0, y0] = pts[i];
    const [t1, x1, y1] = pts[i + 1];
    if (t >= t0 && t <= t1) {
      const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
      return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
    }
  }
  return [pts[pts.length - 1][1], pts[pts.length - 1][2]];
}

/**
 * Sample an attack route at 1-second intervals using authentic VALORANT run speed (~540 cm/s).
 */
function sampleRouteSchedule(pathWorld: Array<[number, number]>, speedCmPerSec = 540): Array<[number, number, number]> {
  if (pathWorld.length === 0) return [];
  const timed: Array<[number, number, number]> = [[0, pathWorld[0][0], pathWorld[0][1]]];
  let cumT = 0;
  for (let i = 1; i < pathWorld.length; i++) {
    const d = Math.hypot(pathWorld[i][0] - pathWorld[i - 1][0], pathWorld[i][1] - pathWorld[i - 1][1]);
    cumT += d / speedCmPerSec;
    timed.push([cumT, pathWorld[i][0], pathWorld[i][1]]);
  }
  const maxT = Math.min(22, Math.max(4, Math.ceil(cumT)));
  const out: Array<[number, number, number]> = [];
  for (let sec = 1; sec <= maxT; sec++) {
    const pt = interpolateTrack(timed, sec);
    if (pt) out.push([sec, pt[0], pt[1]]);
  }
  return out;
}

/**
 * Stress-test an execute path second-by-second against real archived GRID defender rounds!
 */
export function stressTestAgainstReplays(
  mapData: MapData,
  replays: MiniReplay[],
  pathWorld: Array<[number, number]>,
  counterUtil: CounterUtilityItem[],
  timingDeltaSec = 0
): ReplayStressOutcome[] {
  const smokes = counterUtil.filter((u) => u.kind === "smoke");
  const recons = counterUtil.filter((u) => u.kind === "recon");
  const clears = counterUtil.filter((u) => u.kind === "clear");
  const schedule = sampleRouteSchedule(pathWorld);

  // Authentic VALORANT smoke bloom window (~14s active once deployed for execute)
  const smokeActiveStart = Math.max(0.5, 4.0);
  const smokeActiveEnd = 18.0;

  return replays.map((rp) => {
    const defPids = Object.entries(rp.players)
      .filter(([, meta]) => meta.side === "defender")
      .map(([pid, meta]) => ({ pid, name: meta.name, agent: meta.agent }));

    let firstUnblocked: { t: number; name: string; agent: string; pt: [number, number] } | null = null;
    let firstUtilSaved: { t: number; name: string; agent: string; pt: [number, number] } | null = null;

    for (const [sec, ax, ay] of schedule) {
      const evalT = Math.max(0.5, Math.min(24.5, sec + timingDeltaSec));
      const smokeOnline = evalT >= smokeActiveStart && evalT <= smokeActiveEnd;
      for (const def of defPids) {
        const track = rp.tracks[def.pid];
        if (!track || track.length === 0) continue;
        const dp = interpolateTrack(track, evalT);
        if (!dp) continue;
        const dist = Math.hypot(ax - dp[0], ay - dp[1]);
        if (dist > 2600) continue; // >26m engagement threshold
        if (isBlockedByMapWall(mapData, ax, ay, dp[0], dp[1])) continue;

        const blockedBySmoke = smokeOnline && isBlockedBySmoke(ax, ay, dp[0], dp[1], smokes);
        const revealedByRecon = recons.some(
          (rc) => Math.hypot(dp[0] - rc.x, dp[1] - rc.y) <= rc.radiusWorld + 450
        );
        const flushedByClear = clears.some(
          (cl) => Math.hypot(dp[0] - cl.x, dp[1] - cl.y) <= cl.radiusWorld + 320
        );

        if (blockedBySmoke || revealedByRecon || flushedByClear) {
          if (!firstUtilSaved) {
            firstUtilSaved = { t: evalT, name: def.name, agent: def.agent, pt: [ax, ay] };
          }
          continue;
        }
        firstUnblocked = { t: evalT, name: def.name, agent: def.agent, pt: [ax, ay] };
        break;
      }
      if (firstUnblocked) break;
    }

    if (firstUnblocked) {
      return {
        replayId: rp.replayId,
        roundNum: rp.roundNum,
        opponent: rp.opponent,
        score: rp.score,
        status: "CAUGHT",
        contactTimeSec: Number(firstUnblocked.t.toFixed(1)),
        defenderName: firstUnblocked.name,
        defenderAgent: firstUnblocked.agent,
        contactCallout: closestCallout(mapData, firstUnblocked.pt[0], firstUnblocked.pt[1]),
        contactPoint: firstUnblocked.pt,
      };
    }

    if (firstUtilSaved) {
      return {
        replayId: rp.replayId,
        roundNum: rp.roundNum,
        opponent: rp.opponent,
        score: rp.score,
        status: "SAVED_BY_UTIL",
        contactTimeSec: Number(firstUtilSaved.t.toFixed(1)),
        defenderName: firstUtilSaved.name,
        defenderAgent: firstUtilSaved.agent,
        contactCallout: closestCallout(mapData, firstUtilSaved.pt[0], firstUtilSaved.pt[1]),
        contactPoint: firstUtilSaved.pt,
      };
    }

    return {
      replayId: rp.replayId,
      roundNum: rp.roundNum,
      opponent: rp.opponent,
      score: rp.score,
      status: "CLEAN_ENTRY",
      contactTimeSec: null,
      defenderName: null,
      defenderAgent: null,
      contactCallout: null,
      contactPoint: null,
    };
  });
}

export function evaluateCounterfactualWargame(
  mapData: MapData,
  defSection: TeamMapSection,
  timeFilter: TimeFilter,
  startWorld: [number, number],
  targetSite: string,
  counterUtil: CounterUtilityItem[],
  timingDeltaSec: number,
  siteWeakPosteriors?: Record<string, { posterior: number }>,
  customWaypoints: Array<[number, number]> = []
): WargameEvaluation {
  const baselineField = buildThreatField(mapData, defSection, timeFilter, siteWeakPosteriors);
  const baselineRoute = computeAntiStratRoutes(mapData, defSection, baselineField, startWorld, targetSite);

  const { field: counterfactualField, occludedSightlines, clearedTraps } = buildCounterfactualThreatField(
    mapData,
    defSection,
    timeFilter,
    counterUtil,
    siteWeakPosteriors
  );
  const counterfactualRoute = computeAntiStratRoutes(
    mapData,
    defSection,
    counterfactualField,
    startWorld,
    targetSite
  );

  const usingCustomPath = customWaypoints.length >= 2;
  const activeBasePath = usingCustomPath ? customWaypoints : baselineRoute.optimalRoute.pathWorld;
  const activeEvalPath = usingCustomPath ? customWaypoints : counterfactualRoute.optimalRoute.pathWorld;
  const customPathBaseRisk = usingCustomPath ? scoreCustomPathOnField(mapData, baselineField, customWaypoints) : undefined;
  const customPathUtilRisk = usingCustomPath ? scoreCustomPathOnField(mapData, counterfactualField, customWaypoints) : undefined;

  const replays = Object.values(defSection.replays || {});
  const baselineOutcomes = stressTestAgainstReplays(
    mapData,
    replays,
    activeBasePath,
    [],
    timingDeltaSec
  );
  const replayOutcomes = stressTestAgainstReplays(
    mapData,
    replays,
    activeEvalPath,
    counterUtil,
    timingDeltaSec
  );

  const totalR = Math.max(1, replays.length);
  const baseClean = baselineOutcomes.filter((o) => o.status !== "CAUGHT").length;
  const utilClean = replayOutcomes.filter((o) => o.status !== "CAUGHT").length;

  const timingSweep: TimingPerturbationPoint[] = [-2, -1, 0, 1, 2, 3].map((dt) => {
    const res = stressTestAgainstReplays(
      mapData,
      replays,
      activeEvalPath,
      counterUtil,
      dt
    );
    const caught = res.filter((o) => o.status === "CAUGHT").length;
    const saved = res.filter((o) => o.status === "SAVED_BY_UTIL").length;
    return {
      deltaSec: dt,
      cleanOrSavedRate: replays.length > 0 ? (replays.length - caught) / replays.length : 0,
      caughtCount: caught,
      savedCount: saved,
      totalReplays: replays.length,
    };
  });

  return {
    baselineField,
    counterfactualField,
    baselineRoute,
    counterfactualRoute,
    riskSavedByUtil: usingCustomPath
      ? Math.max(0, (customPathBaseRisk ?? 0) - (customPathUtilRisk ?? 0))
      : Math.max(0, baselineRoute.directRoute.compositeScore - counterfactualRoute.directRoute.compositeScore),
    optimalRiskSavedByUtil: Math.max(0, baselineRoute.optimalRoute.compositeScore - counterfactualRoute.optimalRoute.compositeScore),
    occludedSightlines,
    clearedTraps,
    replayOutcomes,
    baselineCleanRate: replays.length > 0 ? baseClean / totalR : 0,
    withUtilCleanRate: replays.length > 0 ? utilClean / totalR : 0,
    wilsonCI: wilsonInterval(utilClean, replays.length),
    timingSweep,
    usingCustomPath,
    customPathBaseRisk,
    customPathUtilRisk,
  };
}
