import type { TeamMapSection, WeaponProfile } from "../types";

export type TimeBucketFilter = "all" | "0-20s" | "20-40s" | "40s+";

export interface CoachTldrBrief {
  trapBullet: { headline: string; evidence: string; zone: string };
  sniperBullet: { headline: string; evidence: string; weapon: string };
  counterBullet: { headline: string; evidence: string };
}

export interface DynamicFilterOptions {
  players: string[];
  agents: string[];
}

export interface FilteredZoneTimingRow {
  zone: string;
  count: number;
  sharePct: number;
  earlyPct: number;
  midPct: number;
  latePct: number;
  total: number;
}

/**
 * Extracts available Player and Agent filter options directly from a TeamMapSection.
 */
export function extractFilterOptions(
  mapSection: TeamMapSection,
  side: "defender" | "attacker"
): DynamicFilterOptions {
  const playerSet = new Set<string>();
  const agentSet = new Set<string>(mapSection.topAgents ?? []);

  const sideWeapons = mapSection.weapons?.[side] ?? {};
  for (const wp of Object.values(sideWeapons)) {
    for (const h of wp.holders ?? []) {
      if (h.player) playerSet.add(h.player);
    }
    for (const sl of wp.sightlines ?? []) {
      if (sl.player) playerSet.add(sl.player);
    }
  }

  for (const u of mapSection.utility?.[side] ?? []) {
    if (u.agent) agentSet.add(u.agent);
  }

  return {
    players: Array.from(playerSet).sort(),
    agents: Array.from(agentSet).sort(),
  };
}

/**
 * Computes time-windowed zone positioning for Operator/Odin/Outlaw, optionally scoped to one player.
 * Directly answers coach questions like: "Player X holds Zone D 80% in 0-20s vs 10% in 20-40s".
 */
export function filterWeaponZoneTiming(
  wp: WeaponProfile | undefined,
  playerFilter: string,
  timeWindow: TimeBucketFilter
): FilteredZoneTimingRow[] {
  if (!wp) return [];

  if (playerFilter !== "ALL") {
    const byZone = new Map<string, { e: number; m: number; l: number }>();
    for (const sl of wp.sightlines ?? []) {
      if (sl.player !== playerFilter) continue;
      const z = sl.zone || "Unknown";
      const cur = byZone.get(z) ?? { e: 0, m: 0, l: 0 };
      if (sl.bucket === "0-20s" || sl.t <= 20) cur.e += 1;
      else if (sl.bucket === "20-40s" || sl.t <= 40) cur.m += 1;
      else cur.l += 1;
      byZone.set(z, cur);
    }
    const rows = Array.from(byZone.entries()).map(([zone, c]) => {
      const total = c.e + c.m + c.l;
      const count =
        timeWindow === "0-20s" ? c.e : timeWindow === "20-40s" ? c.m : timeWindow === "40s+" ? c.l : total;
      return {
        zone,
        count,
        sharePct: 0,
        earlyPct: total > 0 ? Math.round((c.e / total) * 100) : 0,
        midPct: total > 0 ? Math.round((c.m / total) * 100) : 0,
        latePct: total > 0 ? Math.round((c.l / total) * 100) : 0,
        total,
      };
    });
    const denom = rows.reduce((acc, r) => acc + r.count, 0) || 1;
    return rows
      .filter((r) => r.count > 0)
      .map((r) => ({ ...r, sharePct: Math.round((r.count / denom) * 100) }))
      .sort((a, b) => b.count - a.count);
  }

  const rows = (wp.zoneTiming ?? []).map((zt) => {
    const e = zt["0-20s"] ?? 0;
    const m = zt["20-40s"] ?? 0;
    const l = zt["40s+"] ?? 0;
    const total = Math.max(1, zt.total || e + m + l);
    const count =
      timeWindow === "0-20s" ? e : timeWindow === "20-40s" ? m : timeWindow === "40s+" ? l : total;
    return {
      zone: zt.zone,
      count,
      sharePct: 0,
      earlyPct: Math.round((e / total) * 100),
      midPct: Math.round((m / total) * 100),
      latePct: Math.round((l / total) * 100),
      total,
    };
  });
  const denom = rows.reduce((acc, r) => acc + r.count, 0) || 1;
  return rows
    .filter((r) => r.count > 0)
    .map((r) => ({ ...r, sharePct: Math.round((r.count / denom) * 100) }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Generates a 30-second coach-ready TL;DR card (1 Trap, 1 Op/Odin Timing Window, 1 Top Counter-Call)
 * grounded strictly in empirical GRID counts.
 */
export function buildCoachTldr(
  teamName: string,
  mapSection: TeamMapSection,
  side: "defender" | "attacker",
  agentFilter = "ALL"
): CoachTldrBrief {
  const utils = (mapSection.utility?.[side] ?? []).filter(
    (u) => agentFilter === "ALL" || u.agent === agentFilter
  );
  const placeable = utils.find((u) => u.category === "placeable") ?? utils[0];
  const topCluster = placeable?.clusters?.[0];

  const trapBullet =
    placeable && topCluster
      ? {
          headline: `${placeable.agent} ${placeable.displayName} @ ${topCluster.zone} (${Math.round((topCluster.rate ?? 0) * 100)}%)`,
          evidence: `${topCluster.roundsUsed}/${topCluster.totalRounds} rds (${topCluster.castCount} casts) · ${mapSection.games} maps`,
          zone: topCluster.zone,
        }
      : {
          headline: `No concentrated ${agentFilter !== "ALL" ? agentFilter + " " : ""}utility cluster on ${side}`,
          evidence: `${mapSection.games} maps archived`,
          zone: "Map-wide",
        };

  const op = mapSection.weapons?.[side]?.operator ?? mapSection.weapons?.[side]?.odin ?? mapSection.weapons?.[side]?.outlaw;
  const topHolder = op?.holders?.[0];
  const topZt = op?.zoneTiming?.[0];
  const sniperBullet =
    op && topHolder && topZt
      ? {
          headline: `${topHolder.player} (${op.weapon.toUpperCase()}) @ ${topZt.zone}: ${Math.round(((topZt["0-20s"] ?? 0) / Math.max(1, topZt.total)) * 100)}% in 0–20s vs ${Math.round(((topZt["20-40s"] ?? 0) / Math.max(1, topZt.total)) * 100)}% in 20–40s`,
          evidence: `Bought ${Math.round(op.buyRate * 100)}% (${op.buyRounds}/${op.totalRounds} rds) · WR ${Math.round(op.winRateWith * 100)}%`,
          weapon: op.weapon,
        }
      : {
          headline: `Low ${teamName} sniper/Odin presence on ${mapSection.map} (${side})`,
          evidence: `Rifle-dominant economy across ${mapSection.games} maps`,
          weapon: "operator",
        };

  const topCall = mapSection.callouts?.[0];
  const counterBullet = topCall
    ? {
        headline: topCall.headline,
        evidence: `${topCall.evidence} · Action: ${topCall.counter}`,
      }
    : {
        headline: `Default balanced read vs ${teamName} on ${mapSection.map}`,
        evidence: `${mapSection.games} maps · ${mapSection.defRounds} DEF / ${mapSection.atkRounds} ATK rds`,
      };

  return { trapBullet, sniperBullet, counterBullet };
}
