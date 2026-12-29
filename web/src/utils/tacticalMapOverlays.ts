import type { MapData } from "../types";
import type { AntiStratComparison, ThreatField } from "./dijkstra";
import type { CounterUtilityItem, WargameEvaluation } from "./wargame";

export interface OverlayHoverTip {
  x: number;
  y: number;
  title: string;
  lines: string[];
  replayId?: string | null;
}

export interface OverlayHitTarget {
  x: number;
  y: number;
  r: number;
  tip: OverlayHoverTip;
}

type WorldToCanvasFn = (wx: number, wy: number) => [number, number];

/**
 * Batched 3-tier Threat Heatmap rasterizer: groups cells into 9 quantized opacity buckets
 * instead of allocating & parsing up to 10,000 `rgba(...)` strings per canvas redraw!
 */
function drawBatchedThreatHeatmap(
  ctx: CanvasRenderingContext2D,
  mapData: MapData,
  field: ThreatField,
  worldToCanvas: WorldToCanvasFn,
  mode: "wargame" | "route"
): void {
  const g = field.gridSize;
  const { minX, maxX, minY, maxY } = mapData.bounds;
  const cw = (maxX - minX) / g;
  const ch = (maxY - minY) / g;
  const [p0x, p0y] = worldToCanvas(minX, minY);
  const [p1x, p1y] = worldToCanvas(minX + cw, minY + ch);
  const cellW = mode === "wargame" ? Math.max(2, Math.abs(p1x - p0x) + 1.2) : 5.2;
  const cellH = mode === "wargame" ? Math.max(2, Math.abs(p1y - p0y) + 1.2) : 5.2;
  const halfW = cellW * 0.5;
  const halfH = cellH * 0.5;
  const minThresh = mode === "wargame" ? 0.08 : 0.14;

  // 6 batched color buckets (low/med/high x 2 alpha levels) -> 6 ctx.fill() calls instead of 10,000!
  const styles =
    mode === "wargame"
      ? [
          "rgba(56, 189, 248, 0.10)",
          "rgba(56, 189, 248, 0.17)",
          "rgba(245, 158, 11, 0.22)",
          "rgba(245, 158, 11, 0.34)",
          "rgba(244, 63, 94, 0.36)",
          "rgba(244, 63, 94, 0.48)",
        ]
      : [
          "rgba(250, 204, 21, 0.14)",
          "rgba(250, 204, 21, 0.22)",
          "rgba(251, 146, 60, 0.28)",
          "rgba(251, 146, 60, 0.42)",
          "rgba(244, 63, 94, 0.46)",
          "rgba(244, 63, 94, 0.64)",
        ];

  const buckets: number[][] = [[], [], [], [], [], []];
  const risks = field.totalRisk;

  for (let r = 0; r < g; r++) {
    const wy = minY + (r + 0.5) * ch;
    const rowOff = r * g;
    for (let c = 0; c < g; c++) {
      const val = risks[rowOff + c];
      if (val < minThresh) continue;
      const [cx, cy] = worldToCanvas(minX + (c + 0.5) * cw, wy);
      let b = 0;
      if (val >= 0.72) b = 5;
      else if (val >= 0.55) b = 4;
      else if (val >= 0.42) b = 3;
      else if (val >= 0.30) b = 2;
      else if (val >= 0.19) b = 1;
      buckets[b].push(cx - halfW, cy - halfH);
    }
  }

  for (let b = 0; b < 6; b++) {
    const pts = buckets[b];
    if (pts.length === 0) continue;
    ctx.fillStyle = styles[b];
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) {
      ctx.rect(pts[i], pts[i + 1], cellW, cellH);
    }
    ctx.fill();
  }
}

export function renderWargameOverlay(params: {
  ctx: CanvasRenderingContext2D;
  mapData: MapData;
  wargameEval: WargameEvaluation;
  counterUtil: CounterUtilityItem[];
  customWaypoints: Array<[number, number]>;
  worldToCanvas: WorldToCanvasFn;
  targets: OverlayHitTarget[];
}): void {
  const { ctx, mapData, wargameEval, counterUtil, customWaypoints, worldToCanvas, targets } = params;

  // 1. Batched Counterfactual 2.5D Threat Heatmap
  drawBatchedThreatHeatmap(ctx, mapData, wargameEval.counterfactualField, worldToCanvas, "wargame");

  // 2. Occluded (CUT) 4D Operator Sightlines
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
    ctx.font = "700 8.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#c4b5fd";
    ctx.textAlign = "center";
    ctx.fillText("✕ CUT", (sx + vx) / 2, (sy + vy) / 2);
    ctx.restore();
  }

  // 3. Cleared Traps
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

  // 4. Placed Counter-Utility Spheres
  const scaleWorldToPx = Math.abs(worldToCanvas(1000, 0)[0] - worldToCanvas(0, 0)[0]) / 1000;
  counterUtil.forEach((item, uIdx) => {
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

  // 5. Baseline vs Counterfactual Routes + Custom Waypoints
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
  if (customWaypoints.length >= 1) {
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

  // 6. Replay Stress-Test Intercept Pins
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
}

export function renderAntiStratRouteOverlay(params: {
  ctx: CanvasRenderingContext2D;
  mapData: MapData;
  threatField: ThreatField;
  routeComparison: AntiStratComparison;
  startPoint: [number, number];
  worldToCanvas: WorldToCanvasFn;
  targets: OverlayHitTarget[];
}): void {
  const { ctx, mapData, threatField, routeComparison, startPoint, worldToCanvas, targets } = params;

  drawBatchedThreatHeatmap(ctx, mapData, threatField, worldToCanvas, "route");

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
        lines: [hz.detail, "Optimal emerald A* route bypasses or minimizes exposure here."],
      },
    });
  }

  const [sx, sy] = worldToCanvas(startPoint[0], startPoint[1]);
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
}
