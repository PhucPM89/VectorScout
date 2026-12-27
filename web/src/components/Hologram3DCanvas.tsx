import React, { useEffect, useMemo, useRef, useState } from "react";
import { Rotate3d, Pause, Play } from "lucide-react";
import type { MapData, MiniReplay, TeamMapSection } from "../types";
import type { AntiStratComparison, ThreatField } from "../utils/dijkstra";
import type { CounterUtilityItem, WargameEvaluation } from "../utils/wargame";
import { computeProPov3DScene } from "../utils/povRaycast3d";

interface Props {
  mapData: MapData;
  mapSection: TeamMapSection;
  routeComparison?: AntiStratComparison | null;
  threatField?: ThreatField | null;
  wargameEval?: WargameEvaluation | null;
  counterUtil?: CounterUtilityItem[];
  customWaypoints?: Array<[number, number]>;
  activeReplay?: MiniReplay | null;
  replayTime?: number;
}

function decodeHexBit(hexRow: string, col: number): boolean {
  const nibbleFromRight = Math.floor(col / 4);
  const bitInNibble = col % 4;
  const charIdx = hexRow.length - 1 - nibbleFromRight;
  if (charIdx < 0 || charIdx >= hexRow.length) return false;
  return ((parseInt(hexRow[charIdx], 16) >> bitInNibble) & 1) === 1;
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

/** Draw an affine-mapped textured triangle from source image UV -> destination canvas triangle */
function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x0: number, y0: number, u0: number, v0: number,
  x1: number, y1: number, u1: number, v1: number,
  x2: number, y2: number, u2: number, v2: number
) {
  const denom = u0 * (v1 - v2) + u1 * (v2 - v0) + u2 * (v0 - v1);
  if (Math.abs(denom) < 1e-5) return;
  const a = (x0 * (v1 - v2) + x1 * (v2 - v0) + x2 * (v0 - v1)) / denom;
  const b = (y0 * (v1 - v2) + y1 * (v2 - v0) + y2 * (v0 - v1)) / denom;
  const c = (x0 * (u2 - u1) + x1 * (u0 - u2) + x2 * (u1 - u0)) / denom;
  const d = (y0 * (u2 - u1) + y1 * (u0 - u2) + y2 * (u1 - u0)) / denom;
  const e = (x0 * (u1 * v2 - u2 * v1) + x1 * (u2 * v0 - u0 * v2) + x2 * (u0 * v1 - u1 * v0)) / denom;
  const f = (y0 * (u1 * v2 - u2 * v1) + y1 * (u2 * v0 - u0 * v2) + y2 * (u0 * v1 - u1 * v0)) / denom;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

/**
 * VectorScout v7 60fps Textured 3D Holographic War-Table:
 * - Perspective-correct 8x8 mesh projection of the ACTUAL Official Riot Tactical Minimap PNG!
 * - Extruded 3D architectural walls from mapData.wallHex (ΔZ height)
 * - 3D Parabolic Utility Arcs, 3D Smoke-Clipped Operator Lasers, Custom Strat Path & Live 3D Pro Replays!
 */
export const Hologram3DCanvas: React.FC<Props> = ({
  mapData,
  mapSection,
  routeComparison,
  threatField = null,
  wargameEval,
  counterUtil = [],
  customWaypoints = [],
  activeReplay = null,
  replayTime = 0,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [minimapImg, setMinimapImg] = useState<HTMLImageElement | null>(null);
  const [yaw, setYaw] = useState<number>(-0.36);
  const [pitch, setPitch] = useState<number>(0.84);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(true);
  const [followCam, setFollowCam] = useState<boolean>(false);
  const [proPovMode, setProPovMode] = useState<boolean>(false);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const yawRef = useRef<number>(yaw);
  const pitchRef = useRef<number>(pitch);

  useEffect(() => { yawRef.current = yaw; }, [yaw]);
  useEffect(() => { pitchRef.current = pitch; }, [pitch]);

  useEffect(() => {
    const src = mapData.landmarks.minimap?.image;
    if (!src) { setMinimapImg(null); return; }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { if (!cancelled) setMinimapImg(img); };
    img.onerror = () => { if (!cancelled) setMinimapImg(null); };
    img.src = src;
    return () => { cancelled = true; };
  }, [mapData]);

  // Exact world -> Riot minimap UV (0..1) -> normalized 3D war-table coords (-1..1)
  const geo = useMemo(() => {
    const mm = mapData.landmarks.minimap;
    const g = mapData.gridSize;
    const step = Math.max(2, Math.floor(g / 42));
    const { minX, maxX, minY, maxY } = mapData.bounds;
    const span = Math.max(maxX - minX, maxY - minY, 1);

    const worldToNorm = (wx: number, wy: number): [number, number] => {
      if (mm) {
        const u = wy * mm.xMultiplier + mm.xScalarToAdd;
        const v = wx * mm.yMultiplier + mm.yScalarToAdd;
        return [(u - 0.5) * 2.0, (v - 0.5) * 2.0];
      }
      return [((wx - (minX + maxX) / 2) / span) * 2.0, ((wy - (minY + maxY) / 2) / span) * 2.0];
    };

    const wallPts: Array<[number, number]> = [];
    for (let r = 0; r < g; r += step) {
      const bRow = mapData.wallHex[r];
      if (!bRow) continue;
      const wy = minY + ((r + 0.5) / g) * (maxY - minY);
      for (let c = 0; c < g; c += step) {
        if (decodeHexBit(bRow, c)) {
          const wx = minX + ((c + 0.5) / g) * (maxX - minX);
          wallPts.push(worldToNorm(wx, wy));
        }
      }
    }
    return { wallPts, worldToNorm, span };
  }, [mapData]);

  useEffect(() => {
    let rafId = 0;
    let phase = 0;

    const render = () => {
      phase += 0.025;
      if (autoOrbit && !dragRef.current.active) {
        yawRef.current += 0.0038;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = 640;
      const H = 640;
      ctx.fillStyle = "#040813";
      ctx.fillRect(0, 0, W, H);

      // VectorScout v18: FIRST-PERSON PRO-POV INSIDE OFFICIAL RIOT MAP CORRIDORS!
      if (proPovMode) {
        const activePath =
          customWaypoints.length >= 2
            ? customWaypoints
            : wargameEval?.counterfactualRoute.directRoute.pathWorld ||
              routeComparison?.optimalRoute.pathWorld ||
              [];
        const sites = Object.values(mapData.landmarks.sites);
        const atkSpawn = mapData.landmarks.attackerSpawn;
        const targetPt = sites[0] || { x: 0, y: 0 };

        let camX = (atkSpawn.x + targetPt.x) * 0.5;
        let camY = (atkSpawn.y + targetPt.y) * 0.5;
        let baseAng = Math.atan2(targetPt.y - atkSpawn.y, targetPt.x - atkSpawn.x);

        if (activePath.length >= 2) {
          const idx = Math.min(activePath.length - 2, Math.floor(((phase * 0.35) % 1) * (activePath.length - 1)));
          const nxt = activePath[Math.min(activePath.length - 1, idx + 1)];
          camX = activePath[idx][0];
          camY = activePath[idx][1];
          baseAng = Math.atan2(nxt[1] - camY, nxt[0] - camX);
        }

        const camAngle = baseAng + (autoOrbit ? Math.sin(phase * 0.45) * 0.35 : yawRef.current);
        const pov = computeProPov3DScene(mapData, mapSection, camX, camY, camAngle, counterUtil, 160, 1.28);
        const horizon = H * 0.5;

        // Tactical sky & floor gradients
        const ceilG = ctx.createLinearGradient(0, 0, 0, horizon);
        ceilG.addColorStop(0, "#05070D");
        ceilG.addColorStop(1, "#0C1220");
        ctx.fillStyle = ceilG;
        ctx.fillRect(0, 0, W, horizon);

        const floorG = ctx.createLinearGradient(0, horizon, 0, H);
        floorG.addColorStop(0, "#0A0F1A");
        floorG.addColorStop(1, "#161D2C");
        ctx.fillStyle = floorG;
        ctx.fillRect(0, horizon, W, H - horizon);

        // Render 160 real Riot wallHex 3D corridor columns!
        const colW = W / pov.columns.length;
        for (let i = 0; i < pov.columns.length; i++) {
          const c = pov.columns[i];
          const wallH = Math.min(H * 0.92, (H * 430) / c.perpDist);
          const top = horizon - wallH * 0.5;
          const fog = Math.max(0.14, 1 - c.perpDist / 3800);
          const seam = Math.abs(((c.hitX + c.hitY) % 260) - 130) < 18 ? 0.72 : 1.0;
          const r = Math.round(34 * fog * c.sideShade * seam);
          const g = Math.round(46 * fog * c.sideShade * seam);
          const b = Math.round(68 * fog * c.sideShade * seam);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(i * colW, top, colW + 0.8, wallH);

          // Crisp architectural cyan top/bottom trim
          ctx.fillStyle = `rgba(56, 189, 248, ${0.42 * fog})`;
          ctx.fillRect(i * colW, top, colW + 0.8, 1.8);
          ctx.fillRect(i * colW, top + wallH - 1.8, colW + 0.8, 1.8);
        }

        // Render Enemy 4D Operator Lasers in 1st-person perspective!
        for (const sl of pov.opLasers) {
          const x0 = sl.screenX0 * W;
          const x1 = sl.screenX1 * W;
          const y0 = horizon + Math.min(90, 26000 / sl.dist0) * 0.12;
          const y1 = horizon + Math.min(90, 26000 / sl.dist1) * 0.12;
          ctx.save();
          ctx.strokeStyle = sl.occludedBySmoke ? "rgba(16, 185, 129, 0.75)" : "#FF4655";
          ctx.lineWidth = sl.occludedBySmoke ? 2 : 3.2;
          if (sl.occludedBySmoke) ctx.setLineDash([6, 5]);
          ctx.shadowBlur = sl.occludedBySmoke ? 0 : 12;
          ctx.shadowColor = "#FF4655";
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
          ctx.restore();
        }

        // Render 3D Volumetric Purple Counter-Smoke Spheres blocking sightlines!
        for (const sm of pov.smokeSpheres.sort((a, b) => b.perpDist - a.perpDist)) {
          const sx = sm.screenX * W;
          const rad = Math.min(220, (sm.radiusWorld * 290) / sm.perpDist);
          const grad = ctx.createRadialGradient(sx, horizon, rad * 0.12, sx, horizon, rad);
          grad.addColorStop(0, "rgba(139, 92, 246, 0.86)");
          grad.addColorStop(0.7, "rgba(109, 40, 217, 0.58)");
          grad.addColorStop(1, "rgba(76, 29, 149, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(sx, horizon, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = "800 10px 'JetBrains Mono', monospace";
          ctx.fillStyle = "#EDE9FE";
          ctx.textAlign = "center";
          ctx.fillText(`SMOKE · ${sm.callout}`, sx, horizon - rad * 0.55);
        }

        // Render Sentinel Placeable Traps
        for (const tr of pov.traps) {
          const sx = tr.screenX * W;
          const sy = horizon + Math.min(180, (H * 200) / tr.perpDist);
          ctx.fillStyle = "#FACC15";
          ctx.beginPath();
          ctx.arc(sx, sy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = "700 9px 'JetBrains Mono', monospace";
          ctx.fillStyle = "#FDE68A";
          ctx.textAlign = "center";
          ctx.fillText(tr.name.toUpperCase(), sx, sy - 10);
        }

        // VALORANT Tactical Crosshair + POV HUD
        ctx.strokeStyle = "#10B981";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 12, horizon);
        ctx.lineTo(W / 2 - 4, horizon);
        ctx.moveTo(W / 2 + 4, horizon);
        ctx.lineTo(W / 2 + 12, horizon);
        ctx.moveTo(W / 2, horizon - 12);
        ctx.lineTo(W / 2, horizon - 4);
        ctx.moveTo(W / 2, horizon + 4);
        ctx.lineTo(W / 2, horizon + 12);
        ctx.stroke();

        ctx.fillStyle = "rgba(8, 10, 15, 0.8)";
        ctx.fillRect(14, 14, 245, 24);
        ctx.strokeStyle = "rgba(255, 70, 85, 0.55)";
        ctx.strokeRect(14, 14, 245, 24);
        ctx.font = "800 10px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "left";
        ctx.fillText(`1ST-PERSON PRO POV · ${mapData.displayName.toUpperCase()}`, 22, 30);

        rafId = requestAnimationFrame(render);
        return;
      }

      const bgGrad = ctx.createRadialGradient(W / 2, H * 0.54, 40, W / 2, H * 0.54, 340);
      bgGrad.addColorStop(0, "rgba(14, 165, 233, 0.18)");
      bgGrad.addColorStop(1, "rgba(4, 8, 19, 0)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      const cyaw = Math.cos(yawRef.current);
      const syaw = Math.sin(yawRef.current);
      const cp = Math.cos(pitchRef.current);
      const sp = Math.sin(pitchRef.current);

      // v16 Broadcast 3D Chase-Camera: lock onto moving entry agent during replays/forks!
      let focusX = 0;
      let focusY = 0;
      let zoomScale = 255;
      if (followCam && activeReplay) {
        const firstAtkId =
          Object.keys(activeReplay.players).find((id) => activeReplay.players[id].side === "attacker") ||
          Object.keys(activeReplay.players)[0];
        const pt = firstAtkId ? interpolateTrack(activeReplay.tracks[firstAtkId], replayTime) : null;
        if (pt) {
          const [fnx, fny] = geo.worldToNorm(pt[0], pt[1]);
          focusX = fnx;
          focusY = fny;
          zoomScale = 435;
        }
      }

      const project = (nx: number, ny: number, nz: number): [number, number, number] => {
        const lx = nx - focusX;
        const ly = ny - focusY;
        const rx = lx * cyaw - ly * syaw;
        const ry = lx * syaw + ly * cyaw;
        const yTilt = ry * cp - nz * sp;
        const zDepth = ry * sp + nz * cp;
        const camDist = 3.5;
        const persp = camDist / Math.max(0.8, camDist - zDepth * 0.54);
        return [W / 2 + rx * zoomScale * persp, H * 0.54 + yTilt * zoomScale * persp, zDepth];
      };

      // 1. Perspective-Correct Textured Official Riot Minimap Floor (8x8 quad mesh!)
      if (minimapImg && minimapImg.complete && minimapImg.naturalWidth > 0) {
        const iw = minimapImg.naturalWidth;
        const ih = minimapImg.naturalHeight;
        const N = 8;
        ctx.save();
        ctx.globalAlpha = 0.88;
        for (let iy = 0; iy < N; iy++) {
          const v0 = iy / N;
          const v1 = (iy + 1) / N;
          const ny0 = (v0 - 0.5) * 2;
          const ny1 = (v1 - 0.5) * 2;
          for (let ix = 0; ix < N; ix++) {
            const u0 = ix / N;
            const u1 = (ix + 1) / N;
            const nx0 = (u0 - 0.5) * 2;
            const nx1 = (u1 - 0.5) * 2;
            const [p00x, p00y] = project(nx0, ny0, 0);
            const [p10x, p10y] = project(nx1, ny0, 0);
            const [p11x, p11y] = project(nx1, ny1, 0);
            const [p01x, p01y] = project(nx0, ny1, 0);
            drawTexturedTriangle(ctx, minimapImg, p00x, p00y, u0 * iw, v0 * ih, p10x, p10y, u1 * iw, v0 * ih, p11x, p11y, u1 * iw, v1 * ih);
            drawTexturedTriangle(ctx, minimapImg, p00x, p00y, u0 * iw, v0 * ih, p11x, p11y, u1 * iw, v1 * ih, p01x, p01y, u0 * iw, v1 * ih);
          }
        }
        ctx.restore();
      }

      // Holographic Cyan Table Frame
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.32)";
      ctx.lineWidth = 1.6;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
      ctx.beginPath();
      corners.forEach(([cx, cy], i) => {
        const [sx, sy] = project(cx, cy, 0);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      // 2. Solid Extruded 3D Architectural Wall Blocks (Top Cap + Shaded Front/Side Faces!)
      const wallH = Math.min(0.22, Math.max(0.11, (mapData.elevationSpanMeters || 5.5) * 0.025));
      const cellHalf = 0.024;
      const sortedWalls = geo.wallPts
        .map(([nx, ny]) => {
          const b0 = project(nx - cellHalf, ny - cellHalf, 0);
          const b1 = project(nx + cellHalf, ny - cellHalf, 0);
          const b2 = project(nx + cellHalf, ny + cellHalf, 0);
          const b3 = project(nx - cellHalf, ny + cellHalf, 0);
          const t0 = project(nx - cellHalf, ny - cellHalf, wallH);
          const t1 = project(nx + cellHalf, ny - cellHalf, wallH);
          const t2 = project(nx + cellHalf, ny + cellHalf, wallH);
          const t3 = project(nx - cellHalf, ny + cellHalf, wallH);
          return { b0, b1, b2, b3, t0, t1, t2, t3, depth: (b0[2] + b2[2]) * 0.5 };
        })
        .sort((a, b) => a.depth - b.depth);

      for (const w of sortedWalls) {
        // Side face 1 (darker architectural slate)
        ctx.fillStyle = "rgba(18, 28, 44, 0.72)";
        ctx.beginPath();
        ctx.moveTo(w.b0[0], w.b0[1]);
        ctx.lineTo(w.b1[0], w.b1[1]);
        ctx.lineTo(w.t1[0], w.t1[1]);
        ctx.lineTo(w.t0[0], w.t0[1]);
        ctx.closePath();
        ctx.fill();

        // Side face 2 (mid bevel shade)
        ctx.fillStyle = "rgba(28, 44, 68, 0.76)";
        ctx.beginPath();
        ctx.moveTo(w.b1[0], w.b1[1]);
        ctx.lineTo(w.b2[0], w.b2[1]);
        ctx.lineTo(w.t2[0], w.t2[1]);
        ctx.lineTo(w.t1[0], w.t1[1]);
        ctx.closePath();
        ctx.fill();

        // Lit top architectural cap + subtle tactical cyan rim
        ctx.fillStyle = "rgba(56, 189, 248, 0.24)";
        ctx.strokeStyle = "rgba(125, 211, 252, 0.42)";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(w.t0[0], w.t0[1]);
        ctx.lineTo(w.t1[0], w.t1[1]);
        ctx.lineTo(w.t2[0], w.t2[1]);
        ctx.lineTo(w.t3[0], w.t3[1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // 2b. VectorScout v17: 3D VOLUMETRIC THREAT TERRAIN ELEVATION SPIRES!
      if (threatField && !activeReplay) {
        const g = threatField.gridSize;
        const { minX, maxX, minY, maxY } = mapData.bounds;
        const stride = Math.max(2, Math.floor(g / 22));
        for (let r = 0; r < g; r += stride) {
          const wy = minY + ((r + 0.5) / g) * (maxY - minY);
          for (let c = 0; c < g; c += stride) {
            const idx = r * g + c;
            const risk = threatField.totalRisk[idx];
            if (!threatField.walkable[idx] || risk < 0.14) continue;
            const wx = minX + ((c + 0.5) / g) * (maxX - minX);
            const [nx, ny] = geo.worldToNorm(wx, wy);
            const h = Math.min(0.36, 0.06 + risk * 0.34);
            const [bx, by] = project(nx, ny, 0.01);
            const [tx, ty] = project(nx, ny, h);
            const alpha = Math.min(0.85, 0.25 + risk * 0.55);
            ctx.strokeStyle = risk > 0.62 ? `rgba(255, 70, 85, ${alpha})` : `rgba(250, 204, 21, ${alpha * 0.78})`;
            ctx.lineWidth = risk > 0.62 ? 3.2 : 2.1;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            ctx.fillStyle = risk > 0.62 ? "#FF4655" : "#FACC15";
            ctx.beginPath();
            ctx.arc(tx, ty, risk > 0.62 ? 2.6 : 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 3. Floating 3D Site Beacons
      Object.entries(mapData.landmarks.sites).forEach(([sname, pt]) => {
        const [nx, ny] = geo.worldToNorm(pt.x, pt.y);
        const [bx, by] = project(nx, ny, 0.01);
        const [tx, ty] = project(nx, ny, 0.28);
        ctx.save();
        ctx.strokeStyle = "rgba(244, 63, 94, 0.72)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(tx, ty, 12, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(244, 63, 94, 0.28)";
        ctx.fill();
        ctx.strokeStyle = "#fb7185";
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.font = "800 11px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(sname, tx, ty);
        ctx.restore();
      });

      // MODE 3D-A: LIVE 20s PRO REPLAY ON 3D WAR-TABLE!
      if (activeReplay) {
        const deadPids = new Set(activeReplay.kills.filter((k) => k.t <= replayTime).map((k) => k.victimPid));
        for (const c of activeReplay.casts) {
          if (c.t > replayTime || replayTime - c.t > 5) continue;
          const [ox, oy] = geo.worldToNorm(c.ox, c.oy);
          const [px, py] = geo.worldToNorm(c.px, c.py);
          ctx.save();
          ctx.strokeStyle = "rgba(34, 211, 238, 0.85)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (let s = 0; s <= 14; s++) {
            const f = s / 14;
            const [sx, sy] = project(ox + (px - ox) * f, oy + (py - oy) * f, 0.05 + 4 * 0.2 * f * (1 - f));
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
          ctx.restore();
        }
        for (const k of activeReplay.kills) {
          if (k.t > replayTime || replayTime - k.t > 3) continue;
          const [kx, ky] = geo.worldToNorm(k.kx, k.ky);
          const [vx, vy] = geo.worldToNorm(k.vx, k.vy);
          const [ax, ay] = project(kx, ky, 0.12);
          const [bx, by] = project(vx, vy, 0.12);
          ctx.save();
          ctx.strokeStyle = "#f43f5e";
          ctx.lineWidth = 2.6;
          ctx.shadowBlur = 10;
          ctx.shadowColor = "#f43f5e";
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(bx, by);
          ctx.stroke();
          ctx.restore();
        }
        Object.entries(activeReplay.tracks).forEach(([pid, pts]) => {
          const pm = activeReplay.players[pid];
          if (!pm || pts.length === 0) return;
          const cur = interpolateTrack(pts, replayTime);
          if (!cur) return;
          const [nx, ny] = geo.worldToNorm(cur[0], cur[1]);
          const [bx, by] = project(nx, ny, 0.01);
          const [tx, ty] = project(nx, ny, 0.13);
          const col = pm.side === "defender" ? "#38bdf8" : "#fb7185";
          ctx.save();
          ctx.globalAlpha = deadPids.has(pid) ? 0.25 : 1;
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(tx, ty, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
          ctx.font = "700 9px 'Inter', sans-serif";
          ctx.fillStyle = "#f8fafc";
          ctx.textAlign = "center";
          ctx.fillText(pm.name, tx, ty - 9);
          ctx.restore();
        });
      } else {
        // MODE 3D-B: 3D UTILITY ARCS + 4D OP LASERS + COUNTER-UTIL DOMES + DIJKSTRA/CUSTOM PATH
        const placeables = mapSection.utility.defender.filter((u) => u.category === "placeable").slice(0, 4);
        for (const u of placeables) {
          for (const cl of u.clusters.slice(0, 2)) {
            const [ox, oy] = geo.worldToNorm(cl.ox, cl.oy);
            const [cx, cy] = geo.worldToNorm(cl.cx, cl.cy);
            ctx.save();
            ctx.strokeStyle = "rgba(34, 211, 238, 0.78)";
            ctx.lineWidth = 1.9;
            ctx.beginPath();
            for (let s = 0; s <= 16; s++) {
              const f = s / 16;
              const [sx, sy] = project(ox + (cx - ox) * f, oy + (cy - oy) * f, 0.03 + 4 * 0.22 * f * (1 - f));
              if (s === 0) ctx.moveTo(sx, sy);
              else ctx.lineTo(sx, sy);
            }
            ctx.stroke();
            ctx.restore();
          }
        }

        const op = mapSection.weapons.defender?.operator;
        const occludedSet = new Set(
          (wargameEval?.occludedSightlines || []).map((s) => `${Math.round(s.sx)}_${Math.round(s.sy)}`)
        );
        if (op) {
          for (const sl of op.sightlines.slice(0, 14)) {
            const [sx0, sy0] = geo.worldToNorm(sl.sx, sl.sy);
            const [vx0, vy0] = geo.worldToNorm(sl.vx, sl.vy);
            const isCut = occludedSet.has(`${Math.round(sl.sx)}_${Math.round(sl.sy)}`);
            const [ax, ay] = project(sx0, sy0, 0.13);
            const [bx, by] = project(vx0, vy0, 0.13);
            ctx.save();
            if (isCut) {
              ctx.strokeStyle = "rgba(167, 139, 250, 0.5)";
              ctx.setLineDash([4, 4]);
              ctx.lineWidth = 1.4;
            } else {
              ctx.strokeStyle = "rgba(251, 113, 133, 0.88)";
              ctx.shadowBlur = 8;
              ctx.shadowColor = "#f43f5e";
              ctx.lineWidth = 2.0;
            }
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.stroke();
            ctx.restore();
          }
        }

        counterUtil.forEach((item, uIdx) => {
          const [nx, ny] = geo.worldToNorm(item.x, item.y);
          const [bx, by] = project(nx, ny, 0.02);
          const labelZ = 0.24 + (uIdx % 3) * 0.08;
          const [rawTx, ty] = project(nx, ny, labelZ);
          const tx = rawTx + (uIdx - 1) * 36;
          const radPx = Math.max(14, Math.min(46, (item.radiusWorld / geo.span) * 440));
          ctx.save();
          const col = item.kind === "smoke" ? "#A78BFA" : item.kind === "clear" ? "#F59E0B" : "#10B981";
          ctx.fillStyle =
            item.kind === "smoke"
              ? "rgba(139, 92, 246, 0.34)"
              : item.kind === "clear"
              ? "rgba(245, 158, 11, 0.26)"
              : "rgba(16, 185, 129, 0.16)";
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(bx, by, radPx, radPx * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(bx, by, radPx, Math.PI, 0);
          ctx.stroke();

          // Crisp staggered leader line + non-overlapping matte tag
          ctx.strokeStyle = "rgba(255,255,255,0.28)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(bx, by - radPx * 0.45);
          ctx.lineTo(tx, ty);
          ctx.stroke();

          const lbl = item.kind.toUpperCase();
          ctx.font = "700 8.5px 'JetBrains Mono', monospace";
          const lw = ctx.measureText(lbl).width + 10;
          ctx.fillStyle = "rgba(9, 11, 14, 0.92)";
          ctx.fillRect(tx - lw / 2, ty - 14, lw, 14);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.strokeRect(tx - lw / 2, ty - 14, lw, 14);
          ctx.fillStyle = "#F8FAFC";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(lbl, tx, ty - 7);
          ctx.restore();
        });

        const activePath =
          customWaypoints.length >= 2
            ? customWaypoints
            : (wargameEval?.counterfactualRoute || routeComparison)?.optimalRoute.pathWorld || [];
        if (activePath.length >= 2) {
          ctx.save();
          const pathCol = customWaypoints.length >= 2 ? "#38bdf8" : "#10b981";
          ctx.strokeStyle = pathCol;
          ctx.shadowBlur = 12;
          ctx.shadowColor = pathCol;
          ctx.lineWidth = 3.6;
          ctx.beginPath();
          activePath.forEach(([wx, wy], i) => {
            const [nx, ny] = geo.worldToNorm(wx, wy);
            const [sx, sy] = project(nx, ny, 0.07);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          });
          ctx.stroke();
          ctx.shadowBlur = 0;
          const pIdx = Math.floor(((phase * 8) % activePath.length + activePath.length) % activePath.length);
          const [pnx, pny] = geo.worldToNorm(activePath[pIdx][0], activePath[pIdx][1]);
          const [psx, psy] = project(pnx, pny, 0.1);
          ctx.beginPath();
          ctx.arc(psx, psy, 6, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [mapData, mapSection, minimapImg, geo, routeComparison, threatField, wargameEval, counterUtil, customWaypoints, activeReplay, replayTime, autoOrbit, followCam, proPovMode]);

  return (
    <div className="w-full max-w-[740px] mx-auto select-none">
      <div className={`relative w-full aspect-square mx-auto overflow-hidden ${activeReplay ? "max-w-[540px]" : "max-w-[720px]"}`}>
        <canvas
          ref={canvasRef}
          width={640}
          height={640}
          onMouseDown={(e) => { dragRef.current = { active: true, x: e.clientX, y: e.clientY }; }}
          onMouseMove={(e) => {
            if (!dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            dragRef.current = { active: true, x: e.clientX, y: e.clientY };
            setYaw((y) => y + dx * 0.01);
            setPitch((p) => Math.max(0.42, Math.min(1.32, p + dy * 0.008)));
          }}
          onMouseUp={() => { dragRef.current.active = false; }}
          onMouseLeave={() => { dragRef.current.active = false; }}
          className="w-full h-full block cursor-grab active:cursor-grabbing"
        />

        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            onClick={() => setProPovMode((v) => !v)}
            className={`px-2.5 py-1 rounded backdrop-blur border text-[10.5px] font-mono font-bold transition ${
              proPovMode
                ? "bg-[#FF4655] border-[#FF4655] text-white"
                : "bg-black/60 border-white/15 hover:border-white/40 text-white/85"
            }`}
            title="Step inside the real Riot VALORANT map in 1st-Person Pro POV!"
          >
            {proPovMode ? "Pro POV ON" : "Pro POV"}
          </button>
          {activeReplay && (
            <button
              onClick={() => setFollowCam((v) => !v)}
              className={`px-2.5 py-1 rounded backdrop-blur border text-[10.5px] font-mono font-bold transition ${
                followCam
                  ? "bg-[#10B981] border-[#10B981] text-[#080A0F]"
                  : "bg-black/60 border-white/15 hover:border-white/40 text-white/80"
              }`}
              title="Lock 3D Broadcast Chase-Camera onto active entry agent"
            >
              {followCam ? "Chase Cam ON" : "Chase Cam"}
            </button>
          )}
          <button
            onClick={() => setAutoOrbit((v) => !v)}
            className="px-2.5 py-1 rounded bg-black/60 backdrop-blur border border-white/15 hover:border-white/40 text-[10.5px] font-mono text-white/80 inline-flex items-center gap-1.5 transition"
          >
            {autoOrbit ? <Pause className="w-3 h-3 text-[#FF4655]" /> : <Play className="w-3 h-3 text-[#10B981]" />}
            {autoOrbit ? "Orbit ON" : "Orbit OFF"}
          </button>
        </div>

        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-4 bg-black/65 backdrop-blur border border-white/10 rounded-full px-4 py-1 text-[10px] font-mono text-white/65 whitespace-nowrap">
          <span className="text-white">Riot 3D Floor</span>
          <span className="text-[#FF4655]">4D Op Lasers</span>
          <span className="text-[#A78BFA]">3D Smoke Cut</span>
          <span>ΔZ {mapData.elevationSpanMeters || 5.5}m · Drag 360°</span>
        </div>
      </div>
    </div>
  );
};
