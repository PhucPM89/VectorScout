import React, { useEffect, useMemo, useRef, useState } from "react";
import { Rotate3d, Pause, Play } from "lucide-react";
import type { MapData, TeamMapSection } from "../types";
import type { AntiStratComparison } from "../utils/dijkstra";
import type { CounterUtilityItem, WargameEvaluation } from "../utils/wargame";

interface Props {
  mapData: MapData;
  mapSection: TeamMapSection;
  routeComparison?: AntiStratComparison | null;
  wargameEval?: WargameEvaluation | null;
  counterUtil?: CounterUtilityItem[];
}

function decodeHexBit(hexRow: string, col: number): boolean {
  const nibbleFromRight = Math.floor(col / 4);
  const bitInNibble = col % 4;
  const charIdx = hexRow.length - 1 - nibbleFromRight;
  if (charIdx < 0 || charIdx >= hexRow.length) return false;
  return ((parseInt(hexRow[charIdx], 16) >> bitInNibble) & 1) === 1;
}

/**
 * Real-time 60fps Perspective 3D Holographic War-Table:
 * Extrudes mapData.wallHex into 3D architectural walls, projects parabolic 3D utility arcs,
 * renders eye-level 4D Operator laser beams physically clipped at 3D Smoke Domes,
 * and animates marching Dijkstra Anti-Strat chevrons above the terrain.
 */
export const Hologram3DCanvas: React.FC<Props> = ({
  mapData,
  mapSection,
  routeComparison,
  wargameEval,
  counterUtil = [],
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [yaw, setYaw] = useState<number>(-0.52);
  const [pitch, setPitch] = useState<number>(0.88);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(true);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
  const yawRef = useRef<number>(yaw);
  const pitchRef = useRef<number>(pitch);

  useEffect(() => {
    yawRef.current = yaw;
  }, [yaw]);
  useEffect(() => {
    pitchRef.current = pitch;
  }, [pitch]);

  // Pre-extract downsampled 3D floor + wall voxels from mapData (32x32 architectural clarity at 60fps!)
  const voxels = useMemo(() => {
    const g = mapData.gridSize;
    const step = Math.max(2, Math.floor(g / 40));
    const { minX, maxX, minY, maxY } = mapData.bounds;
    const span = Math.max(maxX - minX, maxY - minY, 1);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const toNorm = (wx: number, wy: number): [number, number] => [
      ((wx - cx) / span) * 2.0,
      ((wy - cy) / span) * 2.0,
    ];

    const floorPts: Array<[number, number]> = [];
    const wallPts: Array<[number, number]> = [];

    for (let r = 0; r < g; r += step) {
      const wRow = mapData.walkableHex[r];
      const bRow = mapData.wallHex[r];
      const wy = minY + ((r + 0.5) / g) * (maxY - minY);
      for (let c = 0; c < g; c += step) {
        const wx = minX + ((c + 0.5) / g) * (maxX - minX);
        const [nx, ny] = toNorm(wx, wy);
        if (bRow && decodeHexBit(bRow, c)) {
          wallPts.push([nx, ny]);
        } else if (wRow && decodeHexBit(wRow, c)) {
          floorPts.push([nx, ny]);
        }
      }
    }
    return { floorPts, wallPts, toNorm, span };
  }, [mapData]);

  useEffect(() => {
    let rafId = 0;
    let phase = 0;

    const render = () => {
      phase += 0.025;
      if (autoOrbit && !dragRef.current.active) {
        yawRef.current += 0.0042;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = 640;
      const H = 640;
      ctx.fillStyle = "#050914";
      ctx.fillRect(0, 0, W, H);

      // Holographic radial glow table backdrop
      const bgGrad = ctx.createRadialGradient(W / 2, H * 0.54, 40, W / 2, H * 0.54, 340);
      bgGrad.addColorStop(0, "rgba(14, 165, 233, 0.16)");
      bgGrad.addColorStop(0.65, "rgba(15, 23, 42, 0.08)");
      bgGrad.addColorStop(1, "rgba(5, 9, 20, 0)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      const cyaw = Math.cos(yawRef.current);
      const syaw = Math.sin(yawRef.current);
      const cp = Math.cos(pitchRef.current);
      const sp = Math.sin(pitchRef.current);

      const project = (nx: number, ny: number, nz: number): [number, number, number] => {
        // Rotate around Z (yaw), then tilt by pitch
        const rx = nx * cyaw - ny * syaw;
        const ry = nx * syaw + ny * cyaw;
        const yTilt = ry * cp - nz * sp;
        const zDepth = ry * sp + nz * cp;
        const camDist = 3.6;
        const persp = camDist / Math.max(0.8, camDist - zDepth * 0.52);
        const sx = W / 2 + rx * 235 * persp;
        const sy = H * 0.54 + yTilt * 235 * persp;
        return [sx, sy, zDepth];
      };

      // 1. Holographic Base Grid Plate
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
      ctx.lineWidth = 1;
      for (let i = -5; i <= 5; i++) {
        const t = i / 5;
        const [ax, ay] = project(-1.05, t, 0);
        const [bx, by] = project(1.05, t, 0);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        const [cx2, cy2] = project(t, -1.05, 0);
        const [dx2, dy2] = project(t, 1.05, 0);
        ctx.beginPath();
        ctx.moveTo(cx2, cy2);
        ctx.lineTo(dx2, dy2);
        ctx.stroke();
      }
      ctx.restore();

      // 2. Walkable Terrain Floor Voxels
      ctx.fillStyle = "rgba(30, 58, 138, 0.35)";
      for (const [nx, ny] of voxels.floorPts) {
        const [sx, sy] = project(nx, ny, 0);
        ctx.fillRect(sx - 3, sy - 2, 6, 4);
      }

      // 3. Depth-Sorted Extruded 3D Interior Walls (from wallHex!)
      const wallHeight = Math.min(0.22, Math.max(0.1, (mapData.elevationSpanMeters || 5.5) * 0.024));
      const sortedWalls = voxels.wallPts
        .map(([nx, ny]) => {
          const b = project(nx, ny, 0);
          const t = project(nx, ny, wallHeight);
          return { bx: b[0], by: b[1], tx: t[0], ty: t[1], depth: b[2] };
        })
        .sort((a, b) => a.depth - b.depth);

      for (const w of sortedWalls) {
        ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(w.bx, w.by);
        ctx.lineTo(w.tx, w.ty);
        ctx.stroke();

        ctx.fillStyle = "rgba(125, 211, 252, 0.62)";
        ctx.fillRect(w.tx - 2.6, w.ty - 1.8, 5.2, 3.6);
      }

      // 4. Floating 3D Bomb Site Beacons (A / B / C)
      Object.entries(mapData.landmarks.sites).forEach(([sname, pt]) => {
        const [nx, ny] = voxels.toNorm(pt.x, pt.y);
        const [bx, by] = project(nx, ny, 0.01);
        const [tx, ty] = project(nx, ny, 0.32);
        ctx.save();
        ctx.strokeStyle = "rgba(244, 63, 94, 0.7)";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(tx, ty, 13, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(244, 63, 94, 0.25)";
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

      // 5. 3D Parabolic Ballistic Utility Arcs (Placeables cast origin -> 2.5D landing!)
      const placeables = mapSection.utility.defender.filter((u) => u.category === "placeable").slice(0, 4);
      for (const u of placeables) {
        for (const cl of u.clusters.slice(0, 2)) {
          const [ox, oy] = voxels.toNorm(cl.ox, cl.oy);
          const [cx, cy] = voxels.toNorm(cl.cx, cl.cy);
          ctx.save();
          ctx.strokeStyle = "rgba(34, 211, 238, 0.72)";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          for (let s = 0; s <= 16; s++) {
            const f = s / 16;
            const px = ox + (cx - ox) * f;
            const py = oy + (cy - oy) * f;
            const pz = 0.04 + 4 * 0.22 * f * (1 - f);
            const [sx, sy] = project(px, py, pz);
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
          const [lx, ly] = project(cx, cy, 0.02);
          ctx.beginPath();
          ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = "#22d3ee";
          ctx.fill();
          ctx.restore();
        }
      }

      // 6. 3D Volumetric 4D Operator Laser Beams (eye-level z=0.14; clipped beams dashed violet!)
      const op = mapSection.weapons.defender?.operator;
      const occludedSet = new Set(
        (wargameEval?.occludedSightlines || []).map((s) => `${Math.round(s.sx)}_${Math.round(s.sy)}`)
      );
      if (op) {
        for (const sl of op.sightlines.slice(0, 14)) {
          const [sx0, sy0] = voxels.toNorm(sl.sx, sl.sy);
          const [vx0, vy0] = voxels.toNorm(sl.vx, sl.vy);
          const isCut = occludedSet.has(`${Math.round(sl.sx)}_${Math.round(sl.sy)}`);
          const [ax, ay] = project(sx0, sy0, 0.14);
          const [bx, by] = project(vx0, vy0, 0.14);
          ctx.save();
          if (isCut) {
            ctx.strokeStyle = "rgba(167, 139, 250, 0.45)";
            ctx.setLineDash([4, 4]);
            ctx.lineWidth = 1.4;
          } else {
            ctx.strokeStyle = "rgba(251, 113, 133, 0.85)";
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

      // 7. 3D Counter-Utility Hologram Domes (Smoke / Clear / Recon)
      for (const item of counterUtil) {
        const [nx, ny] = voxels.toNorm(item.x, item.y);
        const [bx, by] = project(nx, ny, 0.02);
        const [tx, ty] = project(nx, ny, 0.22);
        const radPx = Math.max(14, Math.min(48, (item.radiusWorld / voxels.span) * 440));
        ctx.save();
        const col = item.kind === "smoke" ? "#a78bfa" : item.kind === "clear" ? "#fbbf24" : "#34d399";
        ctx.fillStyle =
          item.kind === "smoke"
            ? "rgba(139, 92, 246, 0.34)"
            : item.kind === "clear"
            ? "rgba(245, 158, 11, 0.26)"
            : "rgba(16, 185, 129, 0.18)";
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(bx, by, radPx, radPx * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Dome meridian arc
        ctx.beginPath();
        ctx.arc(bx, by, radPx, Math.PI, 0);
        ctx.stroke();

        ctx.font = "700 9px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "center";
        ctx.fillText(`${item.kind.toUpperCase()} 3D`, tx, ty - 6);
        ctx.restore();
      }

      // 8. 3D Elevated Optimal Dijkstra Anti-Strat Route with Marching Pulse!
      const activeRoute = wargameEval?.counterfactualRoute || routeComparison;
      if (activeRoute && activeRoute.optimalRoute.pathWorld.length >= 2) {
        const pts = activeRoute.optimalRoute.pathWorld;
        ctx.save();
        ctx.strokeStyle = "#10b981";
        ctx.shadowBlur = 12;
        ctx.shadowColor = "#10b981";
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        pts.forEach(([wx, wy], i) => {
          const [nx, ny] = voxels.toNorm(wx, wy);
          const [sx, sy] = project(nx, ny, 0.07);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Animated marching execute squad pulse
        const pulseIdx = Math.floor(((phase * 8) % pts.length + pts.length) % pts.length);
        const [pwx, pwy] = pts[pulseIdx];
        const [pnx, pny] = voxels.toNorm(pwx, pwy);
        const [psx, psy] = project(pnx, pny, 0.11);
        ctx.beginPath();
        ctx.arc(psx, psy, 6, 0, Math.PI * 2);
        ctx.fillStyle = "#6ee7b7";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [mapData, mapSection, voxels, routeComparison, wargameEval, counterUtil, autoOrbit]);

  return (
    <div className="w-full max-w-[660px] mx-auto select-none">
      <div className="relative w-full aspect-square max-w-[630px] mx-auto rounded-xl border border-cyan-500/40 bg-[#050914] shadow-2xl shadow-cyan-950/50 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={640}
          height={640}
          onMouseDown={(e) => {
            dragRef.current = { active: true, x: e.clientX, y: e.clientY };
          }}
          onMouseMove={(e) => {
            if (!dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            dragRef.current = { active: true, x: e.clientX, y: e.clientY };
            setYaw((y) => y + dx * 0.01);
            setPitch((p) => Math.max(0.42, Math.min(1.32, p + dy * 0.008)));
          }}
          onMouseUp={() => {
            dragRef.current.active = false;
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
          }}
          className="w-full h-full block cursor-grab active:cursor-grabbing"
        />

        <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-2 bg-slate-950/90 backdrop-blur-md border border-cyan-500/40 rounded-lg px-2.5 py-1 text-[10.5px] font-mono">
          <Rotate3d className="w-3.5 h-3.5 text-cyan-400" />
          <span className="font-bold text-cyan-200 uppercase">{mapData.displayName} 3D HOLOGRAM WAR-TABLE</span>
          <span className="text-slate-500">|</span>
          <span className="text-slate-300">ΔZ {mapData.elevationSpanMeters || 5.5}m Extruded</span>
        </div>

        <button
          onClick={() => setAutoOrbit((v) => !v)}
          className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-950/90 border border-slate-700 hover:border-cyan-400 text-[10.5px] font-mono text-slate-200 inline-flex items-center gap-1"
        >
          {autoOrbit ? <Pause className="w-3 h-3 text-cyan-400" /> : <Play className="w-3 h-3 text-emerald-400" />}
          {autoOrbit ? "Orbit ON" : "Orbit OFF"}
        </button>

        <div className="pointer-events-none absolute bottom-2.5 inset-x-3 flex flex-wrap justify-center gap-3 bg-slate-950/85 border border-slate-800 rounded-lg px-3 py-1.5 text-[10px] font-mono text-slate-300">
          <span className="text-cyan-300">Cyan Arcs = 3D Utility</span>
          <span className="text-rose-300">Rose Lasers = 4D Op</span>
          <span className="text-violet-300">Violet Dome = 3D Smoke Cut</span>
          <span className="text-emerald-300">Emerald = Dijkstra Pulse · Drag to Orbit</span>
        </div>
      </div>
    </div>
  );
};
