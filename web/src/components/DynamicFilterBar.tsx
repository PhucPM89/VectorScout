import React from "react";
import { Filter, Clock } from "lucide-react";
import type { TimeBucketFilter } from "../utils/dynamicFilter";

interface Props {
  players: string[];
  agents: string[];
  selectedPlayer: string;
  selectedAgent: string;
  timeWindow: TimeBucketFilter;
  onSelectPlayer: (p: string) => void;
  onSelectAgent: (a: string) => void;
  onSelectTimeWindow: (t: TimeBucketFilter) => void;
}

const WINDOWS: TimeBucketFilter[] = ["all", "0-20s", "20-40s", "40s+"];

export const DynamicFilterBar: React.FC<Props> = ({
  players,
  agents,
  selectedPlayer,
  selectedAgent,
  timeWindow,
  onSelectPlayer,
  onSelectAgent,
  onSelectTimeWindow,
}) => (
  <div className="rounded-lg bg-slate-900/75 border border-slate-800 p-2 space-y-1.5 text-[10.5px] font-mono">
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <span className="inline-flex items-center gap-1 text-slate-400 uppercase text-[9.5px] font-bold">
        <Filter className="w-3 h-3 text-sky-400" /> Dynamic Coach Filter
      </span>
      <div className="inline-flex items-center gap-1">
        <Clock className="w-3 h-3 text-amber-400" />
        {WINDOWS.map((w) => (
          <button
            key={w}
            onClick={() => onSelectTimeWindow(w)}
            className={`px-1.5 py-0.5 rounded text-[9.5px] uppercase transition ${
              timeWindow === w
                ? "bg-amber-400 text-slate-950 font-bold"
                : "bg-slate-800/80 text-slate-300 hover:text-white"
            }`}
          >
            {w}
          </button>
        ))}
      </div>
    </div>
    <div className="grid grid-cols-2 gap-1.5">
      <select
        aria-label="Filter by Player"
        value={selectedPlayer}
        onChange={(e) => onSelectPlayer(e.target.value)}
        className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200 text-[10.5px]"
      >
        <option value="ALL">All Players ({players.length})</option>
        {players.map((p) => (
          <option key={p} value={p}>
            Player: {p}
          </option>
        ))}
      </select>
      <select
        aria-label="Filter by Agent"
        value={selectedAgent}
        onChange={(e) => onSelectAgent(e.target.value)}
        className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200 text-[10.5px]"
      >
        <option value="ALL">All Agents ({agents.length})</option>
        {agents.map((a) => (
          <option key={a} value={a}>
            Agent: {a}
          </option>
        ))}
      </select>
    </div>
  </div>
);
