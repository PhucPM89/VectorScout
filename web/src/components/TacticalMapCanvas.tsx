import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  ActiveLayer,
  BayesianTell,
  DefensiveSetup,
  MapData,
  MiniReplay,
  PatchEra,
  TeamMapSection,
  TimeFilter,
  UtilityAbilityLayer,
  WeaponProfile,
} from "../types";

interface Props {
  mapData: MapData;
  activeLayer: ActiveLayer;
  side: "defender" | "attacker";
  timeFilter: TimeFilter;
  patchEra: PatchEra;
  utilityLayers: UtilityAbilityLayer[];
  selectedAbility: string | null;
  setups: DefensiveSetup[];
  selectedSetupId: string | null;
  activeTell: BayesianTell | null;
  weaponProfile: WeaponProfile | null;
  selectedWeapon: string;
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
  const val = parseInt(hexRow[charIdx], 16);
  return ((val >> bitInNibble) & 1) === 1;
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
  utilityLayers,
  selectedAbility,
  setups,
  selectedSetupId,
  activeTell,
  weaponProfile,
  selectedWeapon,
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
  const hitTargetsRef = useRef<Array<{ x: number; y: number; r: number; tip: HoverTip }>>([]);

  const terrainCanvas = useMemo(() => {
    const off = document.createElement("canvas");
    const size = 640;
    off.width = size;
    off.height = size;
    const ctx = off.getContext("2d");
    if (!ctx) return off;

    ctx.fillStyle = "#080d18";
    ctx.fillRect(0, 0, size, size);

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

    const g = mapData.gridSize;
    const cellPx = size / g;

    ctx.fillStyle = "#121d31";
    for (let r = 0; r < g; r++) {
      const rowHex = mapData.walkableHex[r];
      if (!rowHex) continue;
      const py = size - (r + 1) * cellPx;
      for (let c = 0; c < g; c++) {
        if (decodeHexBit(rowHex, c)) {
          ctx.fillRect(c * cellPx, py, cellPx + 0.6, cellPx + 0.6);
        }
      }
    }

    ctx.fillStyle = "rgba(56, 189, 248, 0.34)";
    for (let r = 0; r < g; r++) {
      const rowHex = mapData.wallHex[r];
      if (!rowHex) continue;
      const py = size - (r + 1) * cellPx;
      for (let c = 0; c < g; c++) {
        if (decodeHexBit(rowHex, c)) {
          ctx.fillRect(c * cellPx, py, cellPx + 0.5, cellPx + 0.5);
        }
      }
    }

    return off;
  }, [mapData]);

  const worldToCanvas = useMemo(() => {
    const size = 640;
    const { minX, maxX, minY, maxY } = mapData.bounds;
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    return (wx: number, wy: number): [number, number] => {
      const cx = ((wx - minX) / spanX) * size;
      const cy = size - ((wy - minY) / spanY) * size;
      return [cx, cy];
    };
  }, [mapData]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 640;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(terrainCanvas, 0, 0);

    const targets: Array<{ x: number; y: number; r: number; tip: HoverTip }> = [];

    // Bomb Site & Spawn landmarks
    const { sites, defenderSpawn, attackerSpawn } = mapData.landmarks;
    Object.entries(sites).forEach(([sname, pt]) => {
      const [sx, sy] = worldToCanvas(pt.x, pt.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, 22, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(244, 63, 94, 0.08)";
      ctx.fill();
      ctx.strokeStyle = "rgba(244, 63, 94, 0.35)";
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = "700 13px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(248, 250, 252, 0.65)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(sname, sx, sy);
      ctx.restore();
    });

    const drawSpawn = (pt: { x: number; y: number }, label: string, color: string) => {
      const [sx, sy] = worldToCanvas(pt.x, pt.y);
      ctx.save();
      ctx.font = "600 10px 'JetBrains Mono', monospace";
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.fillText(label, sx, sy);
      ctx.restore();
    };
    drawSpawn(defenderSpawn, "DEF SPAWN", "rgba(56, 189, 248, 0.55)");
    drawSpawn(attackerSpawn, "ATK SPAWN", "rgba(251, 113, 133, 0.55)");

    // =========================================================================
    // MODE A: 20-SECOND MINI-REPLAY OVERLAY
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
          ctx.arc(px, py, 7, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        } else {
          ctx.lineTo(ox + c.vx * 55, oy - c.vy * 55);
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
        ctx.strokeStyle = isDef ? "rgba(56,189,248,0.28)" : "rgba(251,113,133,0.28)";
        ctx.lineWidth = 1.4;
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
    // MODE B: BAYESIAN EARLY-TELL POSTERIOR MAP OVERLAY
    // =========================================================================
    if (activeLayer === "tells" && activeTell) {
      // Draw Posterior Weak-Site Probability Halos over every Bomb Site
      Object.entries(sites).forEach(([sname, pt]) => {
        const sp = activeTell.sitePosteriors[sname];
        if (!sp) return;
        const [sx, sy] = worldToCanvas(pt.x, pt.y);
        const isTarget = sname === activeTell.targetWeakSite;
        const rad = 34 + sp.posterior * 42;
        const col = isTarget ? "#10b981" : sp.posterior >= 0.55 ? "#f59e0b" : "#38bdf8";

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
        ctx.arc(sx, sy, isTarget ? 28 : 22, 0, Math.PI * 2);
        ctx.strokeStyle = col;
        ctx.lineWidth = isTarget ? 2.6 : 1.5;
        ctx.stroke();

        // Crisp readout pill
        const mainTxt = `${sname} WEAK: ${Math.round(sp.posterior * 100)}%`;
        const subTxt = `prior ${Math.round(sp.prior * 100)}% · ${sp.lift.toFixed(2)}×`;
        ctx.font = "700 10.5px 'JetBrains Mono', monospace";
        const w = Math.max(ctx.measureText(mainTxt).width, ctx.measureText(subTxt).width) + 14;
        const ly = Math.max(26, sy - 38);
        ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
        ctx.fillRect(sx - w / 2, ly - 14, w, 28);
        ctx.strokeStyle = isTarget ? "#10b981" : "rgba(148,163,184,0.4)";
        ctx.lineWidth = 1;
        ctx.strokeRect(sx - w / 2, ly - 14, w, 28);

        ctx.fillStyle = isTarget ? "#6ee7b7" : "#e2e8f0";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(mainTxt, sx, ly - 5);
        ctx.font = "500 9px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#94a3b8";
        ctx.fillText(subTxt, sx, ly + 7);
        ctx.restore();

        targets.push({
          x: sx,
          y: sy,
          r: 32,
          tip: {
            x: sx,
            y: sy,
            title: `${sname} Site Posterior | Spot ${activeTell.displayName} @ ${activeTell.zone}`,
            lines: [
              `Weak/Solo Anchor (≤1 def): ${Math.round(sp.posterior * 100)}% (${sp.k}/${sp.n} rds)`,
              `Baseline prior: ${Math.round(sp.prior * 100)}% · Lift: ${sp.lift.toFixed(2)}× · 95% CI [${Math.round(sp.ci[0] * 100)}–${Math.round(sp.ci[1] * 100)}%]`,
              activeTell.replayId ? "Click to watch verified 20s Tell round →" : "",
            ].filter(Boolean),
            replayId: activeTell.replayId,
          },
        });
      });

      // Highlight the Observed Early-Tell Cast Origin & Arrow toward Target Exploit Site
      const matchingLayer = utilityLayers.find((u) => u.ability === activeTell.ability);
      const matchingCluster =
        matchingLayer?.clusters.find((c) => c.zone === activeTell.zone) || matchingLayer?.clusters[0];
      const targetSitePt = sites[activeTell.targetWeakSite];
      if (matchingCluster && targetSitePt) {
        const [ox, oy] = worldToCanvas(matchingCluster.ox, matchingCluster.oy);
        const [tx, ty] = worldToCanvas(targetSitePt.x, targetSitePt.y);

        ctx.save();
        // Dashed causal arrow from Spotted Early Util -> Target Exploit Site
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);

        // Spotted utility pulsing beacon
        ctx.beginPath();
        ctx.arc(ox, oy, 11, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(250, 204, 21, 0.25)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ox, oy, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = "#facc15";
        ctx.fill();
        ctx.strokeStyle = "#070b14";
        ctx.lineWidth = 2;
        ctx.stroke();

        const bTxt = `SPOT: ${activeTell.displayName} (0–15s)`;
        ctx.font = "700 10px 'JetBrains Mono', monospace";
        const bw = ctx.measureText(bTxt).width + 12;
        ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
        ctx.fillRect(ox - bw / 2, oy + 12, bw, 16);
        ctx.fillStyle = "#fde047";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(bTxt, ox, oy + 20);
        ctx.restore();
      }
      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE C: HEAD-TO-HEAD MATCHUP COLLISION SIMULATOR (ATK vs DEF)
    // =========================================================================
    if (activeLayer === "matchup" && matchupAttackerSection && matchupDefenderSection) {
      // 1. Draw Defender Placeables (Cyan) + Defender Op Sightlines (Amber/Crimson)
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

      // Defender Op 0-20s sightlines (faint red beams)
      const defOp = matchupDefenderSection.weapons.defender?.operator;
      if (defOp) {
        for (const sl of defOp.sightlines.filter((s) => s.bucket === "0-20s").slice(0, 18)) {
          const [sx, sy] = worldToCanvas(sl.sx, sl.sy);
          const [vx, vy] = worldToCanvas(sl.vx, sl.vy);
          ctx.save();
          ctx.strokeStyle = "rgba(251, 113, 133, 0.42)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Draw Attacker Plant Zones & Collision Danger Rings
      const atkSites = matchupAttackerSection.attackProfile?.sites || {};
      Object.entries(atkSites).forEach(([sname, sp]) => {
        if (sp.plants === 0) return;
        const [px, py] = worldToCanvas(sp.cx, sp.cy);
        // Count colliding defender placeables within 2200cm (~22m) of site
        const collisions = defHotspots.filter((h) => Math.hypot(h.cx - sp.cx, h.cy - sp.cy) <= 2200 && h.rate >= 0.12);
        const isDanger = collisions.length >= 2;
        const col = isDanger ? "#f43f5e" : "#10b981";
        const r = 18 + sp.share * 32;

        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = isDanger ? "rgba(244, 63, 94, 0.22)" : "rgba(16, 185, 129, 0.22)";
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        const lbl = `${sname}: ${Math.round(sp.share * 100)}% ATK (${Math.round(sp.winRate * 100)}% WR)`;
        const tag = isDanger ? `⚠ ${collisions.length} DEF TRAPS` : `✓ EXPLOIT LANE`;
        ctx.font = "700 10px 'JetBrains Mono', monospace";
        const bw = Math.max(ctx.measureText(lbl).width, ctx.measureText(tag).width) + 14;
        const ly = Math.max(24, py - r - 18);
        ctx.fillStyle = "rgba(7, 11, 20, 0.92)";
        ctx.fillRect(px - bw / 2, ly - 13, bw, 27);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.strokeRect(px - bw / 2, ly - 13, bw, 27);
        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(lbl, px, ly - 4);
        ctx.fillStyle = isDanger ? "#fda4af" : "#6ee7b7";
        ctx.fillText(tag, px, ly + 8);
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
              collisions.length > 0
                ? `Colliding DEF utility: ${collisions.map((c) => c.label).join(", ")}`
                : `Low DEF Sentinel density — prime exploit site!`,
            ],
          },
        });
      });

      hitTargetsRef.current = targets;
      return;
    }

    // =========================================================================
    // MODE D: PLACEABLES / ALL UTILITY / FULL-PRESENCE OP / SETUPS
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
            const coneLen = 46 + displayRate * 50;
            const ang = Math.atan2(-cl.uy, cl.ux);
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
            ctx.strokeStyle = `${col}66`;
            ctx.lineWidth = 1.25;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.lineTo(cx, cy);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = "rgba(226, 232, 240, 0.55)";
            ctx.fillRect(ox - 2.5, oy - 2.5, 5, 5);

            const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius * 1.35);
            grad.addColorStop(0, `${col}88`);
            grad.addColorStop(0.55, `${col}33`);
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
          // Passive/Reposition hold captured via Op holder's 3D view while casting utility!
          ctx.strokeStyle = col;
          ctx.globalAlpha = 0.42;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.78;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else if (kind === "death") {
          // Holder died here (caught/traded before or after firing)
          ctx.strokeStyle = "#f43f5e";
          ctx.globalAlpha = 0.7;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(sx - 4.5, sy - 4.5);
          ctx.lineTo(sx + 4.5, sy + 4.5);
          ctx.moveTo(sx + 4.5, sy - 4.5);
          ctx.lineTo(sx - 4.5, sy + 4.5);
          ctx.stroke();
        } else {
          ctx.strokeStyle = col;
          ctx.globalAlpha = kind === "kill" ? 0.88 : 0.38;
          ctx.lineWidth = kind === "kill" ? 2.2 : 1.1;
          if (kind !== "kill") ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(vx, vy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.globalAlpha = kind === "kill" ? 0.95 : 0.6;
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
              `Zone: ${sl.zone} · Clock: t=${sl.t.toFixed(1)}s`,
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
          ctx.fillStyle = "rgba(7, 11, 20, 0.84)";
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
          ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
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
    utilityLayers,
    selectedAbility,
    setups,
    selectedSetupId,
    activeTell,
    weaponProfile,
    selectedWeapon,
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

  return (
    <div className="w-full max-w-[660px] mx-auto select-none">
      <div
        className={`relative w-full aspect-square mx-auto rounded-xl border border-slate-800/90 bg-[#080d18] shadow-2xl overflow-hidden transition-all ${
          activeReplay ? "max-w-[500px]" : "max-w-[630px]"
        }`}
      >
        <canvas
          ref={canvasRef}
          width={640}
          height={640}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverTip(null)}
          onClick={() => hoverTip?.replayId && onSelectReplay(hoverTip.replayId)}
          className={`w-full h-full block ${hoverTip?.replayId ? "cursor-pointer" : "cursor-crosshair"}`}
        />

        {/* Top-Left 2.5D Map Telemetry Badge */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-2 bg-slate-950/85 backdrop-blur-md border border-slate-800/80 rounded-lg px-2.5 py-1 text-[11px] font-mono">
          <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse" />
          <span className="font-semibold text-slate-100 uppercase tracking-wider">{mapData.displayName}</span>
          <span className="text-slate-500">|</span>
          <span className="text-slate-400">
            2.5D {(mapData.positionSamples / 1000).toFixed(0)}k pts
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
          {activeLayer === "operator" ? (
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
          ) : activeLayer === "tells" ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-yellow-400" /> Spotted 0–15s Util
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Highest-Lift Weak/Solo Site
              </span>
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
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> High-EV Exploit Lane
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
