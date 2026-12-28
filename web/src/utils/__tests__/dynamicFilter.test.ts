import { describe, it, expect } from "vitest";
import { buildCoachTldr, extractFilterOptions, filterWeaponZoneTiming } from "../dynamicFilter";
import type { TeamMapSection, WeaponProfile } from "../../types";

const mockWeapon: WeaponProfile = {
  weapon: "operator",
  buyRounds: 12,
  totalRounds: 30,
  buyRate: 0.4,
  buyCI: [0.24, 0.58],
  winRateWith: 0.75,
  winRateWithout: 0.44,
  winRateDelta: 0.31,
  holders: [
    {
      player: "leaf",
      buyRounds: 10,
      kills: 8,
      earlyEvents: 8,
      midEvents: 1,
      lateEvents: 1,
      aggressiveEarlyPct: 0.8,
    },
  ],
  transferCount: 0,
  transfers: [],
  zoneTiming: [
    { zone: "A Main", "0-20s": 8, "20-40s": 1, "40s+": 1, total: 10 },
    { zone: "C Mound", "0-20s": 1, "20-40s": 3, "40s+": 0, total: 4 },
  ],
  sightlines: [
    { sx: 0, sy: 0, vx: 1, vy: 1, t: 8, bucket: "0-20s", player: "leaf", zone: "A Main", isKill: true },
    { sx: 0, sy: 0, vx: 1, vy: 1, t: 12, bucket: "0-20s", player: "leaf", zone: "A Main", isKill: false },
    { sx: 0, sy: 0, vx: 1, vy: 1, t: 28, bucket: "20-40s", player: "leaf", zone: "C Mound", isKill: true },
  ],
};

describe("VectorScout v7 — Dynamic Player/Agent/Time-Window Filter & Coach TL;DR", () => {
  it("computes exact 0-20s vs 20-40s sniper zone timing breakdowns for a specific player", () => {
    const rows = filterWeaponZoneTiming(mockWeapon, "leaf", "0-20s");
    expect(rows).toHaveLength(1);
    expect(rows[0].zone).toBe("A Main");
    expect(rows[0].earlyPct).toBe(100);
    expect(rows[0].sharePct).toBe(100);

    const allRows = filterWeaponZoneTiming(mockWeapon, "ALL", "all");
    expect(allRows[0].zone).toBe("A Main");
    expect(allRows[0].earlyPct).toBe(80);
    expect(allRows[0].midPct).toBe(10);
  });

  it("extracts players & agents and generates a 30-second Coach TL;DR brief", () => {
    const sec = {
      map: "lotus",
      games: 6,
      defRounds: 60,
      defWinRate: 0.52,
      defWinCI: [0.4, 0.64],
      atkRounds: 60,
      atkWinRate: 0.5,
      atkWinCI: [0.38, 0.62],
      patches: ["10.07"],
      events: ["VCT"],
      topAgents: ["Viper", "Sova"],
      utility: {
        defender: [
          {
            ability: "poison-cloud",
            displayName: "Poison Cloud",
            agent: "Viper",
            role: "Controller",
            category: "placeable",
            totalCasts: 30,
            clusters: [{ zone: "C Main", castCount: 18, roundsUsed: 18, totalRounds: 30, rate: 0.6, cx: 0, cy: 0 }],
          },
        ],
        attacker: [],
      },
      defensiveSetups: [],
      weapons: { defender: { operator: mockWeapon }, attacker: {} },
      callouts: [
        {
          id: "c1",
          tag: "TELL",
          severity: "high",
          headline: "Sova Recon A -> C Weak (67%)",
          evidence: "10/15 rds",
          counter: "Fast split C",
          focus: { layer: "setups" },
        },
      ],
    } as unknown as TeamMapSection;

    const opts = extractFilterOptions(sec, "defender");
    expect(opts.players).toContain("leaf");
    expect(opts.agents).toContain("Viper");

    const tldr = buildCoachTldr("G2 Esports", sec, "defender", "ALL");
    expect(tldr.trapBullet.headline).toContain("Poison Cloud @ C Main");
    expect(tldr.sniperBullet.headline).toContain("80% in 0–20s vs 10% in 20–40s");
    expect(tldr.counterBullet.headline).toContain("Sova Recon");
  });
});
