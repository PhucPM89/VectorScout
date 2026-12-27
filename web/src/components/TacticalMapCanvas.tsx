import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  ActiveLayer,
  DefensiveSetup,
  MapData,
  MiniReplay,
  PatchEra,
  SignalEvidenceState,
  TeamMapSection,
  TimeFilter,
  UtilityAbilityLayer,
  WeaponProfile,
} from "../types";
import type { JointBeliefResult } from "../utils/jointBayes";
import type { AntiStratComparison, ThreatField } from "../utils/dijkstra";
import { evaluateSiteMatchup } from "../utils/matchup";
import type { CounterUtilityItem, WargameEvaluation } from "../utils/wargame";

interface Props {
  mapData: MapData;
  activeLayer: ActiveLayer;
  side: "defender" | "attacker";
  timeFilter: TimeFilter;
  patchEra: PatchEra;
  showCallouts: boolean;
  utilityLayers: UtilityAbilityLayer[];
  selectedAbility: string | null;
  setups: DefensiveSetup[];
  selectedSetupId: string | null;
  jointBelief: JointBeliefResult;
  signalEvidence: Record<string, SignalEvidenceState>;
  jointSignals: Array<{ id: string; ability: string; displayName: string; zone: string; replayId?: string | null }>;
  weaponProfile: WeaponProfile | null;
  selectedWeapon: string;
  threatField?: ThreatField | null;
  routeComparison?: AntiStratComparison | null;
  routeStartWorld?: [number, number] | null;
  onSetRouteStart?: (pt: [number, number]) => void;
  wargameEval?: WargameEvaluation | null;
  counterUtil?: CounterUtilityItem[];
  customWaypoints?: Array<[number, number]>;
  onDropCounterUtil?: (pt: [number, number]) => void;
  matchupAttackerSection?: TeamMapSection | null;
  matchupDefenderSection?: TeamMapSection | null;
  matchupAttackerName?: string;
  matchupDefenderName?: string;
  activeReplay: MiniReplay | null;
  replayTime: number;
  onSelectReplay: (replayId: string) => void;
}

interface HoverTip {
  x: number;
  y: number;
  title: string;
  lines: string[];
  replayId?: string | null;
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

const BUCKET_COLOR: Record<string, string> = {
  "0-20s": "#fb7185",
  "20-40s": "#38bdf8",
  "40s+": "#f59e0b",
  pre: "#a78bfa",
};

const CAT_COLOR: Record<string, string> = {
  placeable: "#22d3ee",
  molly_damage: "#fb923c",
  recon: "#a78bfa",
  smoke: "#94a3b8",
  flash: "#facc15",
  cc: "#f472b6",
  mobility: "#34d399",
  ultimate: "#f87171",
};

export const TacticalMapCanvas: React.FC<Props> = ({
  mapData,
  activeLayer,
  side,
  timeFilter,
  patchEra,
  showCallouts,
  utilityLayers,
  selectedAbility,
  setups,
  selectedSetupId,
  jointBelief,
  signalEvidence,
  jointSignals,
  weaponProfile,
  selectedWeapon,
  threatField,
  routeComparison,
  routeStartWorld,
  onSetRouteStart,
  wargameEval,
  counterUtil,
  customWaypoints,
  onDropCounterUtil,
  matchupAttackerSection,
  matchupDefenderSection,
  matchupAttackerName,
  matchupDefenderName,
  activeReplay,
  replayTime,
  onSelectReplay,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);
  const [minimapImg, setMinimapImg] = useState<HTMLImageElement | null>(null);
  const hitTargetsRef = useRef<Array<{ x: number; y: number; r: number; tip: HoverTip }>>([]);

  // Load official Riot tactical minimap PNG (98-99.7% verified sub-meter alignment!)
  useEffect(() => {
    const meta = mapData.landmarks.minimap;
    if (!meta?.image) {
      setMinimapImg(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!cancelled) setMinimapImg(img);
    };
    img.onerror = () => {
      if (!cancelled) setMinimapImg(null);
    };
    img.src = meta.image;
    return () => {
      cancelled = true;
    };
  }, [mapData]);

  // World <-> Canvas coordinate transforms (uses exact Riot UV formula when official minimap is active!)
  const { worldToCanvas, canvasToWorld } = useMemo(() => {
    const size = 640;
    const mm = mapData.landmarks.minimap;
    if (mm && Math.abs(mm.xMultiplier) > 1e-9 && Math.abs(mm.yMultiplier) > 1e-9) {
      return {
        worldToCanvas: (wx: number, wy: number): [number, number] => [
          (wy * mm.xMultiplier + mm.xScalarToAdd) * size,
          (wx * mm.yMultiplier + mm.yScalarToAdd) * size,
        ],
        canvasToWorld: (cx: number, cy: number): [number, number] => [
          (cy / size - mm.yScalarToAdd) / mm.yMultiplier,
          (cx / size - mm.xScalarToAdd) / mm.xMultiplier,
        ],
      };
    }
    const { minX, maxX, minY, maxY } = mapData.bounds;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    return {
      worldToCanvas: (wx: number, wy: number): [number, number] => [
        ((wx - minX) / spanX) * size,
        size - ((wy - minY) / spanY) * size,
      ],
      canvasToWorld: (cx: number, cy: number): [number, number] => [
        minX + (cx / size) * spanX,
        minY + ((size - cy) / size) * spanY,
      ],
    };
  }, [mapData]);

  // Pre-render offscreen tactical base (official minimap + crisp 2.5D blueprint blend)
  const terrainCanvas = useMemo(() => {
    const off = document.createElement("canvas");
    const size = 640;
    off.width = size;
    off.height = size;
    const ctx = off.getContext("2d");
    if (!ctx) return off;

    ctx.fillStyle = "#070c16";
    ctx.fillRect(0, 0, size, size);

    // Subtle radar grid
    ctx.strokeStyle = "rgba(56, 189, 248, 0.05)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= size; i += 40) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }

    if (minimapImg) {
      // Official Riot tactical minimap rendered cleanly in dark war-room tone
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.filter = "brightness(0.76) contrast(1.18) saturate(0.65)";
      ctx.drawImage(minimapImg, 0, 0, size, size);
      ctx.restore();
    } else {
      // Fallback: empirical 2.5D walkable + wall blueprint
      const g = mapData.gridSize;
      const { minX, maxX, minY, maxY } = mapData.bounds;
      const cw = (maxX - minX) / g;
      const ch = (maxY - minY) / g;
      ctx.fillStyle = "#121d31";
      for (let r = 0; r < g; r++) {
        const rowHex = mapData.walkableHex[r];
        if (!rowHex) continue;
        const wy = minY + (r + 0.5) * ch;
        for (let c = 0; c < g; c++) {
          if (decodeHexBit(rowHex, c)) {
            const [px, py] = worldToCanvas(minX + (c + 0.5) * cw, wy);
            ctx.fillRect(px - 2.5, py - 2.5, 5.5, 5.5);
          }
        }
      }
      ctx.fillStyle = "rgba(56, 189, 248, 0.34)";
      for (let r = 0; r < g; r++) {
        const rowHex = mapData.wallHex[r];
        if (!rowHex) continue;
        const wy = minY + (r + 0.5) * ch;
        for (let c = 0; c < g; c++) {
          if (decodeHexBit(rowHex, c)) {
            const [px, py] = worldToCanvas(minX + (c + 0.5) * cw, wy);
            ctx.fillRect(px - 2, py - 2, 4.5, 4.5);
          }
        }
      }
    }

    return off;
  }, [mapData, minimapImg, worldToCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 640;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(terrainCanvas, 0, 0);

    const targets: Array<{ x: number; y: number; r: number; tip: HoverTip }> = [];

    // Subtle Official Pro Callout Labels (non-intrusive tactical blueprint style)
    if (showCallouts && mapData.landmarks.callouts && !activeReplay) {
      ctx.save();
      ctx.font = "600 8.5px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const seenPts: Array<[number, number]> = [];
      for (const c of mapData.landmarks.callouts) {
        if (c.region.toLowerCase() === "site") continue;
        const [cx, cy] = worldToCanvas(c.x, c.y);
        if (cx < 26 || cx > 614 || cy < 34 || cy > 622) continue;
        if (seenPts.some(([sx, sy]) => Math.hypot(cx - sx, cy - sy) < 38)) continue;
        seenPts.push([cx, cy]);
        ctx.fillStyle = "rgba(148, 163, 184, 0.42)";
        ctx.fillText(c.name.toUpperCase(), cx, cy);
      }
      ctx.restore();
    }

    // Bomb Site Markers (Exact official Riot A/B/C sites!)
    const { sites, defenderSpawn, attackerSpawn } = mapData.landmarks;
    Object.entries(sites).forEach(([sname, pt]) => {
      const [sx, sy] = worldToCanvas(pt.x, pt.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, 18, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(244, 63, 94, 0.10)";
      ctx.fill();
      ctx.strokeStyle = "rgba(244, 63, 94, 0.42)";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = "800 13px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(248, 250, 252, 0.78)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(sname, sx, sy);
      ctx.restore();
    });

    const drawSpawn = (pt: { x: number; y: number }, label: string, color: string) => {
      const [sx, sy] = worldToCanvas(pt.x, pt.y);
      ctx.save();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 5);
      ctx.lineTo(sx + 5, sy);
      ctx.lineTo(sx, sy + 5);
      ctx.lineTo(sx - 5, sy);
      ctx.closePath();
      ctx.fill();
      if (!showCallouts) {
        ctx.font = "700 9.5px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText(label, sx, sy + 12);
      }
      ctx.restore();
    };
    drawSpawn(defenderSpawn, "DEF SPAWN", "rgba(56, 189, 248, 0.85)");
    drawSpawn(attackerSpawn, "ATK SPAWN", "rgba(251, 113, 133, 0.85)");

    // =========================================================================
    // MODE A: 20-SECOND 2D PROOF MINI-REPLAY
    // =========================================================================
    if (activeReplay) {
      const deadPids = new Set(activeReplay.kills.filter((k) => k.t <= replayTime).map((k) => k.victimPid));

      for (const c of activeReplay.casts) {
        if (c.t > replayTime) continue;
        const age = replayTime - c.t;
        const alpha = c.cat === "placeable" ? Math.max(0.28, 1 - age / 25) : Math.max(0, 1 - age / 4.0);
        if (alpha <= 0.02) continue;
        const [ox, oy] = worldToCanvas(c.ox, c.oy);
        const [px, py] = worldToCanvas(c.px, c.py);
        const [tx, ty] = worldToCanvas(c.ox + c.vx * 1100, c.oy + c.vy * 1100);
        const col = CAT_COLOR[c.cat] || "#22d3ee";
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        if (c.cat === "placeable" || c.cat === "molly_damage") {
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        } else {
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const k of activeReplay.kills) {
        if (k.t > replayTime) continue;
        const age = replayTime - k.t;
        const [kx, ky] = worldToCanvas(k.kx, k.ky);
        const [vx, vy] = worldToCanvas(k.vx, k.vy);
        ctx.save();
        ctx.globalAlpha = Math.max(0.25, 1 - age / 10);
        ctx.strokeStyle = k.weapon === "operator" ? "#f43f5e" : "#fbbf24";
        ctx.lineWidth = k.weapon === "operator" ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.moveTo(kx, ky);
        ctx.lineTo(vx, vy);
        ctx.stroke();
        ctx.strokeStyle = "#f43f5e";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(vx - 5, vy - 5);
        ctx.lineTo(vx + 5, vy + 5);
        ctx.moveTo(vx + 5, vy - 5);
        ctx.lineTo(vx - 5, vy + 5);
        ctx.stroke();
        ctx.restore();
      }

      if (activeReplay.plant && replayTime >= activeReplay.plant.t) {
        const [sx, sy] = worldToCanvas(activeReplay.plant.x, activeReplay.plant.y);
        const pulse = 8 + Math.sin(replayTime * 6) * 3;
        ctx.save();
        ctx.beginPath();
        ctx.arc(sx, sy, pulse, 0, Math.PI * 2);
        ctx.strokeStyle = "#f43f5e";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#f43f5e";
        ctx.font = "700 10px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText("SPIKE", sx, sy - 12);
        ctx.restore();
      }

      Object.entries(activeReplay.tracks).forEach(([pid, pts]) => {
        const pm = activeReplay.players[pid];
        if (!pm || pts.length === 0) return;
        const isDef = pm.side === "defender";
        const col = isDef ? "#38bdf8" : "#fb7185";
        const isDead = deadPids.has(pid);

        ctx.save();
        ctx.strokeStyle = isDef ? "rgba(56,189,248,0.34)" : "rgba(251,113,133,0.34)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        let started = false;
        for (const [ptT, wx, wy] of pts) {
          if (ptT > replayTime) break;
          const [cx, cy] = worldToCanvas(wx, wy);
          if (!started) {
            ctx.moveTo(cx, cy);
            started = true;
          } else {
            ctx.lineTo(cx, cy);
          }
        }
        const cur = interpolateTrack(pts, replayTime);
        if (cur) {
          const [cx, cy] = worldToCanvas(cur[0], cur[1]);
          if (started) ctx.lineTo(cx, cy);
          ctx.stroke();

          ctx.globalAlpha = isDead ? 0.3 : 1.0;
          ctx.beginPath();
          ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
          ctx.strokeStyle = "#070b14";
          ctx.lineWidth = 1.8;
          ctx.stroke();

          ctx.font = "600 9.5px 'Inter', sans-serif";
          ctx.fillStyle = "#f8fafc";
          ctx.textAlign = "center";
          ctx.fillText(pm.name, cx, cy - 10);
        }
        ctx.restore();
      });

      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE B2: v5 COUNTERFACTUAL 2.5D WARGAME & COUNTER-UTILITY RAYCASTER
    // =========================================================================
    if (activeLayer === "wargame" && wargameEval) {
      const cfField = wargameEval.counterfactualField;
      const g = cfField.gridSize;
      const { minX, maxX, minY, maxY } = mapData.bounds;
      const cw = (maxX - minX) / g;
      const ch = (maxY - minY) / g;
      const [p0x, p0y] = worldToCanvas(minX, minY);
      const [p1x, p1y] = worldToCanvas(minX + cw, minY + ch);
      const cellPx = Math.max(2, Math.abs(p1x - p0x) + 1.2);
      const cellPy = Math.max(2, Math.abs(p1y - p0y) + 1.2);

      // 1. Render Counterfactual 2.5D Threat Heatmap
      for (let r = 0; r < g; r++) {
        const wy = minY + (r + 0.5) * ch;
        for (let c = 0; c < g; c++) {
          const val = cfField.totalRisk[r * g + c];
          if (val < 0.08) continue;
          const wx = minX + (c + 0.5) * cw;
          const [cx, cy] = worldToCanvas(wx, wy);
          const alpha = Math.min(0.5, val * 0.62);
          ctx.fillStyle =
            val >= 0.55
              ? `rgba(244, 63, 94, ${alpha})`
              : val >= 0.3
              ? `rgba(245, 158, 11, ${alpha * 0.85})`
              : `rgba(56, 189, 248, ${alpha * 0.55})`;
          ctx.fillRect(cx - cellPx / 2, cy - cellPy / 2, cellPx, cellPy);
        }
      }

      // 2. Draw Occluded (CUT) 4D Operator Sightlines in dashed slate + X marker
      for (const sl of wargameEval.occludedSightlines.slice(0, 20)) {
        const [sx, sy] = worldToCanvas(sl.sx, sl.sy);
        const [vx, vy] = worldToCanvas(sl.vx, sl.vy);
        ctx.save();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(vx, vy);
        ctx.stroke();
        ctx.setLineDash([]);
        const mx = (sx + vx) / 2;
        const my = (sy + vy) / 2;
        ctx.font = "700 8.5px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#c4b5fd";
        ctx.textAlign = "center";
        ctx.fillText("✕ CUT", mx, my);
        ctx.restore();
      }

      // 3. Draw Cleared Traps as dashed amber rings
      for (const tr of wargameEval.clearedTraps) {
        const [tx, ty] = worldToCanvas(tr.cx, tr.cy);
        ctx.save();
        ctx.beginPath();
        ctx.arc(tx, ty, 12, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
        ctx.lineWidth = 1.8;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = "700 8.5px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#fde68a";
        ctx.textAlign = "center";
        ctx.fillText("CLEARED", tx, ty - 15);
        ctx.restore();
      }

      // 4. Draw Placed Counter-Utility Spheres (Smoke / Clear / Recon)
      const scaleWorldToPx = Math.abs(worldToCanvas(1000, 0)[0] - worldToCanvas(0, 0)[0]) / 1000;
      (counterUtil || []).forEach((item, uIdx) => {
        const [ux, uy] = worldToCanvas(item.x, item.y);
        const radPx = Math.max(12, Math.min(72, item.radiusWorld * scaleWorldToPx));
        ctx.save();
        ctx.beginPath();
        ctx.arc(ux, uy, radPx, 0, Math.PI * 2);
        if (item.kind === "smoke") {
          ctx.fillStyle = "rgba(139, 92, 246, 0.28)";
          ctx.strokeStyle = "#a78bfa";
        } else if (item.kind === "clear") {
          ctx.fillStyle = "rgba(245, 158, 11, 0.24)";
          ctx.strokeStyle = "#fbbf24";
        } else {
          ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
          ctx.strokeStyle = "#34d399";
          ctx.setLineDash([5, 4]);
        }
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = "700 9px 'JetBrains Mono', monospace";
        const tag = `${item.kind.toUpperCase()} @ ${item.callout}`;
        const tw = ctx.measureText(tag).width + 8;
        const bx = Math.max(6, Math.min(634 - tw, ux - tw / 2));
        const by = Math.max(20, Math.min(624, uy + ((uIdx % 3) - 1) * 16));
        ctx.fillStyle = "rgba(7, 11, 20, 0.9)";
        ctx.fillRect(bx, by - 7, tw, 14);
        ctx.fillStyle = item.kind === "smoke" ? "#ddd6fe" : item.kind === "clear" ? "#fde68a" : "#6ee7b7";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tag, bx + tw / 2, by);
        ctx.restore();
      });

      // 5. Draw Baseline Optimal Route (dashed amber) vs Counterfactual Optimal Route (glowing emerald)
      const drawPath = (pts: Array<[number, number]>, color: string, width: number, dashed: boolean) => {
        if (pts.length < 2) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        pts.forEach(([wx, wy], i) => {
          const [cx, cy] = worldToCanvas(wx, wy);
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.stroke();
        ctx.restore();
      };
      drawPath(wargameEval.baselineRoute.directRoute.pathWorld, "rgba(251, 113, 133, 0.55)", 2.2, true);
      drawPath(wargameEval.counterfactualRoute.optimalRoute.pathWorld, "rgba(16, 185, 129, 0.95)", 4.0, false);
      if (customWaypoints && customWaypoints.length >= 1) {
        if (customWaypoints.length >= 2) drawPath(customWaypoints, "#38bdf8", 3.6, false);
        customWaypoints.forEach(([wx, wy], idx) => {
          const [cx, cy] = worldToCanvas(wx, wy);
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, 8, 0, Math.PI * 2);
          ctx.fillStyle = "#0ea5e9";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.font = "800 9px 'JetBrains Mono', monospace";
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(idx + 1), cx, cy);
          ctx.restore();
        });
      }

      // 6. Replay Stress-Test Intercept Pins (CAUGHT = rose, SAVED = emerald shield)
      for (const o of wargameEval.replayOutcomes) {
        if (!o.contactPoint) continue;
        const [ix, iy] = worldToCanvas(o.contactPoint[0], o.contactPoint[1]);
        const isSaved = o.status === "SAVED_BY_UTIL";
        ctx.save();
        ctx.beginPath();
        ctx.arc(ix, iy, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = isSaved ? "#10b981" : "#f43f5e";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.font = "800 9px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(isSaved ? "✓" : "!", ix, iy);
        ctx.restore();

        targets.push({
          x: ix,
          y: iy,
          r: 13,
          tip: {
            x: ix,
            y: iy,
            title: `${isSaved ? "SAVED BY SMOKE" : "CAUGHT"} · R${o.roundNum} vs ${o.opponent}`,
            lines: [
              `${o.defenderName || "Defender"} @ ${o.contactCallout || "Choke"} (t=${o.contactTimeSec}s)`,
              "Click to inspect 20s 2D Proof Replay →",
            ],
            replayId: o.replayId,
          },
        });
      }

      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE B: 2.5D DIJKSTRA ANTI-STRAT ROUTE PLANNER & THREAT FIELD
    // =========================================================================
    if (activeLayer === "route" && threatField && routeComparison) {
      // 1. Render Threat Field Heatmap on walkable cells
      const g = threatField.gridSize;
      const { minX, maxX, minY, maxY } = mapData.bounds;
      const cw = (maxX - minX) / g;
      const ch = (maxY - minY) / g;
      for (let r = 0; r < g; r++) {
        const wy = minY + (r + 0.5) * ch;
        for (let c = 0; c < g; c++) {
          const risk = threatField.totalRisk[r * g + c];
          if (risk < 0.14) continue;
          const [px, py] = worldToCanvas(minX + (c + 0.5) * cw, wy);
          const alpha = Math.min(0.68, risk * 0.72);
          ctx.fillStyle =
            risk >= 0.55
              ? `rgba(244, 63, 94, ${alpha})`
              : risk >= 0.30
              ? `rgba(251, 146, 60, ${alpha})`
              : `rgba(250, 204, 21, ${alpha * 0.75})`;
          ctx.fillRect(px - 2.6, py - 2.6, 5.2, 5.2);
        }
      }

      // 2. Draw Default/Direct Route (Dashed Crimson)
      const drawPath = (
        pts: Array<[number, number]>,
        color: string,
        width: number,
        dash: number[],
        glow: boolean
      ) => {
        if (pts.length < 2) return;
        ctx.save();
        if (glow) {
          ctx.shadowColor = color;
          ctx.shadowBlur = 10;
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.setLineDash(dash);
        ctx.beginPath();
        pts.forEach(([wx, wy], i) => {
          const [cx, cy] = worldToCanvas(wx, wy);
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.stroke();
        ctx.restore();
      };

      drawPath(routeComparison.directRoute.pathWorld, "#fb7185", 2.6, [6, 5], false);
      drawPath(routeComparison.optimalRoute.pathWorld, "#10b981", 3.6, [], true);

      // 3. Draw Peak Hazard Warning Markers on Direct Route
      for (const hz of routeComparison.directRoute.hazards.slice(0, 2)) {
        const [hx, hy] = worldToCanvas(hz.x, hz.y);
        ctx.save();
        ctx.beginPath();
        ctx.arc(hx, hy, 8, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(244, 63, 94, 0.9)";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.font = "800 10px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("!", hx, hy);
        ctx.restore();

        targets.push({
          x: hx,
          y: hy,
          r: 14,
          tip: {
            x: hx,
            y: hy,
            title: `⚠ ${hz.kind} @ ${hz.callout} (Risk ${hz.risk}/100)`,
            lines: [hz.detail, "Optimal emerald Dijkstra route bypasses or minimizes exposure here."],
          },
        });
      }

      // 4. Draw Start Pin (clickable anywhere on map!)
      const startPt = routeStartWorld || [attackerSpawn.x, attackerSpawn.y];
      const [sx, sy] = worldToCanvas(startPt[0], startPt[1]);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = "700 9.5px 'JetBrains Mono', monospace";
      const stTxt = "START (click map to move)";
      const stW = ctx.measureText(stTxt).width + 10;
      ctx.fillStyle = "rgba(7, 11, 20, 0.9)";
      ctx.fillRect(sx - stW / 2, sy + 12, stW, 15);
      ctx.fillStyle = "#7dd3fc";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(stTxt, sx, sy + 19.5);
      ctx.restore();

      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE C: LIVE MULTI-SIGNAL JOINT BAYESIAN BELIEF MAP
    // =========================================================================
    if (activeLayer === "tells") {
      Object.entries(sites).forEach(([sname, pt]) => {
        const sp = jointBelief.sitePosteriors[sname];
        if (!sp) return;
        const [sx, sy] = worldToCanvas(pt.x, pt.y);
        const isBest = sname === jointBelief.bestExploitSite;
        const rad = 32 + sp.posterior * 46;
        const col = isBest ? "#10b981" : sp.posterior >= 0.52 ? "#f59e0b" : "#38bdf8";

        ctx.save();
        const grad = ctx.createRadialGradient(sx, sy, 8, sx, sy, rad);
        grad.addColorStop(0, `${col}66`);
        grad.addColorStop(0.65, `${col}22`);
        grad.addColorStop(1, `${col}00`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(sx, sy, isBest ? 28 : 22, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.lineWidth = isBest ? 2.6 : 1.5;
        ctx.stroke();

        const mainTxt = `${sname} WEAK: ${Math.round(sp.posterior * 100)}%`;
        const subTxt = `prior ${Math.round(sp.prior * 100)}% · ${sp.lift.toFixed(2)}×`;
        ctx.font = "700 10.5px 'JetBrains Mono', monospace";
        const w = Math.max(ctx.measureText(mainTxt).width, ctx.measureText(subTxt).width) + 14;
        const ly = Math.max(26, sy - 38);
        ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
        ctx.fillRect(sx - w / 2, ly - 14, w, 28);
        ctx.strokeStyle = isBest ? "#10b981" : "rgba(148,163,184,0.4)";
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - w / 2, ly - 14, w, 28);

        ctx.fillStyle = isBest ? "#6ee7b7" : "#e2e8f0";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(mainTxt, sx, ly - 5);
        ctx.font = "500 9px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#94a3b8";
        ctx.fillText(subTxt, sx, ly + 7);
        ctx.restore();
      });

      // Draw every active SPOTTED (yellow) & ABSENT (rose X) signal beacon + causal arrows to best exploit site!
      const bestPt = jointBelief.bestExploitSite ? sites[jointBelief.bestExploitSite] : null;
      for (const sig of jointSignals) {
        const st = signalEvidence[sig.id] || "neutral";
        if (st === "neutral") continue;
        const callPt = mapData.landmarks.callouts?.find((c) => c.name === sig.zone);
        const matchLayer = utilityLayers.find((u) => u.ability === sig.ability);
        const matchCl = matchLayer?.clusters.find((c) => c.zone === sig.zone) || matchLayer?.clusters[0];
        const wx = callPt?.x ?? matchCl?.ox;
        const wy = callPt?.y ?? matchCl?.oy;
        if (wx === undefined || wy === undefined) continue;

        const [ox, oy] = worldToCanvas(wx, wy);
        ctx.save();
        if (st === "spotted" && bestPt) {
          const [tx, ty] = worldToCanvas(bestPt.x, bestPt.y);
          ctx.strokeStyle = "rgba(16, 185, 129, 0.85)";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.beginPath();
        ctx.arc(ox, oy, 7, 0, Math.PI * 2);
        ctx.fillStyle = st === "spotted" ? "#facc15" : "#fb7185";
        ctx.fill();
        ctx.strokeStyle = "#070b14";
        ctx.lineWidth = 2;
        ctx.stroke();

        const bTxt = `${st === "spotted" ? "✓ SPOT" : "✕ ABSENT"}: ${sig.displayName}`;
        ctx.font = "700 9.5px 'JetBrains Mono', monospace";
        const bw = ctx.measureText(bTxt).width + 10;
        ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
        ctx.fillRect(ox - bw / 2, oy + 10, bw, 15);
        ctx.fillStyle = st === "spotted" ? "#fde047" : "#fda4af";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(bTxt, ox, oy + 17.5);
        ctx.restore();
      }

      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE D: HEAD-TO-HEAD MATCHUP COLLISION SIMULATOR (ATK vs DEF)
    // =========================================================================
    if (activeLayer === "matchup" && matchupAttackerSection && matchupDefenderSection) {
      const defPlaceables = matchupDefenderSection.utility.defender
        .filter((u) => u.category === "placeable")
        .slice(0, 5);
      const defHotspots: Array<{ cx: number; cy: number; label: string; rate: number }> = [];

      for (const u of defPlaceables) {
        for (const cl of u.clusters.slice(0, 3)) {
          const [cx, cy] = worldToCanvas(cl.cx, cl.cy);
          defHotspots.push({ cx: cl.cx, cy: cl.cy, label: `${u.displayName} (${Math.round(cl.rate * 100)}%)`, rate: cl.rate });
          ctx.save();
          const rad = 10 + cl.rate * 34;
          const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
          grad.addColorStop(0, "rgba(34, 211, 238, 0.55)");
          grad.addColorStop(1, "rgba(34, 211, 238, 0.0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(cx, cy, 5, 0, Math.PI * 2);
          ctx.fillStyle = "#22d3ee";
          ctx.fill();
          ctx.restore();
        }
      }

      const defOp = matchupDefenderSection.weapons.defender?.operator;
      if (defOp) {
        for (const sl of defOp.sightlines.filter((s) => s.bucket === "0-20s").slice(0, 18)) {
          const [sx, sy] = worldToCanvas(sl.sx, sl.sy);
          const [vx, vy] = worldToCanvas(sl.vx, sl.vy);
          ctx.save();
          ctx.strokeStyle = "rgba(251, 113, 133, 0.45)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
          ctx.restore();
        }
      }

      const atkSites = matchupAttackerSection.attackProfile?.sites || {};
      Object.entries(atkSites).forEach(([sname, sp]) => {
        if (sp.plants === 0) return;
        const [px, py] = worldToCanvas(sp.cx, sp.cy);
        const evalRes = evaluateSiteMatchup(sp, matchupDefenderSection);
        const col =
          evalRes.verdict === "killbox"
            ? "#f43f5e"
            : evalRes.verdict === "contested"
            ? "#f59e0b"
            : "#10b981";
        const fillCol =
          evalRes.verdict === "killbox"
            ? "rgba(244, 63, 94, 0.22)"
            : evalRes.verdict === "contested"
            ? "rgba(245, 158, 11, 0.18)"
            : "rgba(16, 185, 129, 0.22)";
        const tagColor =
          evalRes.verdict === "killbox"
            ? "#fda4af"
            : evalRes.verdict === "contested"
            ? "#fcd34d"
            : "#6ee7b7";
        const r = 18 + sp.share * 32;

        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = fillCol;
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        const lbl = `${sname}: ${Math.round(sp.share * 100)}% ATK (${Math.round(sp.winRate * 100)}% WR)`;
        const tag = evalRes.label;
        ctx.font = "700 10px 'JetBrains Mono', monospace";
        const bw = Math.max(ctx.measureText(lbl).width, ctx.measureText(tag).width) + 14;
        const bx = Math.max(8, Math.min(632 - bw, px - bw / 2));
        const cxMid = bx + bw / 2;
        const ly = Math.max(24, py - r - 18);
        ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
        ctx.fillRect(bx, ly - 13, bw, 27);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, ly - 13, bw, 27);
        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(lbl, cxMid, ly - 4);
        ctx.fillStyle = tagColor;
        ctx.fillText(tag, cxMid, ly + 8);
        ctx.restore();

        targets.push({
          x: px,
          y: py,
          r: r + 6,
          tip: {
            x: px,
            y: py,
            title: `Matchup @ ${sname} Site: ${matchupAttackerName} ATK vs ${matchupDefenderName} DEF`,
            lines: [
              `${matchupAttackerName} plants ${sname}: ${sp.plants}× (${Math.round(sp.share * 100)}% share, ${Math.round(sp.winRate * 100)}% WR)`,
              evalRes.defTraps.length > 0
                ? `DEF traps: ${evalRes.defTraps.map((t) => t.label).join(", ")}`
                : "Low DEF Sentinel density",
              `0–20s Op cones near site: ${evalRes.opExposureCount}`,
            ],
          },
        });
      });

      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE E: PLACEABLES / ALL UTILITY / FULL-PRESENCE OP / SETUPS
    // =========================================================================
    if (activeLayer === "placeable" || activeLayer === "utility") {
      const filteredLayers = utilityLayers.filter((u) => {
        if (selectedAbility && u.ability !== selectedAbility) return false;
        if (activeLayer === "placeable") return u.category === "placeable";
        return true;
      });
      const layersToDraw = selectedAbility ? filteredLayers : filteredLayers.slice(0, 6);

      for (const layer of layersToDraw) {
        const col = CAT_COLOR[layer.category] || "#22d3ee";
        for (const cl of layer.clusters) {
          if (timeFilter !== "all" && !(cl.buckets[timeFilter] > 0)) continue;
          const displayRate = patchEra === "recent" && cl.recentRate !== undefined ? cl.recentRate : cl.rate;
          if (patchEra === "recent" && (cl.recentRounds ?? 0) === 0) continue;

          const [cx, cy] = worldToCanvas(cl.cx, cl.cy);
          const [ox, oy] = worldToCanvas(cl.ox, cl.oy);
          const radius = Math.max(9, Math.min(28, 8 + displayRate * 42));

          ctx.save();
          if (cl.hitType === "aim_corridor") {
            const [ax, ay] = worldToCanvas(cl.ox + cl.ux * 1600, cl.oy + cl.uy * 1600);
            const ang = Math.atan2(ay - oy, ax - ox);
            const coneLen = 46 + displayRate * 48;
            const spread = 0.24;
            const grad = ctx.createRadialGradient(ox, oy, 3, ox, oy, coneLen);
            grad.addColorStop(0, `${col}77`);
            grad.addColorStop(1, `${col}05`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.arc(ox, oy, coneLen, ang - spread, ang + spread);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = col;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.lineTo(ox + Math.cos(ang) * coneLen * 0.85, oy + Math.sin(ang) * coneLen * 0.85);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(ox, oy, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();
            ctx.strokeStyle = "#070b14";
            ctx.lineWidth = 1.5;
            ctx.stroke();
          } else {
            ctx.strokeStyle = `${col}77`;
            ctx.lineWidth = 1.3;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.lineTo(cx, cy);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = "rgba(226, 232, 240, 0.65)";
            ctx.fillRect(ox - 2.5, oy - 2.5, 5, 5);

            const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius * 1.35);
            grad.addColorStop(0, `${col}90`);
            grad.addColorStop(0.55, `${col}36`);
            grad.addColorStop(1, `${col}00`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 1.35, 0, Math.PI * 2);
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, Math.max(5.5, radius * 0.42), 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();
            ctx.strokeStyle = "#070b14";
            ctx.lineWidth = 1.6;
            ctx.stroke();

            if (displayRate >= 0.14 || selectedAbility) {
              ctx.font = "700 10px 'JetBrains Mono', monospace";
              ctx.fillStyle = "#f8fafc";
              ctx.textAlign = "center";
              ctx.fillText(`${Math.round(displayRate * 100)}%`, cx, cy - Math.max(10, radius * 0.6));
            }
          }
          ctx.restore();

          const hitX = cl.hitType === "aim_corridor" ? ox : cx;
          const hitY = cl.hitType === "aim_corridor" ? oy : cy;
          const methodBadge =
            cl.hitType === "wall" || cl.hitType === "floor" || cl.hitType === "range_cap"
              ? `2.5D Ray-Projected (${cl.hitType.toUpperCase()})`
              : cl.hitType === "damage_calibrated"
              ? `Physics-Gate Calibrated (±${layer.damageCalibratedMaeM ?? "?"}m MAE)`
              : "Observed Cast Origin + Aim Corridor";
          const driftTxt =
            cl.driftDelta !== undefined && Math.abs(cl.driftDelta) >= 0.04
              ? ` · Recent Drift: ${cl.driftDelta >= 0 ? "+" : ""}${Math.round(cl.driftDelta * 100)}%`
              : "";

          targets.push({
            x: hitX,
            y: hitY,
            r: Math.max(14, radius * 0.7),
            tip: {
              x: hitX,
              y: hitY,
              title: `${layer.agent} · ${layer.displayName} @ ${cl.zone}`,
              lines: [
                patchEra === "recent" && cl.recentTotal
                  ? `Recent 2 Patches: ${cl.recentRounds}/${cl.recentTotal} rds (${Math.round(displayRate * 100)}%)${driftTxt}`
                  : `${cl.roundsUsed}/${cl.totalRounds} ${side} rds (${Math.round(cl.rate * 100)}%) · 95% CI [${Math.round(cl.ci[0] * 100)}–${Math.round(cl.ci[1] * 100)}%]${driftTxt}`,
                `Method: ${methodBadge}`,
                `Top Player: ${cl.topPlayer} · Pre-round: ${Math.round(cl.preRoundShare * 100)}%`,
                cl.replayId ? "Click hotspot to watch 20s 2D Mini-Replay →" : "",
              ].filter(Boolean),
              replayId: cl.replayId,
            },
          });
        }
      }
    } else if (activeLayer === "operator" && weaponProfile) {
      const lines = weaponProfile.sightlines.filter((sl) => {
        if (timeFilter !== "all" && sl.bucket !== timeFilter) return false;
        if (patchEra === "recent" && sl.isRecent === false) return false;
        return true;
      });
      for (const sl of lines) {
        const [sx, sy] = worldToCanvas(sl.sx, sl.sy);
        const [vx, vy] = worldToCanvas(sl.vx, sl.vy);
        const col = BUCKET_COLOR[sl.bucket] || "#38bdf8";
        const kind = sl.kind || (sl.isKill ? "kill" : "tag");

        ctx.save();
        if (kind === "hold") {
          ctx.strokeStyle = col;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.8;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else if (kind === "death") {
          ctx.strokeStyle = "#f43f5e";
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(sx - 4.5, sy - 4.5);
          ctx.lineTo(sx + 4.5, sy + 4.5);
          ctx.moveTo(sx + 4.5, sy - 4.5);
          ctx.lineTo(sx - 4.5, sy + 4.5);
          ctx.stroke();
        } else {
          ctx.strokeStyle = col;
          ctx.globalAlpha = kind === "kill" ? 0.9 : 0.42;
          ctx.lineWidth = kind === "kill" ? 2.2 : 1.1;
          if (kind !== "kill") ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.globalAlpha = kind === "kill" ? 0.96 : 0.65;
          ctx.beginPath();
          ctx.arc(sx, sy, kind === "kill" ? 5.5 : 3.5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
          ctx.strokeStyle = "#070b14";
          ctx.lineWidth = 1.4;
          ctx.stroke();
          if (kind === "kill") {
            ctx.beginPath();
            ctx.arc(vx, vy, 3, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
          }
        }
        ctx.restore();

        const kindText =
          kind === "kill"
            ? "Kill (solid beam)"
            : kind === "hold"
            ? "Passive Hold (3D view via Op holder utility cast)"
            : kind === "death"
            ? "Holder Eliminated (traded/caught at angle)"
            : "Damage Tag (dashed)";

        targets.push({
          x: sx,
          y: sy,
          r: 11,
          tip: {
            x: sx,
            y: sy,
            title: `${selectedWeapon.toUpperCase()} · ${sl.player} (${sl.bucket})`,
            lines: [
              `Callout: ${sl.zone} · Clock: t=${sl.t.toFixed(1)}s`,
              `Signal: ${kindText}`,
              sl.replayId ? "Click anchor to watch 20s 2D Mini-Replay →" : "",
            ].filter(Boolean),
            replayId: sl.replayId,
          },
        });
      }
    } else if (activeLayer === "setups") {
      const setup = setups.find((s) => s.id === selectedSetupId) || setups[0];
      if (setup) {
        const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        const placeLabel = (cx: number, cy: number, text: string, defaultDy: number, boxH = 14): [number, number] => {
          const halfW = Math.max(26, text.length * 3.4);
          const candidates = [defaultDy, defaultDy > 0 ? defaultDy + 15 : defaultDy - 15, -defaultDy, defaultDy + 28, defaultDy - 28];
          for (const dy of candidates) {
            const ly = Math.max(14, Math.min(628, cy + dy));
            const lx = Math.max(halfW + 4, Math.min(636 - halfW, cx));
            const b = { x1: lx - halfW, y1: ly - boxH / 2, x2: lx + halfW, y2: ly + boxH / 2 };
            if (!placedBoxes.some((p) => !(b.x2 < p.x1 || b.x1 > p.x2 || b.y2 < p.y1 || b.y1 > p.y2))) {
              placedBoxes.push(b);
              return [lx, ly];
            }
          }
          const fallbackY = Math.max(14, Math.min(628, cy + defaultDy));
          const fallbackX = Math.max(halfW + 4, Math.min(636 - halfW, cx));
          placedBoxes.push({ x1: fallbackX - halfW, y1: fallbackY - boxH / 2, x2: fallbackX + halfW, y2: fallbackY + boxH / 2 });
          return [fallbackX, fallbackY];
        };

        for (const a of setup.anchors) {
          const [ax, ay] = worldToCanvas(a.x, a.y);
          ctx.save();
          const grad = ctx.createRadialGradient(ax, ay, 4, ax, ay, 28);
          grad.addColorStop(0, "rgba(56, 189, 248, 0.45)");
          grad.addColorStop(1, "rgba(56, 189, 248, 0.0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(ax, ay, 28, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.arc(ax, ay, 8.5, 0, Math.PI * 2);
          ctx.fillStyle = "#0ea5e9";
          ctx.fill();
          ctx.strokeStyle = "#f8fafc";
          ctx.lineWidth = 2;
          ctx.stroke();

          const agentLabel = a.topAgent.charAt(0).toUpperCase() + a.topAgent.slice(1);
          const txt = `${agentLabel} · ${a.zone}`;
          const [lx, ly] = placeLabel(ax, ay, txt, -16, 16);
          if (Math.hypot(lx - ax, ly - ay) > 22) {
            ctx.strokeStyle = "rgba(125, 211, 252, 0.45)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(lx, ly + 4);
            ctx.stroke();
          }
          ctx.font = "700 10px 'Inter', sans-serif";
          const tw = ctx.measureText(txt).width + 8;
          ctx.fillStyle = "rgba(7, 11, 20, 0.88)";
          ctx.fillRect(lx - tw / 2, ly - 7, tw, 14);
          ctx.fillStyle = "#e0f2fe";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(txt, lx, ly);
          ctx.restore();
        }

        for (const su of setup.signatureUtility) {
          const [ux, uy] = worldToCanvas(su.px, su.py);
          ctx.save();
          ctx.beginPath();
          ctx.arc(ux, uy, 6, 0, Math.PI * 2);
          ctx.fillStyle = "#f59e0b";
          ctx.fill();
          ctx.strokeStyle = "#070b14";
          ctx.lineWidth = 1.6;
          ctx.stroke();

          const lbl = `${su.displayName} ${Math.round(su.rate * 100)}%`;
          const [lx, ly] = placeLabel(ux, uy, lbl, 15, 14);
          if (Math.hypot(lx - ux, ly - uy) > 18) {
            ctx.strokeStyle = "rgba(251, 191, 36, 0.5)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(ux, uy);
            ctx.lineTo(lx, ly);
            ctx.stroke();
          }
          ctx.font = "600 9.5px 'JetBrains Mono', monospace";
          const tw = ctx.measureText(lbl).width + 8;
          ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
          ctx.fillRect(lx - tw / 2, ly - 7, tw, 13);
          ctx.fillStyle = "#fcd34d";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(lbl, lx, ly);
          ctx.restore();

          targets.push({
            x: ux,
            y: uy,
            r: 14,
            tip: {
              x: ux,
              y: uy,
              title: `${su.displayName} · ${su.zone}`,
              lines: [
                `Used in ${su.roundsUsed}/${setup.rounds} rounds of ${setup.label} (${Math.round(su.rate * 100)}%)`,
                setup.replayId ? "Click to watch 20s 2D Mini-Replay →" : "",
              ].filter(Boolean),
              replayId: setup.replayId,
            },
          });
        }
      }
    }

    hitTargetsRef.current = targets;
  }, [
    terrainCanvas,
    mapData,
    worldToCanvas,
    activeLayer,
    side,
    timeFilter,
    patchEra,
    showCallouts,
    utilityLayers,
    selectedAbility,
    setups,
    selectedSetupId,
    jointBelief,
    signalEvidence,
    jointSignals,
    weaponProfile,
    selectedWeapon,
    threatField,
    routeComparison,
    routeStartWorld,
    wargameEval,
    counterUtil,
    customWaypoints,
    matchupAttackerSection,
    matchupDefenderSection,
    matchupAttackerName,
    matchupDefenderName,
    activeReplay,
    replayTime,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) * 640) / rect.width;
    const my = ((e.clientY - rect.top) * 640) / rect.height;

    let best: { d: number; tip: HoverTip } | null = null;
    for (const t of hitTargetsRef.current) {
      const d = Math.hypot(mx - t.x, my - t.y);
      if (d <= t.r && (!best || d < best.d)) {
        best = { d, tip: t.tip };
      }
    }
    setHoverTip(best ? best.tip : null);
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (hoverTip?.replayId) {
      onSelectReplay(hoverTip.replayId);
      return;
    }
    if (activeLayer === "wargame" && onDropCounterUtil && !activeReplay) {
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) * 640) / rect.width;
      const my = ((e.clientY - rect.top) * 640) / rect.height;
      onDropCounterUtil(canvasToWorld(mx, my));
      return;
    }
    if (activeLayer === "route" && onSetRouteStart && !activeReplay) {
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) * 640) / rect.width;
      const my = ((e.clientY - rect.top) * 640) / rect.height;
      onSetRouteStart(canvasToWorld(mx, my));
    }
  };

  const alignPct = mapData.landmarks.minimap?.alignmentHitRate
    ? Math.round(mapData.landmarks.minimap.alignmentHitRate * 1000) / 10
    : null;

  return (
    <div className="w-full max-w-[660px] mx-auto select-none">
      <div
        className={`relative w-full aspect-square mx-auto rounded-xl border border-slate-800/90 bg-[#070c16] shadow-2xl overflow-hidden transition-all ${
          activeReplay ? "max-w-[500px]" : "max-w-[630px]"
        }`}
      >
        <canvas
          ref={canvasRef}
          width={640}
          height={640}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverTip(null)}
          onClick={handleCanvasClick}
          className={`w-full h-full block ${
            hoverTip?.replayId || activeLayer === "route" ? "cursor-pointer" : "cursor-crosshair"
          }`}
        />

        {/* Top-Left Official Minimap Alignment Badge */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-2 bg-slate-950/88 backdrop-blur-md border border-slate-800/80 rounded-lg px-2.5 py-1 text-[10.5px] font-mono">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="font-semibold text-slate-100 uppercase tracking-wider">{mapData.displayName}</span>
          <span className="text-slate-500">|</span>
          <span className="text-slate-300">
            {alignPct ? `Riot UV ${alignPct}% aligned` : `2.5D ${(mapData.positionSamples / 1000).toFixed(0)}k pts`}
            {mapData.elevationSpanMeters ? ` · ΔZ ${mapData.elevationSpanMeters}m` : ""}
          </span>
        </div>

        {/* Hover Tooltip */}
        {hoverTip && !activeReplay && (
          <div
            className="pointer-events-none absolute z-20 max-w-[300px] bg-slate-950/95 border border-sky-500/40 rounded-lg p-2.5 shadow-xl text-xs"
            style={{
              left: `${Math.min(52, Math.max(4, (hoverTip.x / 640) * 100 + 2))}%`,
              top: `${Math.min(72, Math.max(6, (hoverTip.y / 640) * 100 - 4))}%`,
            }}
          >
            <div className="font-semibold text-sky-300 mb-1">{hoverTip.title}</div>
            {hoverTip.lines.map((l, idx) => (
              <div
                key={idx}
                className={`text-[11px] leading-snug ${
                  l.startsWith("Click") ? "text-emerald-400 font-medium mt-1" : "text-slate-300"
                }`}
              >
                {l}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dedicated Legend Strip Below Canvas */}
      {!activeReplay && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3 bg-slate-950/85 border border-slate-800/80 rounded-lg px-3 py-1.5 text-[10.5px] font-mono text-slate-300">
          {activeLayer === "wargame" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-violet-400" /> Smoke (Cuts 4D Op LOS)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Shock Clear (Neutralizes Trap)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Counterfactual Optimal Path
              </span>
              <span className="text-violet-300">Click map to drop active counter-utility</span>
            </>
          ) : activeLayer === "route" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Optimal 2.5D Dijkstra Route
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Direct Default Path
              </span>
              <span className="text-sky-300">Click anywhere on map to move Start</span>
            </>
          ) : activeLayer === "tells" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-yellow-400" /> Spotted (✓)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Confirmed Absent (✕)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Joint Exploit Site
              </span>
            </>
          ) : activeLayer === "operator" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#fb7185]" /> 0–20s
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#38bdf8]" /> 20–40s
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#f59e0b]" /> 40s+
              </span>
              <span className="text-slate-400">Solid=Kill · Dotted○=Passive Hold · ×=Death</span>
            </>
          ) : activeLayer === "matchup" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" /> DEF Placeables
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Kill-Box Collision
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Contested / Mixed WR
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Prime Exploit Lane
              </span>
            </>
          ) : activeLayer === "setups" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-500 border border-white" /> Defender Anchor
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> Signature Sentinel Util
              </span>
            </>
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-400" /> Placeable (2.5D Wall/Arc)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-orange-400" /> Physics-Gate Calibrated
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-violet-400" /> Aim Corridor (Origin+Vec)
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
