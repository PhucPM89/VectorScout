import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { computeBo3VetoPlan } from "../seriesVeto";
import type { TeamDossier } from "../../types";

describe("VectorScout v4.0 Multi-Map Bo3 Series Veto Planner", () => {
  it("computes a grounded Bo3 Ban/Pick plan between real Cloud9 and G2 Esports dossiers", () => {
    const teamDir = path.resolve(__dirname, "../../../public/data/teams");
    const files = fs.readdirSync(teamDir).filter((f) => f.endsWith(".json"));
    const dossiers = files.map(
      (f) => JSON.parse(fs.readFileSync(path.join(teamDir, f), "utf-8")) as TeamDossier
    );
    const c9 = dossiers.find((d) => /^cloud9$/i.test(d.name)) ?? dossiers[0];
    const g2 = dossiers.find((d) => /g2 esports/i.test(d.name)) ?? dossiers[1];

    const plan = computeBo3VetoPlan(c9, g2);
    expect(plan.rows.length).toBeGreaterThanOrEqual(5);
    expect(plan.recommendedC9Ban).not.toBeNull();
    expect(plan.recommendedC9Pick).not.toBeNull();
    expect(plan.recommendedC9Ban!.map).not.toBe(plan.recommendedC9Pick!.map);
    // Rows sorted descending by edgePct
    for (let i = 1; i < plan.rows.length; i++) {
      expect(plan.rows[i - 1].edgePct).toBeGreaterThanOrEqual(plan.rows[i].edgePct);
    }
    // Exact 7-map SPNE backward induction evaluates 974 states and never underperforms greedy
    expect(plan.spneStatesEvaluated).toBe(974);
    expect(plan.spneLine.length).toBe(7);
    expect(plan.spneWinProbPct).toBeGreaterThanOrEqual(plan.greedyWinProbPct - 0.01);
  });

  it("Exact 7-map asymmetric side-choice Bo3 SPNE strictly beats Greedy on real VCT/GC rosters", () => {
    const teamDir = path.resolve(__dirname, "../../../public/data/teams");
    const files = fs.readdirSync(teamDir).filter((f) => f.endsWith(".json"));
    const dossiers = files.map(
      (f) => JSON.parse(fs.readFileSync(path.join(teamDir, f), "utf-8")) as TeamDossier
    );
    const c9 = dossiers.find((d) => /^cloud9$/i.test(d.name)) ?? dossiers[0];
    let strictWins = 0;
    for (const opp of dossiers) {
      if (opp.teamId === c9.teamId) continue;
      const plan = computeBo3VetoPlan(c9, opp);
      expect(plan.spneWinProbPct).toBeGreaterThanOrEqual(plan.greedyWinProbPct - 0.02);
      if (plan.spneLiftOverGreedyPct > 0) strictWins++;
    }
    expect(strictWins).toBeGreaterThan(0);
  });
});
