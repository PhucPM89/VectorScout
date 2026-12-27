import type { MapData, TeamMapSection } from "../types";
import type { CounterUtilityItem } from "./wargame";
import { isBlockedBySmoke } from "./wargame";

export interface PovColumnSample {
  distWorld: number;
  perpDist: number;
  hitX: number;
  hitY: number;
  sideShade: number;
}

export interface PovSceneResult {
  camX: number;
  camY: number;
  camAngle: number;
  targetCallout: string;
  columns: PovColumnSample[];
  opLasers: Array<{
    screenX0: number;
    screenX1: number;
    dist0: number;
    dist1: number;
    player: string;
    occludedBySmoke: boolean;
  }>;
  smokeSpheres: Array<{
    screenX: number;
    perpDist: number;
    radiusWorld: number;
    callout: string;
  }>;
  traps: Array<{
    screenX: number;
    perpDist: number;
    name: string;
  }>;
}

function decodeHexBit(hexRow: string, col: number): boolean {
  const nibbleFromRight = Math.floor(col / 4);
  const bitInNibble = col % 4;
  const charIdx = hexRow.length - 1 - nibbleFromRight;
  if (charIdx < 0 || charIdx >= hexRow.length) return false;
  return ((parseInt(hexRow[charIdx], 16) >> bitInNibble) & 1) === 1;
}

function isWallAtWorld(mapData: MapData, wx: number, wy: number): boolean {
  const { minX, maxX, minY, maxY } = mapData.bounds;
  const g = mapData.gridSize;
  const c = Math.floor(((wx - minX) / Math.max(1, maxX - minX)) * g);
  const r = Math.floor(((wy - minY) / Math.max(1, maxY - minY)) * g);
  if (r < 0 || r >= g || c < 0 || c >= g) return true;
  const row = mapData.wallHex[r];
  if (!row) return false;
  return decodeHexBit(row, c);
}

/**
 * TRUE FIRST-PERSON 3D PRO-POV RAYCASTER OVER OFFICIAL RIOT MAP GEOMETRY (VectorScout v18)
 *
 * Drops the coach straight into the entry fragger's eyes inside real Riot `wallHex` corridors,
 * projecting opponent 4D Operator laser sightlines, Sentinel traps, and 3D Counter-Smoke spheres
 * right in front of the player!
 */
export function computeProPov3DScene(
  mapData: MapData,
  mapSection: TeamMapSection,
  camX: number,
  camY: number,
  camAngle: number,
  counterUtil: CounterUtilityItem[],
  numCols = 160,
  fovRad = 1.28
): PovSceneResult {
  const columns: PovColumnSample[] = new Array(numCols);
  const maxDist = 4200;
  const stepSize = 36;

  for (let i = 0; i < numCols; i++) {
    const u = (i + 0.5) / numCols - 0.5;
    const ang = camAngle + u * fovRad;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);

    let d = 55;
    let hx = camX + dx * maxDist;
    let hy = camY + dy * maxDist;
    let sideShade = 1.0;

    while (d < maxDist) {
      const tx = camX + dx * d;
      const ty = camY + dy * d;
      if (isWallAtWorld(mapData, tx, ty)) {
        hx = tx;
        hy = ty;
        // Differentiate N/S vs E/W corridor walls for crisp 3D shading
        const prevXWall = isWallAtWorld(mapData, tx - dx * stepSize, ty);
        sideShade = prevXWall ? 0.78 : 1.0;
        break;
      }
      d += stepSize;
    }

    const perpDist = Math.max(45, d * Math.cos(ang - camAngle));
    columns[i] = { distWorld: d, perpDist, hitX: hx, hitY: hy, sideShade };
  }

  const projectPoint = (wx: number, wy: number): { screenX: number; perpDist: number } | null => {
    const dx = wx - camX;
    const dy = wy - camY;
    const dist = Math.hypot(dx, dy);
    if (dist < 40 || dist > 4800) return null;
    let rel = Math.atan2(dy, dx) - camAngle;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (Math.abs(rel) > fovRad * 0.62) return null;
    return {
      screenX: 0.5 + rel / fovRad,
      perpDist: Math.max(45, dist * Math.cos(rel)),
    };
  };

  const smokes = counterUtil.filter((u) => u.kind === "smoke");

  // Project opponent 4D Operator sightlines into 1st-Person POV!
  const opProfile = mapSection.weapons.defender?.operator;
  const opLasers: PovSceneResult["opLasers"] = [];
  for (const sl of (opProfile?.sightlines || []).slice(0, 14)) {
    const p0 = projectPoint(sl.sx, sl.sy);
    const p1 = projectPoint(sl.vx, sl.vy);
    if (!p0 && !p1) continue;
    const a = p0 || p1!;
    const b = p1 || p0!;
    const occludedBySmoke = isBlockedBySmoke(sl.sx, sl.sy, sl.vx, sl.vy, smokes);
    opLasers.push({
      screenX0: a.screenX,
      screenX1: b.screenX,
      dist0: a.perpDist,
      dist1: b.perpDist,
      player: sl.player,
      occludedBySmoke,
    });
  }

  // Project deployed 3D volumetric Counter-Smoke spheres!
  const smokeSpheres: PovSceneResult["smokeSpheres"] = [];
  for (const sm of smokes) {
    const p = projectPoint(sm.x, sm.y);
    if (p) {
      smokeSpheres.push({
        screenX: p.screenX,
        perpDist: p.perpDist,
        radiusWorld: sm.radiusWorld,
        callout: sm.callout,
      });
    }
  }

  // Project Sentinel Placeable Traps in front of the entry player!
  const traps: PovSceneResult["traps"] = [];
  for (const u of mapSection.utility.defender) {
    if (u.category !== "placeable") continue;
    for (const cl of u.clusters.slice(0, 2)) {
      const p = projectPoint(cl.cx, cl.cy);
      if (p) traps.push({ screenX: p.screenX, perpDist: p.perpDist, name: u.displayName });
    }
  }

  return {
    camX,
    camY,
    camAngle,
    targetCallout: `${mapSection.map.toUpperCase()} ENTRY POV`,
    columns,
    opLasers,
    smokeSpheres,
    traps,
  };
}
