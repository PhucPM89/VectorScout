import React, { useEffect, useMemo, useState } from "react";
import {
  Crosshair,
  Eye,
  Layers,
  Radar,
  Shield,
  Swords,
  PlayCircle,
  Clock,
  Activity,
} from "lucide-react";
import type {
  ActiveLayer,
  CoachCallout,
  MapData,
  TeamDossier,
  TimeFilter,
  VectorScoutIndex,
} from "./types";
import { TacticalMapCanvas } from "./components/TacticalMapCanvas";
import { ReplayDrawer } from "./components/ReplayDrawer";
import { EvidencePanel } from "./components/EvidencePanel";

export default function App() {
  const [index, setIndex] = useState<VectorScoutIndex | null>(null);
  const [mode, setMode] = useState<"opponent" | "self">("opponent");
  const [teamId, setTeamId] = useState<string>("");
  const [mapName, setMapName] = useState<string>("");
  const [side, setSide] = useState<"defender" | "attacker">("defender");
  const [activeLayer, setActiveLayer] = useState<ActiveLayer>("placeable");
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
  const [selectedAbility, setSelectedAbility] = useState<string | null>(null);
  const [selectedSetupId, setSelectedSetupId] = useState<string | null>(null);
  const [selectedWeapon, setSelectedWeapon] = useState<string>("operator");

  const [dossier, setDossier] = useState<TeamDossier | null>(null);
  const [mapCache, setMapCache] = useState<Record<string, MapData>>({});
  const [loadingTeam, setLoadingTeam] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // 20-second Mini-Replay state
  const [activeReplayId, setActiveReplayId] = useState<string | null>(null);
  const [replayTime, setReplayTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<number>(1);

  // 1. Load corpus index.json
  useEffect(() => {
    fetch("./data/index.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: VectorScoutIndex) => {
        setIndex(data);
        // Default to G2 Esports or Sentinels in Opponent mode (rich VCT data)
        const defaultOpp =
          data.teams.find((t) => t.teamId === "96") ||
          data.teams.find((t) => !t.isCloud9) ||
          data.teams[0];
        if (defaultOpp) {
          setTeamId(defaultOpp.teamId);
        }
      })
      .catch((err) => setError(`Failed to load VectorScout index: ${err.message}`));
  }, []);

  // Switch team automatically when toggling Opponent Scout vs Cloud9 Self-Scout
  const handleModeSwitch = (nextMode: "opponent" | "self") => {
    setMode(nextMode);
    if (!index) return;
    if (nextMode === "self") {
      const c9 = index.teams.find((t) => t.teamId === "79") || index.teams.find((t) => t.isCloud9);
      if (c9) setTeamId(c9.teamId);
    } else {
      const opp = index.teams.find((t) => t.teamId === "96") || index.teams.find((t) => !t.isCloud9);
      if (opp) setTeamId(opp.teamId);
    }
  };

  // 2. Load selected team dossier
  useEffect(() => {
    if (!teamId) return;
    setLoadingTeam(true);
    setActiveReplayId(null);
    setSelectedAbility(null);
    setSelectedSetupId(null);
    fetch(`./data/teams/${teamId}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: TeamDossier) => {
        setDossier(d);
        const availMaps = Object.keys(d.maps);
        if (availMaps.length > 0) {
          // Pick map with highest total rounds if current map isn't played by this team
          if (!mapName || !d.maps[mapName]) {
            availMaps.sort(
              (a, b) =>
                d.maps[b].defRounds + d.maps[b].atkRounds - (d.maps[a].defRounds + d.maps[a].atkRounds)
            );
            setMapName(availMaps[0]);
          }
        }
      })
      .catch((err) => setError(`Failed to load team dossier: ${err.message}`))
      .finally(() => setLoadingTeam(false));
  }, [teamId]);

  // 3. Load map empirical geometry lazily + cache
  useEffect(() => {
    if (!mapName || mapCache[mapName]) return;
    fetch(`./data/maps/${mapName}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((m: MapData) => {
        setMapCache((prev) => ({ ...prev, [mapName]: m }));
      })
      .catch((err) => console.error("Map load error:", err));
  }, [mapName, mapCache]);

  // 4. 60fps requestAnimationFrame loop for Mini-Replay playback
  useEffect(() => {
    if (!isPlaying || !activeReplayId) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dtSec = ((now - last) / 1000) * replaySpeed;
      last = now;
      setReplayTime((prev) => {
        const next = prev + dtSec;
        if (next >= 25.0) {
          setIsPlaying(false);
          return 25.0;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, activeReplayId, replaySpeed]);

  const mapSection = dossier && mapName ? dossier.maps[mapName] || null : null;
  const mapData = mapName ? mapCache[mapName] || null : null;
  const activeReplay = mapSection && activeReplayId ? mapSection.replays[activeReplayId] || null : null;

  const filteredTeams = useMemo(() => {
    if (!index) return [];
    if (mode === "self") return index.teams.filter((t) => t.isCloud9);
    return index.teams.filter((t) => !t.isCloud9);
  }, [index, mode]);

  const utilityLayers = useMemo(() => {
    if (!mapSection) return [];
    return mapSection.utility[side] || [];
  }, [mapSection, side]);

  const displayedAbilityButtons = useMemo(() => {
    if (activeLayer === "placeable") {
      return utilityLayers.filter((u) => u.category === "placeable");
    }
    return utilityLayers.slice(0, 14);
  }, [utilityLayers, activeLayer]);

  const handleOpenReplay = (replayId: string) => {
    if (!mapSection?.replays[replayId]) return;
    setActiveReplayId(replayId);
    setReplayTime(0);
    setIsPlaying(true);
  };

  const handleJumpFocus = (focus: CoachCallout["focus"]) => {
    setActiveReplayId(null);
    if (focus.side) setSide(focus.side);
    setActiveLayer(focus.layer);
    if (focus.ability) setSelectedAbility(focus.ability);
    else setSelectedAbility(null);
    if (focus.setupId) setSelectedSetupId(focus.setupId);
    if (focus.weapon) setSelectedWeapon(focus.weapon);
  };

  const handleMapChange = (nextMap: string) => {
    setMapName(nextMap);
    setActiveReplayId(null);
    setSelectedAbility(null);
    setSelectedSetupId(null);
  };

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-rose-300 font-mono text-sm">
        {error}
      </div>
    );
  }

  if (!index) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#070B14] text-slate-300">
        <Radar className="w-8 h-8 text-sky-400 animate-spin" />
        <div className="font-mono text-xs tracking-wider uppercase text-sky-300">
          Loading VectorScout Tactical Telemetry...
        </div>
      </div>
    );
  }

  const availableReplays = mapSection ? Object.values(mapSection.replays) : [];

  return (
    <div className="min-h-screen flex flex-col bg-[#070B14] text-slate-100">
      {/* =====================================================================
          TOP WAR-ROOM HEADER & FILTER BAR
      ===================================================================== */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070B14]/95 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Live Corpus Proof */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-sky-400 to-cyan-600 flex items-center justify-center shadow-lg shadow-sky-500/20">
              <Radar className="w-5 h-5 text-slate-950 stroke-[2.4]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-white">
                  Vector<span className="text-sky-400">Scout</span>
                </h1>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  VAL / GC TELEMETRY
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {index.corpus.seriesCount} GRID series · {index.corpus.gamesCount} maps ·{" "}
                {(index.corpus.roundsCount / 1000).toFixed(1)}k rounds ·{" "}
                {(index.corpus.utilityCastsCount / 1000).toFixed(0)}k 3D casts
              </div>
            </div>
          </div>

          {/* Mode Toggle: Scout Opponent vs Cloud9 / C9 GC Self-Scout */}
          <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-lg p-0.5">
            <button
              onClick={() => handleModeSwitch("opponent")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "opponent"
                  ? "bg-rose-500/20 text-rose-200 border border-rose-500/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Eye className="w-3.5 h-3.5" /> Scout Opponent
            </button>
            <button
              onClick={() => handleModeSwitch("self")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "self"
                  ? "bg-sky-500/25 text-sky-200 border border-sky-400/50"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Shield className="w-3.5 h-3.5" /> C9 / C9 GC Self-Scout
            </button>
          </div>

          {/* Team + Map + Side Selectors */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              id="team-selector"
              name="teamId"
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              aria-label="Select Team"
              className="bg-slate-900 border border-slate-700/90 hover:border-sky-500/60 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-100 focus:outline-none focus:border-sky-400"
            >
              {filteredTeams.map((t) => (
                <option key={t.teamId} value={t.teamId}>
                  {t.name} ({t.circuit} · {t.games}g)
                </option>
              ))}
            </select>

            <select
              id="map-selector"
              name="mapName"
              value={mapName}
              onChange={(e) => handleMapChange(e.target.value)}
              aria-label="Select Map"
              className="bg-slate-900 border border-slate-700/90 hover:border-sky-500/60 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-100 uppercase focus:outline-none focus:border-sky-400"
            >
              {dossier &&
                Object.entries(dossier.maps)
                  .sort((a, b) => b[1].defRounds + b[1].atkRounds - (a[1].defRounds + a[1].atkRounds))
                  .map(([m, sec]) => (
                    <option key={m} value={m}>
                      {m.toUpperCase()} ({sec.games}g · {sec.defRounds + sec.atkRounds} rds)
                    </option>
                  ))}
            </select>

            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
              <button
                onClick={() => {
                  setSide("defender");
                  setSelectedAbility(null);
                }}
                className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition ${
                  side === "defender"
                    ? "bg-sky-500/25 text-sky-200 border border-sky-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Shield className="w-3 h-3" /> DEF
              </button>
              <button
                onClick={() => {
                  setSide("attacker");
                  setSelectedAbility(null);
                }}
                className={`px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition ${
                  side === "attacker"
                    ? "bg-rose-500/25 text-rose-200 border border-rose-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Swords className="w-3 h-3" /> ATK
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* =====================================================================
          MAIN 3-COLUMN TACTICAL WAR ROOM
      ===================================================================== */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT COLUMN (3 cols): Layer & Filter Controls + Verified Replay Bank */}
        <section className="lg:col-span-3 flex flex-col gap-3">
          {/* Team / Map Summary Card */}
          {dossier && mapSection && (
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3.5">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <div className="text-sm font-bold text-white">{dossier.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {mapSection.map.toUpperCase()} · {mapSection.games} maps · Patch{" "}
                    {mapSection.patches.slice(-2).join(", ")}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10.5px] text-sky-300">
                  {mapSection.defRounds + mapSection.atkRounds} RDS
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-400">DEF WIN RATE</div>
                  <div className="text-sm font-bold text-sky-300">
                    {Math.round(mapSection.defWinRate * 100)}%{" "}
                    <span className="text-[10px] text-slate-500">({mapSection.defRounds}r)</span>
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-400">ATK WIN RATE</div>
                  <div className="text-sm font-bold text-rose-300">
                    {Math.round(mapSection.atkWinRate * 100)}%{" "}
                    <span className="text-[10px] text-slate-500">({mapSection.atkRounds}r)</span>
                  </div>
                </div>
              </div>
              {mapSection.topAgents.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1">
                  {mapSection.topAgents.slice(0, 6).map((ag) => (
                    <span
                      key={ag}
                      className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-slate-300"
                    >
                      {ag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Spatial Layer Selector */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-sky-300">
              <Layers className="w-3.5 h-3.5" /> SPATIAL INTELLIGENCE LAYER
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["placeable", "Placeables", "Sentinel Wall-Ray"],
                  ["utility", "All Utility", "Cones + Calibrated"],
                  ["operator", "4D Operator", "Sightlines × Clock"],
                  ["setups", "Def Setups", "Archetypes + CI"],
                ] as const
              ).map(([id, title, sub]) => (
                <button
                  key={id}
                  onClick={() => {
                    setActiveLayer(id);
                    setActiveReplayId(null);
                    if (id === "setups") setSide("defender");
                  }}
                  className={`text-left rounded-lg border px-2.5 py-2 transition ${
                    activeLayer === id
                      ? "bg-sky-500/15 border-sky-400/70 text-white"
                      : "bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="text-xs font-semibold">{title}</div>
                  <div className="text-[10px] font-mono text-slate-400">{sub}</div>
                </button>
              ))}
            </div>

            {/* Round Clock Filter (4D Timing) */}
            <div>
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-slate-400 mb-1.5">
                <Clock className="w-3 h-3" /> ROUND CLOCK WINDOW
              </div>
              <div className="grid grid-cols-5 gap-1">
                {(["all", "pre", "0-20s", "20-40s", "40s+"] as const).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTimeFilter(tf)}
                    className={`py-1 rounded text-[10.5px] font-mono border transition ${
                      timeFilter === tf
                        ? "bg-sky-500/20 border-sky-400/60 text-sky-200 font-bold"
                        : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {tf === "all" ? "ALL" : tf === "pre" ? "PRE" : tf}
                  </button>
                ))}
              </div>
            </div>

            {/* Ability Filter Pills (for Placeables / All Utility) */}
            {(activeLayer === "placeable" || activeLayer === "utility") && (
              <div>
                <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-400 mb-1.5">
                  <span>ABILITY FILTER ({displayedAbilityButtons.length})</span>
                  {selectedAbility && (
                    <button
                      onClick={() => setSelectedAbility(null)}
                      className="text-sky-400 hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-[168px] overflow-y-auto pr-1">
                  {displayedAbilityButtons.length === 0 ? (
                    <span className="text-[11px] text-slate-500">
                      No {activeLayer} casts on {side} side for this map.
                    </span>
                  ) : (
                    displayedAbilityButtons.map((u) => (
                      <button
                        key={u.ability}
                        onClick={() =>
                          setSelectedAbility((prev) => (prev === u.ability ? null : u.ability))
                        }
                        className={`px-2 py-1 rounded-md text-[11px] font-mono border transition ${
                          selectedAbility === u.ability
                            ? "bg-cyan-500/25 border-cyan-400 text-cyan-200 font-semibold"
                            : "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        {u.displayName}{" "}
                        <span className="text-slate-500">({u.totalCasts})</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 1-Click 2D Mini-Replay Proof Bank */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3.5 flex-1">
            <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-emerald-400 mb-2">
              <span className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" /> 20s 2D PROOF REPLAYS
              </span>
              <span className="text-slate-500">{availableReplays.length} clips</span>
            </div>
            <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
              {availableReplays.length === 0 ? (
                <div className="text-[11px] text-slate-500">No replay clips cached for this map.</div>
              ) : (
                availableReplays.map((rp) => (
                  <button
                    key={rp.replayId}
                    onClick={() => handleOpenReplay(rp.replayId)}
                    className={`w-full text-left flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition ${
                      activeReplayId === rp.replayId
                        ? "bg-emerald-500/15 border-emerald-400/60 text-emerald-200"
                        : "bg-slate-900/60 border-slate-800/80 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <span className="truncate pr-2">
                      R{rp.roundNum} vs {rp.opponent} ({rp.score})
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <span className={rp.won ? "text-emerald-400" : "text-rose-400"}>
                        {rp.won ? "W" : "L"}
                      </span>
                      <PlayCircle className="w-3.5 h-3.5 text-sky-400" />
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </section>

        {/* CENTER COLUMN (5 cols): 60fps Empirical Tactical Map Canvas + Replay Drawer */}
        <section className="lg:col-span-5 flex flex-col">
          {loadingTeam || !mapData || !mapSection ? (
            <div className="w-full aspect-square max-w-[680px] mx-auto rounded-xl border border-slate-800 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-slate-400 font-mono text-xs">
              <Crosshair className="w-6 h-6 text-sky-400 animate-spin" />
              Reconstructing empirical terrain & rays...
            </div>
          ) : (
            <>
              <TacticalMapCanvas
                mapData={mapData}
                activeLayer={activeLayer}
                side={side}
                timeFilter={timeFilter}
                utilityLayers={utilityLayers}
                selectedAbility={selectedAbility}
                setups={mapSection.defensiveSetups}
                selectedSetupId={selectedSetupId}
                weaponProfile={mapSection.weapons[side]?.[selectedWeapon] || null}
                selectedWeapon={selectedWeapon}
                activeReplay={activeReplay}
                replayTime={replayTime}
                onSelectReplay={handleOpenReplay}
              />
              {activeReplay && (
                <ReplayDrawer
                  replay={activeReplay}
                  replayTime={replayTime}
                  isPlaying={isPlaying}
                  speed={replaySpeed}
                  onTogglePlay={() => {
                    if (replayTime >= 24.9) setReplayTime(0);
                    setIsPlaying((p) => !p);
                  }}
                  onSeek={(t) => setReplayTime(t)}
                  onSpeedChange={(s) => setReplaySpeed(s)}
                  onClose={() => {
                    setActiveReplayId(null);
                    setIsPlaying(false);
                  }}
                />
              )}
            </>
          )}
        </section>

        {/* RIGHT COLUMN (4 cols): Coach Evidence, 4D Operator, Setups, Holdout MAE */}
        <section className="lg:col-span-4 h-[740px]">
          {dossier && mapSection ? (
            <EvidencePanel
              teamName={dossier.name}
              isSelfScout={mode === "self"}
              mapSection={mapSection}
              side={side}
              selectedWeapon={selectedWeapon}
              onSelectWeapon={setSelectedWeapon}
              selectedSetupId={selectedSetupId}
              onSelectSetup={setSelectedSetupId}
              onJumpFocus={handleJumpFocus}
              onOpenReplay={handleOpenReplay}
              damageCalibration={index.damageCalibration}
            />
          ) : (
            <div className="h-full rounded-xl border border-slate-800 bg-slate-950/70 flex items-center justify-center text-xs font-mono text-slate-500">
              Select team & map to inspect scouting intelligence.
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
