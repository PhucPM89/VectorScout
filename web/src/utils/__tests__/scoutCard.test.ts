import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildStageScoutCardModel } from "../scoutCard";
import type { TeamDossier } from "../../types";

describe("VectorScout v3.0 Stage Coaching Call-Sheet Builder", () => {
  it("builds an empirical stage scout card from real G2 Lotus telemetry with Walk-Forward stamp", () => {
    const teamDir = path.resolve(__dirname, "../../../public/data/teams");
    const files = fs.readdirSync(teamDir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);

    const g2File = files.find((f) => {
      const d = JSON.parse(fs.readFileSync(path.join(teamDir, f), "utf-8")) as TeamDossier;
      return /g2/i.test(d.name) && Boolean(d.maps?.lotus);
    }) ?? files[0];

    const dossier = JSON.parse(fs.readFileSync(path.join(teamDir, g2File), "utf-8")) as TeamDossier;
    const mapKey = dossier.maps.lotus ? "lotus" : Object.keys(dossier.maps)[0];
    const card = buildStageScoutCardModel(dossier, dossier.maps[mapKey], null);

    expect(card.teamName).toBe(dossier.name);
    expect(card.walkForwardStamp).toContain("783 UNSEEN MAPS");
    expect(card.walkForwardStamp).toContain("ECE 1.7%");
    expect(card.exploits.length).toBeGreaterThan(0);
    expect(card.defRounds).toBeGreaterThan(0);
  });
});
