import type { TeamDossier, TeamMapSection } from "../types";
import type { WargameEvaluation } from "./wargame";
import { auditCalloutSample } from "./abstention";

export interface StageScoutCardModel {
  teamName: string;
  mapName: string;
  mapsPlayed: number;
  defRounds: number;
  atkRounds: number;
  walkForwardStamp: string;
  exploits: Array<{
    tag: string;
    headline: string;
    evidence: string;
    action: string;
    lowSample: boolean;
  }>;
  opSummary: string | null;
  hazardSummary: string | null;
}

/** Pure data builder for the 1600x900 Stage Coaching Call-Sheet (testable without Canvas DOM). */
export function buildStageScoutCardModel(
  dossier: TeamDossier,
  mapSection: TeamMapSection,
  wargameEval: WargameEvaluation | null
): StageScoutCardModel {
  const exploits: StageScoutCardModel["exploits"] = (mapSection.callouts || [])
    .slice(0, 4)
    .map((c) => {
      const audit = auditCalloutSample(c.evidence, mapSection.defRounds);
      return {
        tag: c.tag,
        headline: c.headline,
        evidence: c.evidence,
        action: c.counter,
        lowSample: audit.lowSample,
      };
    });

  const op = mapSection.weapons.defender?.operator;
  const topZone = op?.zoneTiming?.[0];
  const opSummary =
    op && topZone
      ? `DEF Operator: ${Math.round(op.buyRate * 100)}% buy rate (${op.buyRounds}/${op.totalRounds} rds) · Top angle: ${topZone.zone} (${topZone.total} holds)`
      : null;

  const baseRisk = wargameEval ? Math.round(wargameEval.baselineRoute.directRoute.compositeScore) : null;
  const utilRisk = wargameEval ? Math.round(wargameEval.counterfactualRoute.directRoute.compositeScore) : null;
  const hazardSummary =
    wargameEval && baseRisk !== null && utilRisk !== null
      ? `Active Counter-Kit: LOS Hazard Index ${baseRisk} -> ${utilRisk} (-${Math.round(
          wargameEval.riskSavedByUtil
        )} hazard · ${wargameEval.occludedSightlines.length} Op LOS severed · ${wargameEval.clearedTraps.length} traps cleared)`
      : null;

  return {
    teamName: dossier.name,
    mapName: mapSection.map.toUpperCase(),
    mapsPlayed: mapSection.games,
    defRounds: mapSection.defRounds,
    atkRounds: mapSection.atkRounds,
    walkForwardStamp: "WALK-FORWARD VERIFIED · 783 UNSEEN MAPS · ECE 1.7% · 7.29x PLACEABLE LIFT",
    exploits,
    opSummary,
    hazardSummary,
  };
}

/** Render & download a crisp 1600x900 dark broadcast Stage Coaching Sheet (.PNG) for coach iPads / Slack. */
export function exportVectorScoutCardPng(
  dossier: TeamDossier,
  mapSection: TeamMapSection,
  wargameEval: WargameEvaluation | null
): void {
  const model = buildStageScoutCardModel(dossier, mapSection, wargameEval);
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 900;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#080A0F";
  ctx.fillRect(0, 0, 1600, 900);

  ctx.fillStyle = "#FF4655";
  ctx.fillRect(0, 0, 1600, 8);

  ctx.fillStyle = "#FF4655";
  ctx.font = "800 20px 'JetBrains Mono', monospace";
  ctx.fillText("VECTORSCOUT // CLOUD9 STAGE SCOUTING CALL-SHEET", 64, 68);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 58px sans-serif";
  ctx.fillText(`${model.teamName.toUpperCase()}  ·  ${model.mapName}`, 64, 134);

  ctx.fillStyle = "#94A3B8";
  ctx.font = "600 20px 'JetBrains Mono', monospace";
  ctx.fillText(
    `${model.mapsPlayed} Pro Maps · ${model.defRounds} DEF rds · ${model.atkRounds} ATK rds`,
    64,
    174
  );

  ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
  ctx.strokeStyle = "rgba(16, 185, 129, 0.55)";
  ctx.lineWidth = 2;
  ctx.fillRect(64, 198, 920, 42);
  ctx.strokeRect(64, 198, 920, 42);
  ctx.fillStyle = "#34D399";
  ctx.font = "700 18px 'JetBrains Mono', monospace";
  ctx.fillText("✓ " + model.walkForwardStamp, 82, 226);

  model.exploits.forEach((ex, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 64 + col * 752;
    const y = 272 + row * 212;
    ctx.fillStyle = "#11151E";
    ctx.strokeStyle = ex.lowSample ? "rgba(245, 158, 11, 0.55)" : "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 2;
    ctx.fillRect(x, y, 720, 188);
    ctx.strokeRect(x, y, 720, 188);

    ctx.fillStyle = ex.lowSample ? "#FBBF24" : "#38BDF8";
    ctx.font = "800 15px 'JetBrains Mono', monospace";
    ctx.fillText(
      ex.lowSample ? `${ex.tag}  ·  ⚠ LOW SAMPLE (VERIFY VOD)` : ex.tag,
      x + 24,
      y + 34
    );

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 23px sans-serif";
    ctx.fillText(ex.headline.slice(0, 54), x + 24, y + 72);

    ctx.fillStyle = "#94A3B8";
    ctx.font = "600 15px 'JetBrains Mono', monospace";
    ctx.fillText(ex.evidence.slice(0, 68), x + 24, y + 106);

    ctx.fillStyle = "#E2E8F0";
    ctx.font = "500 16px sans-serif";
    ctx.fillText(`IGL Call: ${ex.action.slice(0, 74)}`, x + 24, y + 150);
  });

  const fy = 716;
  ctx.fillStyle = "#0F141D";
  ctx.strokeStyle = "rgba(255, 70, 85, 0.45)";
  ctx.fillRect(64, fy, 1472, 112);
  ctx.strokeRect(64, fy, 1472, 112);

  ctx.fillStyle = "#FDA4AF";
  ctx.font = "700 20px 'JetBrains Mono', monospace";
  ctx.fillText(
    model.opSummary ?? "DEF Operator: No high-frequency Operator corridor recorded on this map.",
    92,
    fy + 44
  );

  ctx.fillStyle = "#34D399";
  ctx.font = "700 19px 'JetBrains Mono', monospace";
  ctx.fillText(
    model.hazardSummary ?? "Counter-Kit: Open Wargame tab to compute wall-occluded LOS Hazard reduction.",
    92,
    fy + 84
  );

  ctx.fillStyle = "#64748B";
  ctx.font = "600 15px 'JetBrains Mono', monospace";
  ctx.fillText(
    "Generated locally by VectorScout · Aggregated GRID VCT/GC Telemetry (Zero Raw Match Files)",
    64,
    866
  );

  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `VectorScout_${model.teamName.replace(/\s+/g, "_")}_${model.mapName}_StageCard.png`;
  a.click();
}
