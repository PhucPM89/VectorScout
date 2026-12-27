import React from "react";
import { Pause, Play, RotateCcw, X, Radio, GitFork } from "lucide-react";
import type { MiniReplay } from "../types";
import type { ForkInterventionKind, ParallelRealityForkResult } from "../utils/timelineFork";

interface Props {
  replay: MiniReplay;
  replayTime: number;
  isPlaying: boolean;
  speed: number;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onSpeedChange: (s: number) => void;
  onClose: () => void;
  isRealProReplay?: boolean;
  activeFork?: ParallelRealityForkResult | null;
  onForkReality?: (kind: ForkInterventionKind) => void;
  onExitFork?: () => void;
}

function formatWinType(wt: string): string {
  if (!wt) return "Round";
  return wt
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (s) => s.toUpperCase())
    .trim();
}

export const ReplayDrawer: React.FC<Props> = ({
  replay,
  replayTime,
  isPlaying,
  speed,
  onTogglePlay,
  onSeek,
  onSpeedChange,
  onClose,
  isRealProReplay = false,
  activeFork = null,
  onForkReality,
  onExitFork,
}) => {
  const maxT = 25.0;
  const activeEvents = [
    ...replay.casts
      .filter((c) => c.t <= replayTime)
      .slice(-4)
      .map((c) => ({ t: c.t, text: `${c.ab.replace(/-/g, " ")} (${c.side})`, kind: "cast" })),
    ...replay.kills
      .filter((k) => k.t <= replayTime)
      .map((k) => ({ t: k.t, text: `KILL via ${k.weapon || "ability"}`, kind: "kill" })),
  ]
    .sort((a, b) => b.t - a.t)
    .slice(0, 3);

  return (
    <div className="mt-2.5 max-w-[660px] w-full mx-auto rounded-xl border border-sky-500/40 bg-slate-950/95 backdrop-blur-md p-3 shadow-xl">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-semibold shrink-0">
            <Radio className="w-3 h-3 animate-pulse" />
            2D PROOF REPLAY
          </span>
          <span className="text-xs font-semibold text-slate-100 truncate">
            vs {replay.opponent} · R{replay.roundNum} ({replay.score})
          </span>
          <span
            className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
              replay.won
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
            }`}
          >
            {replay.won ? "WON" : "LOST"} · {formatWinType(replay.winType)}
          </span>
          <span className="text-[10.5px] font-mono text-slate-400">
            · #{replay.seriesId} · P{replay.patch}
          </span>
        </div>
        <button
          onClick={onClose}
          className="shrink-0 p-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white transition"
          title="Exit Mini-Replay"
          aria-label="Exit Mini-Replay"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Transport Controls */}
      <div className="flex items-center gap-3">
        <button
          onClick={onTogglePlay}
          className="flex items-center justify-center w-8 h-8 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 transition"
          title={isPlaying ? "Pause" : "Play"}
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>
        <button
          onClick={() => onSeek(0)}
          className="flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
          title="Restart 0.0s"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <input
          type="range"
          min={0}
          max={maxT}
          step={0.1}
          value={replayTime}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          className="flex-1 accent-sky-400 cursor-pointer"
        />

        <span className="font-mono text-xs text-sky-300 w-14 text-right">
          {replayTime.toFixed(1)}s
        </span>

        <button
          onClick={() => onSpeedChange(speed === 1 ? 2 : 1)}
          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-200"
        >
          {speed}x
        </button>
      </div>

      {/* Synchronized Telemetry Ticker */}
      {activeEvents.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {activeEvents.map((ev, i) => (
            <span
              key={i}
              className={`px-2 py-0.5 rounded text-[10.5px] font-mono ${
                ev.kind === "kill"
                  ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                  : "bg-slate-800/90 text-slate-300 border border-slate-700/80"
              }`}
            >
              t={ev.t.toFixed(1)}s · {ev.text}
            </span>
          ))}
        </div>
      )}

      {/* VectorScout v12: PARALLEL REALITY FORK DIRECTLY ON REAL GRID PRO REPLAYS! */}
      {(isRealProReplay || activeFork) && onForkReality && (
        <div className="mt-2.5 pt-2.5 border-t border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-mono font-bold text-[#10B981]">
              <GitFork className="w-3.5 h-3.5" />
              {activeFork
                ? `PARALLEL TIMELINE FORKED @ t=${activeFork.forkSec}s`
                : `FORK REAL PRO ROUND @ t=${Math.max(1, Math.min(16, Math.round(replayTime)))}s`}
            </span>
            <div className="flex items-center gap-1.5">
              {(
                [
                  ["smoke_kill_angle", "Smoke Kill LOS"],
                  ["site_pivot_call", "IGL Site Pivot"],
                  ["flash_trade_swing", "Flash Swing"],
                ] as const
              ).map(([kind, lbl]) => (
                <button
                  key={kind}
                  onClick={() => onForkReality(kind)}
                  className={`px-2 py-1 rounded text-[10px] font-mono font-bold transition ${
                    activeFork?.intervention === kind
                      ? "bg-[#10B981] text-[#080A0F]"
                      : "bg-white/[0.06] hover:bg-white/[0.14] text-white/85"
                  }`}
                >
                  ⚡ {lbl}
                </button>
              ))}
              {activeFork && onExitFork && (
                <button
                  onClick={onExitFork}
                  className="px-2 py-1 rounded text-[10px] font-mono text-white/55 hover:text-white border border-white/15"
                >
                  Real GRID
                </button>
              )}
            </div>
          </div>

          {activeFork && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#10B981]/10 border-l-2 border-[#10B981] text-[10.5px] font-mono">
              <span className="text-white/80 truncate">{activeFork.originalKillSummary}</span>
              <span className="text-[#10B981] font-bold shrink-0">
                Fork ATK Win {Math.round(activeFork.forkedAttackerWinRate * 100)}% · Victim Surv{" "}
                {Math.round(activeFork.forkedSurvivalRate * 100)}%
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
