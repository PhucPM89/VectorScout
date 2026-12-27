import type { TeamMapSection } from "../types";

export type MatchupVerdict = "killbox" | "contested" | "exploit";

export interface SiteMatchupResult {
  verdict: MatchupVerdict;
  defTraps: Array<{ label: string; rate: number }>;
  opExposureCount: number;
  label: string;
}

function pointToSegDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-4) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Shared H2H collision classifier combining DEF Sentinel traps, 0-20s Operator cones,
 * and Attacker post-plant win rate so canvas badges and side panel cards stay 100% synced.
 */
export function evaluateSiteMatchup(
  siteCenter: { cx: number; cy: number; winRate: number },
  defSection: TeamMapSection
): SiteMatchupResult {
  const defTraps: Array<{ label: string; rate: number }> = [];
  for (const u of defSection.utility.defender) {
    if (u.category !== "placeable") continue;
    for (const cl of u.clusters) {
      if (Math.hypot(cl.cx - siteCenter.cx, cl.cy - siteCenter.cy) <= 2200 && cl.rate >= 0.12) {
        defTraps.push({ label: `${u.displayName} (${Math.round(cl.rate * 100)}%)`, rate: cl.rate });
      }
    }
  }

  let opExposureCount = 0;
  const defOp = defSection.weapons.defender?.operator;
  if (defOp) {
    for (const sl of defOp.sightlines.filter((s) => s.bucket === "0-20s").slice(0, 24)) {
      if (pointToSegDist(siteCenter.cx, siteCenter.cy, sl.sx, sl.sy, sl.vx, sl.vy) <= 1500) {
        opExposureCount += 1;
      }
    }
  }

  const wr = siteCenter.winRate;
  if (
    defTraps.length >= 2 ||
    (defTraps.length >= 1 && opExposureCount >= 2) ||
    (wr < 0.45 && (defTraps.length >= 1 || opExposureCount >= 1))
  ) {
    const reasons: string[] = [];
    if (defTraps.length > 0) reasons.push(`${defTraps.length} TRAP${defTraps.length > 1 ? "S" : ""}`);
    if (opExposureCount > 0) reasons.push(`${opExposureCount} OP`);
    return {
      verdict: "killbox",
      defTraps,
      opExposureCount,
      label: `⚠ KILL-BOX (${reasons.join(" + ") || "LOW WR"})`,
    };
  }

  if (defTraps.length === 1 || opExposureCount >= 2 || wr < 0.5) {
    return {
      verdict: "contested",
      defTraps,
      opExposureCount,
      label: "⚖ CONTESTED LANE",
    };
  }

  return {
    verdict: "exploit",
    defTraps,
    opExposureCount,
    label: "✓ PRIME EXPLOIT",
  };
}
