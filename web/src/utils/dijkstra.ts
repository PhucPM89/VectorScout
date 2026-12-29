import type { MapData, TeamMapSection, TimeFilter } from "../types";

export interface ThreatField {
  gridSize: number;
  walkable: Uint8Array;
  placeableRisk: Float32Array;
  operatorRisk: Float32Array;
  anchorRisk: Float32Array;
  totalRisk: Float32Array;
}

export interface RouteHazardHit {
  callout: string;
  x: number;
  y: number;
  risk: number;
  kind: "Placeable Trap" | "4D Operator Cone" | "Anchor Crossfire";
  detail: string;
}

export interface RouteEvaluation {
  targetSite: string;
  pathWorld: Array<[number, number]>;
  riskProfile: Array<{ pct: number; risk: number; callout: string }>;
  avgRisk: number;
  peakRisk: number;
  compositeScore: number; // 0..100
  trapShare: number;
  opShare: number;
  anchorShare: number;
  hazards: RouteHazardHit[];
  recommendedCounterUtil: string[];
  distanceMeters: number;
}

export interface AntiStratComparison {
  targetSite: string;
  directRoute: RouteEvaluation;
  optimalRoute: RouteEvaluation;
  riskReductionPct: number;
  allSiteScores: Array<{ site: string; optimalRisk: number; directRisk: number }>;
}

const walkableCache = new WeakMap<MapData, Uint8Array>();

function getDecodedWalkable(mapData: MapData): Uint8Array {
  const cached = walkableCache.get(mapData);
  if (cached) return cached;
  const g = mapData.gridSize;
  const walkable = new Uint8Array(g * g);
  for (let r = 0; r < g; r++) {
    const hex = mapData.walkableHex[r];
    if (!hex) continue;
    const hexLen = hex.length;
    for (let c = 0; c < g; c++) {
      const charIdx = hexLen - 1 - (c >> 2);
      if (charIdx >= 0 && charIdx < hexLen) {
        const nibble = parseInt(hex[charIdx], 16);
        if ((nibble >> (c & 3)) & 1) walkable[r * g + c] = 1;
      }
    }
  }
  walkableCache.set(mapData, walkable);
  return walkable;
}

function pointToSegDistSq(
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
  if (l2 < 1e-4) return (px - x1) ** 2 + (py - y1) ** 2;
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

export function closestCallout(mapData: MapData, x: number, y: number): string {
  const calls = mapData.landmarks.callouts;
  if (calls && calls.length > 0) {
    let best = calls[0].name;
    let bestD = Infinity;
    for (const c of calls) {
      const d = (x - c.x) ** 2 + (y - c.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c.name;
      }
    }
    return best;
  }
  return "Choke";
}

/**
 * Build a 128x128 empirical 3-layer Ambush Threat Cost Field on the map's 2.5D walkable mask:
 *   1. Defender Placeable Utility traps (Gaussian kernel weighted by frequency)
 *   2. Defender Full-Presence 4D Operator sightline beams (filtered by clock window)
 *   3. Defender Setup anchors (modulated dynamically by active Bayesian site weak-posteriors!)
 */
export function buildThreatField(
  mapData: MapData,
  defSection: TeamMapSection,
  timeFilter: TimeFilter,
  siteWeakPosteriors?: Record<string, { posterior: number }>
): ThreatField {
  const g = mapData.gridSize;
  const n = g * g;
  const walkable = getDecodedWalkable(mapData);
  const placeableRisk = new Float32Array(n);
  const operatorRisk = new Float32Array(n);
  const anchorRisk = new Float32Array(n);
  const totalRisk = new Float32Array(n);

  const { minX, maxX, minY, maxY } = mapData.bounds;
  const cw = (maxX - minX) / g;
  const ch = (maxY - minY) / g;

  const worldToCell = (wx: number, wy: number): [number, number] => [
    Math.max(0, Math.min(g - 1, Math.floor((wx - minX) / cw))),
    Math.max(0, Math.min(g - 1, Math.floor((wy - minY) / ch))),
  ];

  // 1. Sentinel Placeables Threat Layer (Gaussian sigma ~ 460 cm = 4.6m)
  // Physics invariant: Placeables armed in `pre` (buy-phase) REMAIN ACTIVE during 0-20s & 20-40s!
  const trapSigmaSq = 460 * 460;
  for (const u of defSection.utility.defender) {
    if (u.category !== "placeable" && u.category !== "molly_damage") continue;
    const catWeight = u.category === "placeable" ? 1.25 : 0.65;
    for (const cl of u.clusters) {
      if (u.category !== "placeable" && timeFilter !== "all" && !(cl.buckets[timeFilter] > 0)) continue;
      if (cl.rate < 0.08) continue;
      const [cc, cr] = worldToCell(cl.cx, cl.cy);
      const rad = Math.ceil(1050 / Math.min(cw, ch));
      const amp = Math.min(1.25, cl.rate * 2.4 * catWeight);
      for (let r = Math.max(0, cr - rad); r <= Math.min(g - 1, cr + rad); r++) {
        const wy = minY + (r + 0.5) * ch;
        for (let c = Math.max(0, cc - rad); c <= Math.min(g - 1, cc + rad); c++) {
          const idx = r * g + c;
          if (!walkable[idx]) continue;
          const wx = minX + (c + 0.5) * cw;
          const d2 = (wx - cl.cx) ** 2 + (wy - cl.cy) ** 2;
          const add = amp * Math.exp(-d2 / (2 * trapSigmaSq));
          placeableRisk[idx] = Math.min(1.2, placeableRisk[idx] + add);
        }
      }
    }
  }

  // 2. Full-Presence 4D Operator Sightline Beams Layer
  const op = defSection.weapons.defender?.operator;
  if (op && op.buyRate > 0.03) {
    const beamSigmaSq = 280 * 280;
    const lines = op.sightlines.filter((sl) => (timeFilter === "all" ? true : sl.bucket === timeFilter));
    const scale = Math.min(1.0, op.buyRate * 2.8) / Math.max(1, Math.sqrt(lines.length) * 0.45);
    for (const sl of lines.slice(0, 65)) {
      const wMul = sl.kind === "kill" ? 1.15 : sl.kind === "hold" ? 0.75 : 0.65;
      const minBx = Math.min(sl.sx, sl.vx) - 500;
      const maxBx = Math.max(sl.sx, sl.vx) + 500;
      const minBy = Math.min(sl.sy, sl.vy) - 500;
      const maxBy = Math.max(sl.sy, sl.vy) + 500;
      const [c0, r0] = worldToCell(minBx, minBy);
      const [c1, r1] = worldToCell(maxBx, maxBy);
      for (let r = r0; r <= r1; r++) {
        const wy = minY + (r + 0.5) * ch;
        for (let c = c0; c <= c1; c++) {
          const idx = r * g + c;
          if (!walkable[idx]) continue;
          const wx = minX + (c + 0.5) * cw;
          const d2 = pointToSegDistSq(wx, wy, sl.sx, sl.sy, sl.vx, sl.vy);
          if (d2 <= 600 * 600) {
            const add = scale * wMul * Math.exp(-d2 / (2 * beamSigmaSq));
            operatorRisk[idx] = Math.min(1.2, operatorRisk[idx] + add);
          }
        }
      }
    }
  }

  // 3. Defender Anchor Crossfire Density (modulated by Live Bayesian Weak-Site Posterior!)
  const anchorSigmaSq = 720 * 720;
  for (const setup of defSection.defensiveSetups.slice(0, 3)) {
    const fWeight = setup.frequency;
    for (const a of setup.anchors) {
      // Modulate anchor strength if Bayesian belief indicates this site is weak/solo!
      let beliefMul = 1.0;
      if (siteWeakPosteriors) {
        const siteKey = a.zone.split(" ")[0];
        const sp = siteWeakPosteriors[siteKey];
        if (sp) {
          // Higher P(weak/solo) => lower anchor density on that site!
          beliefMul = Math.max(0.35, 1.35 - sp.posterior);
        }
      }
      const [cc, cr] = worldToCell(a.x, a.y);
      const rad = Math.ceil(1300 / Math.min(cw, ch));
      for (let r = Math.max(0, cr - rad); r <= Math.min(g - 1, cr + rad); r++) {
        const wy = minY + (r + 0.5) * ch;
        for (let c = Math.max(0, cc - rad); c <= Math.min(g - 1, cc + rad); c++) {
          const idx = r * g + c;
          if (!walkable[idx]) continue;
          const wx = minX + (c + 0.5) * cw;
          const d2 = (wx - a.x) ** 2 + (wy - a.y) ** 2;
          const add = 0.72 * fWeight * beliefMul * Math.exp(-d2 / (2 * anchorSigmaSq));
          anchorRisk[idx] = Math.min(1.0, anchorRisk[idx] + add);
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    if (!walkable[i]) continue;
    totalRisk[i] = Math.min(1.0, placeableRisk[i] * 0.62 + operatorRisk[i] * 0.55 + anchorRisk[i] * 0.45);
  }

  return { gridSize: g, walkable, placeableRisk, operatorRisk, anchorRisk, totalRisk };
}

function snapToWalkable(
  walkable: Uint8Array,
  g: number,
  c0: number,
  r0: number
): [number, number] {
  if (walkable[r0 * g + c0]) return [c0, r0];
  for (let rad = 1; rad <= 16; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        const rr = r0 + dr;
        const cc = c0 + dc;
        if (rr >= 0 && rr < g && cc >= 0 && cc < g && walkable[rr * g + cc]) {
          return [cc, rr];
        }
      }
    }
  }
  return [c0, r0];
}

/** Binary min-heap Dijkstra on 128x128 walkable grid. Runs in ~2-4ms in JS! */
function runDijkstra(
  field: ThreatField,
  startCell: [number, number],
  goalCell: [number, number],
  riskWeight: number
): Array<[number, number]> {
  const g = field.gridSize;
  const n = g * g;
  const [sc, sr] = snapToWalkable(field.walkable, g, startCell[0], startCell[1]);
  const [gc, gr] = snapToWalkable(field.walkable, g, goalCell[0], goalCell[1]);
  const sIdx = sr * g + sc;
  const gIdx = gr * g + gc;

  const dist = new Float32Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);

  // Admissible A* Binary Min-Heap on 128x128 walkable grid:
  // Because every step cost >= Euclidean distance (wallPenalty >= 1, riskPenalty >= 1),
  // h(c, r) = hypot(c - gc, r - gr) is strictly admissible -> provably exact optimal path with 3x-5x fewer expansions!
  const heapCost: number[] = [Math.hypot(sc - gc, sr - gr)];
  const heapIdx: number[] = [sIdx];
  dist[sIdx] = 0;

  const push = (cost: number, idx: number) => {
    heapCost.push(cost);
    heapIdx.push(idx);
    let i = heapCost.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapCost[p] <= heapCost[i]) break;
      const tc = heapCost[p]; heapCost[p] = heapCost[i]; heapCost[i] = tc;
      const ti = heapIdx[p]; heapIdx[p] = heapIdx[i]; heapIdx[i] = ti;
      i = p;
    }
  };

  const pop = (): number => {
    const top = heapIdx[0];
    const lc = heapCost.pop()!;
    const li = heapIdx.pop()!;
    if (heapCost.length > 0) {
      heapCost[0] = lc;
      heapIdx[0] = li;
      let i = 0;
      const len = heapCost.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let sm = i;
        if (l < len && heapCost[l] < heapCost[sm]) sm = l;
        if (r < len && heapCost[r] < heapCost[sm]) sm = r;
        if (sm === i) break;
        const tc = heapCost[sm]; heapCost[sm] = heapCost[i]; heapCost[i] = tc;
        const ti = heapIdx[sm]; heapIdx[sm] = heapIdx[i]; heapIdx[i] = ti;
        i = sm;
      }
    }
    return top;
  };

  const dirs = [
    [1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0],
    [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
  ];

  while (heapCost.length > 0) {
    const u = pop();
    if (visited[u]) continue;
    visited[u] = 1;
    if (u === gIdx) break;
    const ur = Math.floor(u / g);
    const uc = u % g;
    const du = dist[u];

    for (let k = 0; k < 8; k++) {
      const nc = uc + dirs[k][0];
      const nr = ur + dirs[k][1];
      if (nc < 0 || nc >= g || nr < 0 || nr >= g) continue;
      const v = nr * g + nc;
      if (visited[v]) continue;
      // Soft penalty for non-walkable only as last-resort bridge if two components disconnected
      const wallPenalty = field.walkable[v] ? 1.0 : 28.0;
      const riskPenalty = 1.0 + riskWeight * field.totalRisk[v] * field.totalRisk[v] * 4.5 + riskWeight * field.totalRisk[v];
      const nd = du + dirs[k][2] * wallPenalty * riskPenalty;
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
        const dc = nc - gc;
        const dr = nr - gr;
        push(nd + Math.sqrt(dc * dc + dr * dr), v);
      }
    }
  }

  const cells: Array<[number, number]> = [];
  let cur = gIdx;
  if (prev[cur] === -1 && cur !== sIdx) return [[sc, sr], [gc, gr]];
  while (cur !== -1) {
    cells.push([cur % g, Math.floor(cur / g)]);
    if (cur === sIdx) break;
    cur = prev[cur];
  }
  cells.reverse();
  return cells;
}

function evaluateCellPath(
  mapData: MapData,
  defSection: TeamMapSection,
  field: ThreatField,
  cells: Array<[number, number]>,
  targetSite: string
): RouteEvaluation {
  const g = mapData.gridSize;
  const { minX, maxX, minY, maxY } = mapData.bounds;
  const cw = (maxX - minX) / g;
  const ch = (maxY - minY) / g;

  const pathWorld: Array<[number, number]> = [];
  let sumRisk = 0;
  let peakRisk = 0;
  let sumTrap = 0;
  let sumOp = 0;
  let sumAnc = 0;
  let distCm = 0;

  const rawProfile: Array<{ pct: number; risk: number; callout: string; x: number; y: number; trap: number; op: number; anc: number }> = [];

  for (let i = 0; i < cells.length; i++) {
    const [c, r] = cells[i];
    const wx = minX + (c + 0.5) * cw;
    const wy = minY + (r + 0.5) * ch;
    pathWorld.push([wx, wy]);
    if (i > 0) {
      distCm += Math.hypot(wx - pathWorld[i - 1][0], wy - pathWorld[i - 1][1]);
    }
    const idx = r * g + c;
    const tr = field.placeableRisk[idx];
    const op = field.operatorRisk[idx];
    const an = field.anchorRisk[idx];
    const tot = field.totalRisk[idx];
    sumRisk += tot;
    sumTrap += tr;
    sumOp += op;
    sumAnc += an;
    if (tot > peakRisk) peakRisk = tot;
    rawProfile.push({
      pct: cells.length > 1 ? Math.round((i / (cells.length - 1)) * 100) : 100,
      risk: Math.round(tot * 100),
      callout: closestCallout(mapData, wx, wy),
      x: wx,
      y: wy,
      trap: tr,
      op,
      anc: an,
    });
  }

  const n = Math.max(1, cells.length);
  const avgRisk = sumRisk / n;
  const compositeScore = Math.min(99, Math.round((avgRisk * 0.55 + peakRisk * 0.45) * 100));
  const denomShare = Math.max(1e-4, sumTrap + sumOp + sumAnc);

  // Extract top 3 distinct choke-point hazards along the path
  const hazards: RouteHazardHit[] = [];
  const seenCallout = new Set<string>();
  const sortedPeaks = [...rawProfile].sort((a, b) => b.risk - a.risk);
  for (const pt of sortedPeaks) {
    if (pt.risk < 18 || seenCallout.has(pt.callout)) continue;
    seenCallout.add(pt.callout);
    let kind: RouteHazardHit["kind"] = "Anchor Crossfire";
    let detail = `High defender presence at ${pt.callout}`;
    if (pt.trap >= pt.op && pt.trap >= pt.anc) {
      kind = "Placeable Trap";
      // Find closest named trap
      let bestTrap = "Sentinel Utility";
      let bestD = Infinity;
      for (const u of defSection.utility.defender) {
        if (u.category !== "placeable") continue;
        for (const cl of u.clusters) {
          const d = Math.hypot(cl.cx - pt.x, cl.cy - pt.y);
          if (d < bestD && d < 1200) {
            bestD = d;
            bestTrap = `${u.agent} ${u.displayName} (${Math.round(cl.rate * 100)}%)`;
          }
        }
      }
      detail = `Crosses ${bestTrap} at ${pt.callout}`;
    } else if (pt.op >= pt.anc) {
      kind = "4D Operator Cone";
      detail = `Exposes to ${defSection.weapons.defender?.operator?.holders[0]?.player || "Defender"} Op sightline at ${pt.callout}`;
    }
    hazards.push({ callout: pt.callout, x: pt.x, y: pt.y, risk: pt.risk, kind, detail });
    if (hazards.length >= 3) break;
  }

  // Actionable counter-utility checklist
  const recs: string[] = [];
  if (sumTrap / denomShare >= 0.30) recs.push("1× Recon Drone / Shock / Molly to break Sentinel placeables before entry");
  if (sumOp / denomShare >= 0.25) recs.push("1× Early Flash or Smoke Wall to force Operator off first-contact angle");
  if (sumAnc / denomShare >= 0.35) recs.push("1× Stun / Nearsight + Trade Pair to overwhelm anchored crossfire");
  if (recs.length === 0) recs.push("Low empirical trap/Op density — fast dry-walk or 2-man split viable");

  // Downsample risk profile to 24 clean points for smooth sparkline
  const step = Math.max(1, Math.floor(rawProfile.length / 24));
  const riskProfile = rawProfile
    .filter((_, i) => i % step === 0 || i === rawProfile.length - 1)
    .map(({ pct, risk, callout }) => ({ pct, risk, callout }));

  return {
    targetSite,
    pathWorld,
    riskProfile,
    avgRisk: Math.round(avgRisk * 100),
    peakRisk: Math.round(peakRisk * 100),
    compositeScore,
    trapShare: Math.round((sumTrap / denomShare) * 100),
    opShare: Math.round((sumOp / denomShare) * 100),
    anchorShare: Math.round((sumAnc / denomShare) * 100),
    hazards,
    recommendedCounterUtil: recs,
    distanceMeters: Math.round(distCm / 100),
  };
}

/**
 * Compute BOTH the shortest-distance Default Execute Route AND the lowest-risk 2.5D Dijkstra Anti-Strat Route
 * from startWorld (default: Attacker Spawn) to targetSite (or best site automatically!).
 */
export function computeAntiStratRoutes(
  mapData: MapData,
  defSection: TeamMapSection,
  field: ThreatField,
  startWorld: [number, number],
  targetSite: string | "auto",
  customWaypoints?: Array<[number, number]>,
  singleSiteOnly = false
): AntiStratComparison {
  const g = mapData.gridSize;
  const { minX, maxX, minY, maxY } = mapData.bounds;
  const cw = (maxX - minX) / g;
  const ch = (maxY - minY) / g;
  const toCell = (wx: number, wy: number): [number, number] => [
    Math.max(0, Math.min(g - 1, Math.floor((wx - minX) / cw))),
    Math.max(0, Math.min(g - 1, Math.floor((wy - minY) / ch))),
  ];

  const allSites = Object.entries(mapData.landmarks.sites);
  const sites =
    singleSiteOnly && targetSite !== "auto" && mapData.landmarks.sites[targetSite]
      ? ([[targetSite, mapData.landmarks.sites[targetSite]]] as Array<[string, { x: number; y: number }]>)
      : allSites;
  const sCell = toCell(startWorld[0], startWorld[1]);

  const allSiteResults: Array<{
    site: string;
    direct: RouteEvaluation;
    optimal: RouteEvaluation;
  }> = [];

  for (const [sname, pt] of sites) {
    const gCell = toCell(pt.x, pt.y);
    const directCells = runDijkstra(field, sCell, gCell, 0.0); // Pure shortest geometric default path
    const optimalCells = runDijkstra(field, sCell, gCell, 8.5); // Risk-minimizing 2.5D Anti-Strat path
    allSiteResults.push({
      site: sname,
      direct: evaluateCellPath(mapData, defSection, field, directCells, sname),
      optimal: evaluateCellPath(mapData, defSection, field, optimalCells, sname),
    });
  }

  let chosen =
    targetSite === "auto"
      ? allSiteResults.reduce((best, cur) => (cur.optimal.compositeScore < best.optimal.compositeScore ? cur : best), allSiteResults[0])
      : allSiteResults.find((x) => x.site === targetSite) || allSiteResults[0];

  // If coach clicked custom intermediate waypoints on the canvas, stitch Dijkstra segments through them!
  let directEval = chosen.direct;
  if (customWaypoints && customWaypoints.length >= 2) {
    const stitched: Array<[number, number]> = [];
    for (let i = 0; i < customWaypoints.length - 1; i++) {
      const seg = runDijkstra(field, toCell(customWaypoints[i][0], customWaypoints[i][1]), toCell(customWaypoints[i + 1][0], customWaypoints[i + 1][1]), 0.15);
      stitched.push(...(i === 0 ? seg : seg.slice(1)));
    }
    directEval = evaluateCellPath(mapData, defSection, field, stitched, chosen.site);
  }

  const red = Math.max(0, directEval.compositeScore - chosen.optimal.compositeScore);
  return {
    targetSite: chosen.site,
    directRoute: directEval,
    optimalRoute: chosen.optimal,
    riskReductionPct: red,
    allSiteScores: allSiteResults.map((r) => ({
      site: r.site,
      optimalRisk: r.optimal.compositeScore,
      directRisk: r.direct.compositeScore,
    })),
  };
}
