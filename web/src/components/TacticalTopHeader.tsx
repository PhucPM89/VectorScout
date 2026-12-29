import React, { useState } from "react";
import {
  ArrowLeftRight,
  Box,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  MoreHorizontal,
  Radar,
  Shield,
  Swords,
  Timer,
} from "lucide-react";
import type { TeamDossier, TeamMapSection, VectorScoutIndex } from "../types";
import type { WargameEvaluation } from "../utils/wargame";
import { exportVectorScoutCardPng } from "../utils/scoutCard";

export interface PresetScenarioItem {
  id: string;
  label: string;
  hint: string;
}

interface TacticalTopHeaderProps {
  index: VectorScoutIndex;
  mode: "opponent" | "self" | "matchup";
  teamId: string;
  attackerTeamId: string;
  filteredTeams: VectorScoutIndex["teams"];
  dossier: TeamDossier | null;
  attackerDossier: TeamDossier | null;
  mapName: string;
  mapSection: TeamMapSection | null;
  side: "defender" | "attacker";
  view3D: boolean;
  briefChapter: number;
  wargameEval: WargameEvaluation | null;
  presetScenarios: PresetScenarioItem[];
  activeScenarioId: string | null;
  cmdInput: string;
  cmdToast: string | null;
  onJumpToBacktest: () => void;
  onModeSwitch: (m: "opponent" | "self" | "matchup") => void;
  onSelectAttackerTeam: (id: string) => void;
  onSwapMatchupSides: () => void;
  onSelectTeam: (id: string) => void;
  onSelectMap: (m: string) => void;
  onSelectSide: (s: "defender" | "attacker") => void;
  onOpenTimeout: () => void;
  onToggleView3D: () => void;
  onExportBrief: () => void;
  onOpenVeto: () => void;
  onToggleAutoBrief: () => void;
  onOpenWorkflow: () => void;
  onApplyScenario: (id: string) => void;
  onCmdInputChange: (v: string) => void;
  onRunCommand: () => void;
  onDismissToast: () => void;
}

export const TacticalTopHeader: React.FC<TacticalTopHeaderProps> = ({
  index,
  mode,
  teamId,
  attackerTeamId,
  filteredTeams,
  dossier,
  attackerDossier,
  mapName,
  mapSection,
  side,
  view3D,
  briefChapter,
  wargameEval,
  presetScenarios,
  activeScenarioId,
  cmdInput,
  cmdToast,
  onJumpToBacktest,
  onModeSwitch,
  onSelectAttackerTeam,
  onSwapMatchupSides,
  onSelectTeam,
  onSelectMap,
  onSelectSide,
  onOpenTimeout,
  onToggleView3D,
  onExportBrief,
  onOpenVeto,
  onToggleAutoBrief,
  onOpenWorkflow,
  onApplyScenario,
  onCmdInputChange,
  onRunCommand,
  onDismissToast,
}) => {
  const [toolsOpen, setToolsOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-[#1E232B] bg-[#090B0E]/95 backdrop-blur">
      <div className="max-w-[1640px] mx-auto px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-[4px] bg-[#FF4655] flex items-center justify-center">
            <Radar className="w-4 h-4 text-white stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-sm font-black tracking-tight text-white uppercase">
                Vector<span className="text-[#FF4655]">Scout</span>
              </h1>
              {index.walkforward && (
                <button
                  onClick={onJumpToBacktest}
                  className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono text-[#9CA3AF] hover:text-white transition"
                  title="Out-of-sample verified on 783 unseen maps — click for full calibration curve"
                >
                  <CheckCircle2 className="w-3 h-3 text-[#10B981]" />
                  +{index.walkforward.weakSitePrediction.brierSkillScorePct}% BSS ·{" "}
                  {(index.walkforward.weakSitePrediction.expectedCalibrationError * 100).toFixed(1)}% ECE
                </button>
              )}
            </div>
            <div className="text-[10.5px] font-mono text-[#6B7280]">
              {index.corpus.seriesCount} GRID series · {index.corpus.gamesCount} maps ·{" "}
              {(index.corpus.roundsCount / 1000).toFixed(1)}k rds
            </div>
          </div>
        </div>

        <div className="flex items-center bg-[#111419] border border-[#1E232B] rounded-md p-0.5">
          <button
            onClick={() => onModeSwitch("opponent")}
            className={`px-2.5 py-1 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
              mode === "opponent" ? "bg-[#FF4655] text-white" : "text-[#9CA3AF] hover:text-white"
            }`}
          >
            <Eye className="w-3.5 h-3.5" /> Scout Opp
          </button>
          <button
            onClick={() => onModeSwitch("self")}
            className={`px-2.5 py-1 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
              mode === "self" ? "bg-[#E5E7EB] text-[#090B0E]" : "text-[#9CA3AF] hover:text-white"
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> C9 Self-Scout
          </button>
          <button
            onClick={() => onModeSwitch("matchup")}
            className={`px-2.5 py-1 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
              mode === "matchup" ? "bg-[#E5E7EB] text-[#090B0E]" : "text-[#9CA3AF] hover:text-white"
            }`}
          >
            <Swords className="w-3.5 h-3.5" /> H2H
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === "matchup" && (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-mono text-[#FF4655] font-bold">ATK</span>
              <select
                id="attacker-selector"
                name="attackerTeamId"
                value={attackerTeamId}
                onChange={(e) => onSelectAttackerTeam(e.target.value)}
                aria-label="Select Attacking Team"
                className="bg-[#111419] border border-[#262C36] rounded-md px-2.5 py-1 text-xs font-semibold text-white focus:outline-none"
              >
                {index.teams.map((t) => (
                  <option key={t.teamId} value={t.teamId} className="bg-[#111419]">
                    {t.name} ({t.games}g)
                  </option>
                ))}
              </select>
              <button
                onClick={onSwapMatchupSides}
                className="p-1.5 rounded-md bg-[#111419] border border-[#262C36] hover:border-[#4B5563] text-[#9CA3AF] hover:text-white transition"
                title="Swap ATK / DEF Teams"
                aria-label="Swap Attack and Defense Teams"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-mono text-[#9CA3AF] font-bold">DEF</span>
            </div>
          )}

          <select
            id="team-selector"
            name="teamId"
            value={teamId}
            onChange={(e) => onSelectTeam(e.target.value)}
            aria-label="Select Team"
            className="bg-[#111419] border border-[#262C36] hover:border-[#4B5563] rounded-md px-2.5 py-1 text-xs font-semibold text-white focus:outline-none"
          >
            {(mode === "matchup" ? index.teams : filteredTeams).map((t) => (
              <option key={t.teamId} value={t.teamId} className="bg-[#111419]">
                {t.name} ({t.circuit} · {t.games}g)
              </option>
            ))}
          </select>

          <select
            id="map-selector"
            name="mapName"
            value={mapName}
            onChange={(e) => onSelectMap(e.target.value)}
            aria-label="Select Map"
            className="bg-[#111419] border border-[#262C36] hover:border-[#4B5563] rounded-md px-2.5 py-1 text-xs font-semibold text-white uppercase focus:outline-none"
          >
            {dossier &&
              Object.entries(dossier.maps)
                .sort((a, b) => b[1].defRounds + b[1].atkRounds - (a[1].defRounds + a[1].atkRounds))
                .map(([m, sec]) => (
                  <option key={m} value={m} className="bg-[#111419]">
                    {m.toUpperCase()} ({sec.games}g)
                  </option>
                ))}
          </select>

          {mode !== "matchup" && (
            <div className="flex items-center bg-[#111419] border border-[#1E232B] rounded-md p-0.5">
              <button
                onClick={() => onSelectSide("defender")}
                className={`px-2 py-1 rounded text-xs font-semibold transition ${
                  side === "defender" ? "bg-[#E5E7EB] text-[#090B0E]" : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                DEF
              </button>
              <button
                onClick={() => onSelectSide("attacker")}
                className={`px-2 py-1 rounded text-xs font-semibold transition ${
                  side === "attacker" ? "bg-[#FF4655] text-white" : "text-[#9CA3AF] hover:text-white"
                }`}
              >
                ATK
              </button>
            </div>
          )}

          <button
            onClick={onOpenTimeout}
            disabled={!mapSection}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#FF4655] hover:bg-[#E13B49] text-white text-xs font-bold transition disabled:opacity-40"
            title="Open 60-Second Live Stage Timeout Call-Card + Voice IGL Script"
          >
            <Timer className="w-3.5 h-3.5" /> 60s Timeout
          </button>

          <button
            onClick={onOpenVeto}
            disabled={!dossier || !attackerDossier}
            className="px-2.5 py-1 rounded-md bg-[#00AEFF]/15 hover:bg-[#00AEFF]/25 border border-[#00AEFF]/50 text-[11px] font-mono font-bold text-[#7AD6FF] hover:text-white transition disabled:opacity-40"
            title="Open Exact 7-Map Asymmetric Bo3 Series Veto SPNE (Cloud9 vs Opponent)"
          >
            Bo3 Veto
          </button>

          <button
            onClick={onToggleView3D}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold transition ${
              view3D
                ? "bg-[#E5E7EB] border-[#E5E7EB] text-[#090B0E]"
                : "bg-[#111419] hover:border-[#4B5563] border-[#262C36] text-[#E5E7EB]"
            }`}
            title="Switch between 2D Tactical Minimap and 3D Extruded Hologram War-Table"
          >
            <Box className="w-3.5 h-3.5" /> {view3D ? "2D Map" : "3D Table"}
          </button>

          <div className="relative">
            <button
              onClick={() => setToolsOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-mono font-semibold transition ${
                toolsOpen || briefChapter > 0
                  ? "bg-[#10B981]/20 border-[#10B981] text-[#6EE7B7]"
                  : "bg-[#111419] hover:border-[#4B5563] border-[#262C36] text-[#9CA3AF] hover:text-white"
              }`}
              title="Coach Exports, Auto-Brief Director & JetBrains MCP Inspector"
            >
              <MoreHorizontal className="w-3.5 h-3.5" /> {briefChapter > 0 ? `Ch ${briefChapter}/4` : "Tools"}
            </button>
            {toolsOpen && (
              <div className="absolute right-0 mt-1.5 w-52 rounded-lg bg-[#0D1017] border border-[#262C36] shadow-2xl p-1.5 flex flex-col gap-1 z-50">
                <button
                  onClick={() => {
                    onToggleAutoBrief();
                    setToolsOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-xs font-mono text-[#10B981] hover:bg-white/5 flex items-center justify-between"
                >
                  <span>{briefChapter > 0 ? "■ Stop Auto-Brief" : "▶ 4-Ch Auto-Brief"}</span>
                </button>
                <button
                  onClick={() => {
                    if (dossier && mapSection) exportVectorScoutCardPng(dossier, mapSection, wargameEval);
                    setToolsOpen(false);
                  }}
                  disabled={!mapSection}
                  className="w-full text-left px-2.5 py-1.5 rounded text-xs font-mono text-white/85 hover:bg-white/5 disabled:opacity-40"
                >
                  Export Stage Card (.PNG)
                </button>
                <button
                  onClick={() => {
                    onExportBrief();
                    setToolsOpen(false);
                  }}
                  disabled={!mapSection}
                  className="w-full text-left px-2.5 py-1.5 rounded text-xs font-mono text-white/80 hover:bg-white/5 disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3 h-3" /> Export Brief (.md)
                </button>
                <button
                  onClick={() => {
                    onOpenWorkflow();
                    setToolsOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-xs font-mono text-[#9CA3AF] hover:text-white hover:bg-white/5 inline-flex items-center gap-1.5 border-t border-white/10 pt-1.5 mt-0.5"
                >
                  <Cpu className="w-3 h-3" /> JetBrains MCP & Gate
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MINIMAL SCENARIO RIBBON */}
      <div className="border-t border-[#171B22] bg-[#0D1015]">
        <div className="max-w-[1640px] mx-auto px-5 py-1.5 flex items-center gap-2 overflow-x-auto">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#6B7280] shrink-0">
            Presets
          </span>
          {presetScenarios.slice(0, 3).map((sc) => (
            <button
              key={sc.id}
              onClick={() => onApplyScenario(sc.id)}
              title={sc.hint}
              className={`px-2.5 py-0.5 rounded text-[11px] font-mono whitespace-nowrap border transition ${
                activeScenarioId === sc.id
                  ? "bg-[#E5E7EB] border-[#E5E7EB] text-[#090B0E] font-bold"
                  : "bg-transparent border-[#1F242D] text-[#9CA3AF] hover:border-[#3B4252] hover:text-white"
              }`}
            >
              {sc.label}
            </button>
          ))}
          <select
            aria-label="More scouting scenarios"
            value={presetScenarios.slice(3).some((sc) => sc.id === activeScenarioId) ? (activeScenarioId ?? "") : ""}
            onChange={(e) => {
              if (e.target.value) onApplyScenario(e.target.value);
            }}
            className="px-2 py-0.5 rounded bg-[#080A0F] border border-[#262C36] text-[11px] font-mono text-[#9CA3AF] hover:text-white outline-none"
          >
            <option value="">More Scenarios ▾</option>
            {presetScenarios.slice(3).map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.label}
              </option>
            ))}
          </select>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRunCommand();
            }}
            className="ml-auto flex items-center gap-1.5 shrink-0"
          >
            <input
              value={cmdInput}
              onChange={(e) => onCmdInputChange(e.target.value)}
              placeholder="Command Desk (e.g. Bo3 veto vs G2 · Walk-forward proof · Counter Lotus)"
              className="w-64 lg:w-80 bg-[#080A0F] border border-[#262C36] focus:border-[#FF4655] rounded px-2.5 py-0.5 text-[11px] font-mono text-white placeholder-white/35 outline-none"
            />
            <button
              type="submit"
              className="px-2.5 py-0.5 rounded bg-[#FF4655] hover:bg-[#E13B49] text-white text-[10.5px] font-mono font-bold transition"
            >
              Run
            </button>
          </form>
        </div>
        {cmdToast && (
          <div className="max-w-[1640px] mx-auto px-5 pb-1.5 flex items-center justify-between gap-2 text-[10.5px] font-mono text-[#10B981]">
            <span className="truncate">⚡ COMPILER: {cmdToast}</span>
            <button onClick={onDismissToast} className="text-white/45 hover:text-white shrink-0">
              ×
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
