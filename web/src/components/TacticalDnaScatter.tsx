import React from "react";
import type { TeamIndexEntry } from "../types";
import type { TacticalDnaTwin } from "../utils/tacticalDna";

interface Props {
  activeTeamId: string;
  allTeams: TeamIndexEntry[];
  twins: TacticalDnaTwin[];
  onSelectTeam?: (teamId: string) => void;
}

/**
 * Interactive 2D PCA Behavioral Tactical Landscape plotting all 42 VCT Tier-1 (Cyan)
 * and Game Changers (Amber) teams in real 8-dimensional playstyle space.
 */
export const TacticalDnaScatter: React.FC<Props> = ({
  activeTeamId,
  allTeams,
  twins,
  onSelectTeam,
}) => {
  const pts = allTeams.filter((t) => Array.isArray(t.pca2d) && t.pca2d.length === 2);
  if (pts.length === 0) return null;

  const W = 360;
  const H = 138;
  const pad = 18;
  const toX = (nx: number) => pad + ((nx + 1) / 2) * (W - pad * 2);
  const toY = (ny: number) => H - pad - ((ny + 1) / 2) * (H - pad * 2);

  const active = pts.find((t) => t.teamId === activeTeamId);
  const twinIds = new Set(twins.map((tw) => tw.teamId));

  return (
    <div className="rounded bg-slate-950/90 border border-slate-800 p-2 space-y-1">
      <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
        <span>2D PCA BEHAVIORAL LANDSCAPE (8D DNA · 42 TEAMS)</span>
        <span className="flex items-center gap-2">
          <span className="text-sky-300">● VCT</span>
          <span className="text-amber-300">● GC</span>
          <span className="text-emerald-300">◎ Twin</span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[126px]">
        {/* Axes */}
        <line x1={pad} y1={H / 2} x2={W - pad} y2={H / 2} stroke="rgba(148,163,184,0.16)" strokeDasharray="3 3" />
        <line x1={W / 2} y1={pad} x2={W / 2} y2={H - pad} stroke="rgba(148,163,184,0.16)" strokeDasharray="3 3" />

        {/* Twin connecting vectors */}
        {active?.pca2d &&
          pts
            .filter((t) => twinIds.has(t.teamId) && t.pca2d)
            .map((tw) => (
              <line
                key={`link-${tw.teamId}`}
                x1={toX(active.pca2d![0])}
                y1={toY(active.pca2d![1])}
                x2={toX(tw.pca2d![0])}
                y2={toY(tw.pca2d![1])}
                stroke="rgba(52, 211, 153, 0.65)"
                strokeWidth={1.3}
                strokeDasharray="3 2"
              />
            ))}

        {/* 42 Team Nodes */}
        {pts.map((t) => {
          const cx = toX(t.pca2d![0]);
          const cy = toY(t.pca2d![1]);
          const isAct = t.teamId === activeTeamId;
          const isTwin = twinIds.has(t.teamId);
          const fill = isAct ? "#FF4655" : t.circuit === "VCT Tier 1" ? "#38BDF8" : "#FBBF24";
          return (
            <g
              key={t.teamId}
              className="cursor-pointer"
              onClick={() => onSelectTeam?.(t.teamId)}
            >
              <title>{`${t.name} (${t.circuit} · ${t.games}g)`}</title>
              {isAct && <circle cx={cx} cy={cy} r={8.5} fill="none" stroke="#FF4655" strokeWidth={1.6} opacity={0.85} />}
              {isTwin && <circle cx={cx} cy={cy} r={6.5} fill="none" stroke="#34D399" strokeWidth={1.4} />}
              <circle cx={cx} cy={cy} r={isAct ? 4.4 : isTwin ? 3.8 : 2.6} fill={fill} opacity={isAct || isTwin ? 1 : 0.72} />
              {(isAct || isTwin) && (
                <text
                  x={cx + 7}
                  y={cy + 3}
                  fill={isAct ? "#FFFFFF" : "#A7F3D0"}
                  fontSize="8.5"
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  {t.name.slice(0, 12)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
