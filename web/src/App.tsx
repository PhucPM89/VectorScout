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
  History,
  Download,
  ArrowLeftRight,
  MapPin,
  Cpu,
  CheckCircle2,
  Zap,
  Box,
  Timer,
} from "lucide-react";
import type {
  ActiveLayer,
  CoachCallout,
  MapData,
  PatchEra,
  SignalEvidenceState,
  TeamDossier,
  TimeFilter,
  VectorScoutIndex,
} from "./types";
import { TacticalMapCanvas } from "./components/TacticalMapCanvas";
import { ReplayDrawer } from "./components/ReplayDrawer";
import { EvidencePanel, type PanelTab } from "./components/EvidencePanel";
import { WorkflowModal } from "./components/WorkflowModal";
import { Hologram3DCanvas } from "./components/Hologram3DCanvas";
import { TimeoutDrawer } from "./components/TimeoutDrawer";
import { evaluateJointBelief } from "./utils/jointBayes";
import { buildThreatField, closestCallout, computeAntiStratRoutes } from "./utils/dijkstra";
import { buildStageTimeoutCard, type EnemyEconomy } from "./utils/timeoutCommander";
import {
  COUNTER_UTIL_RADIUS,
  evaluateCounterfactualWargame,
  type CounterUtilKind,
  type CounterUtilityItem,
} from "./utils/wargame";
import {
  optimizeCounterUtilityKit,
  solveSpatialStackelbergPlaybook,
  type OptimizedUtilityRecommendation,
} from "./utils/stackelberg";

interface PresetScenario {
  id: string;
  label: string;
  hint: string;
  mode: "opponent" | "self" | "matchup";
  teamId: string;
  attackerTeamId?: string;
  mapName: string;
  side: "defender" | "attacker";
  layer: ActiveLayer;
  tab: PanelTab;
  signals?: Record<string, SignalEvidenceState>;
  autoOptimizeUtil?: boolean;
  open3D?: boolean;
}

const PRESET_SCENARIOS: PresetScenario[] = [
  {
    id: "g2-3d-holo",
    label: "🧊 3D Hologram Table",
    hint: "Extruded 2.5D terrain + 3D utility arcs + 3D Smoke-clipped 4D Op lasers",
    mode: "opponent",
    teamId: "96",
    mapName: "lotus",
    side: "defender",
    layer: "wargame",
    tab: "wargame",
    autoOptimizeUtil: true,
    open3D: true,
  },
  {
    id: "g2-wargame-nash",
    label: "⚡ Wargame + Stackelberg",
    hint: "Auto-optimize 3 counter-utilities, cut 4D Op LOS & solve OMWU Minimax playbook",
    mode: "opponent",
    teamId: "96",
    mapName: "lotus",
    side: "defender",
    layer: "wargame",
    tab: "wargame",
    autoOptimizeUtil: true,
  },
  {
    id: "g2-dijkstra",
    label: "G2 Lotus Anti-Strat",
    hint: "2.5D Dijkstra bypasses C Main traps (-50% risk)",
    mode: "opponent",
    teamId: "96",
    mapName: "lotus",
    side: "defender",
    layer: "route",
    tab: "route",
  },
  {
    id: "g2-bayes-live",
    label: "Joint Bayes (2 Cues)",
    hint: "Fade Haunt @ B Site spotted + Viper C Main absent",
    mode: "opponent",
    teamId: "96",
    mapName: "lotus",
    side: "defender",
    layer: "tells",
    tab: "tells",
    signals: { "sig-haunt-b-site": "spotted", "sig-dark-cover-c-main": "absent" },
  },
  {
    id: "c9-haven-op",
    label: "C9 Haven 4D Op",
    hint: "Cloud9 self-scout (38% DEF Op buy rate)",
    mode: "self",
    teamId: "79",
    mapName: "haven",
    side: "defender",
    layer: "operator",
    tab: "operator",
  },
  {
    id: "c9gc-lotus",
    label: "C9 GC Self-Scout",
    hint: "Game Changers defensive setups & anchor leaks",
    mode: "self",
    teamId: "3429",
    mapName: "lotus",
    side: "defender",
    layer: "setups",
    tab: "setups",
  },
  {
    id: "c9-vs-g2",
    label: "C9 ATK vs G2 DEF",
    hint: "Head-to-head site kill-box collision matrix",
    mode: "matchup",
    attackerTeamId: "79",
    teamId: "96",
    mapName: "lotus",
    side: "defender",
    layer: "matchup",
    tab: "matchup",
  },
];

export default function App() {
  const [index, setIndex] = useState<VectorScoutIndex | null>(null);
  const [mode, setMode] = useState<"opponent" | "self" | "matchup">("opponent");
  const [teamId, setTeamId] = useState<string>("");
  const [attackerTeamId, setAttackerTeamId] = useState<string>("79");
  const [mapName, setMapName] = useState<string>("");
  const [side, setSide] = useState<"defender" | "attacker">("defender");
  const [activeLayer, setActiveLayer] = useState<ActiveLayer>("placeable");
  const [panelTab, setPanelTab] = useState<PanelTab>("callouts");
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
  const [patchEra, setPatchEra] = useState<PatchEra>("all");
  const [showCallouts, setShowCallouts] = useState<boolean>(true);
  const [selectedAbility, setSelectedAbility] = useState<string | null>(null);
  const [selectedSetupId, setSelectedSetupId] = useState<string | null>(null);
  const [selectedWeapon, setSelectedWeapon] = useState<string>("operator");

  // Multi-Signal Joint Bayesian Evidence state (signalId -> spotted | absent | neutral)
  const [signalEvidence, setSignalEvidence] = useState<Record<string, SignalEvidenceState>>({});

  // 2.5D Dijkstra Anti-Strat Route Planner state
  const [routeTargetSite, setRouteTargetSite] = useState<string>("auto");
  const [routeStartWorld, setRouteStartWorld] = useState<[number, number] | null>(null);

  const [dossierCache, setDossierCache] = useState<Record<string, TeamDossier>>({});
  const [mapCache, setMapCache] = useState<Record<string, MapData>>({});
  const [loadingTeam, setLoadingTeam] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // 20-second Mini-Replay & Workflow Modal state
  const [activeReplayId, setActiveReplayId] = useState<string | null>(null);
  const [replayTime, setReplayTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<number>(1);
  const [workflowOpen, setWorkflowOpen] = useState<boolean>(false);
  const [activeScenarioId, setActiveScenarioId] = useState<string | null>(null);

  // v5 Counterfactual 2.5D Wargame & Spatial Stackelberg state
  const [wargameTool, setWargameTool] = useState<CounterUtilKind>("smoke");
  const [counterUtil, setCounterUtil] = useState<CounterUtilityItem[]>([]);
  const [customWaypoints, setCustomWaypoints] = useState<Array<[number, number]>>([]);
  const [autoUtilRecs, setAutoUtilRecs] = useState<OptimizedUtilityRecommendation[]>([]);
  const [timingDeltaSec, setTimingDeltaSec] = useState<number>(0);
  const [pendingAutoOpt, setPendingAutoOpt] = useState<boolean>(false);

  // v6 3D Hologram War-Table & 60-Second Stage Timeout Commander state
  const [view3D, setView3D] = useState<boolean>(false);
  const [timeoutOpen, setTimeoutOpen] = useState<boolean>(false);
  const [enemyEconomy, setEnemyEconomy] = useState<EnemyEconomy>("full");
  const [scoreline, setScoreline] = useState<string>("7-9");

  useEffect(() => {
    fetch("./data/index.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: VectorScoutIndex) => {
        setIndex(data);
        const defaultOpp =
          data.teams.find((t) => t.teamId === "96") ||
          data.teams.find((t) => !t.isCloud9) ||
          data.teams[0];
        if (defaultOpp) setTeamId(defaultOpp.teamId);
        const c9 = data.teams.find((t) => t.teamId === "79") || data.teams.find((t) => t.isCloud9);
        if (c9) setAttackerTeamId(c9.teamId);
      })
      .catch((err) => setError(`Failed to load VectorScout index: ${err.message}`));
  }, []);

  const loadTeamDossier = (tid: string) => {
    if (!tid || dossierCache[tid]) return Promise.resolve(dossierCache[tid]);
    return fetch(`./data/teams/${tid}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: TeamDossier) => {
        setDossierCache((prev) => ({ ...prev, [tid]: d }));
        return d;
      });
  };

  useEffect(() => {
    if (!teamId) return;
    setLoadingTeam(true);
    setActiveReplayId(null);
    setSelectedAbility(null);
    setSelectedSetupId(null);
    setSignalEvidence({});
    setRouteStartWorld(null);
    loadTeamDossier(teamId)
      .then((d) => {
        if (!d) return;
        const availMaps = Object.keys(d.maps);
        if (availMaps.length > 0 && (!mapName || !d.maps[mapName])) {
          availMaps.sort(
            (a, b) =>
              d.maps[b].defRounds + d.maps[b].atkRounds - (d.maps[a].defRounds + d.maps[a].atkRounds)
          );
          setMapName(availMaps[0]);
        }
      })
      .catch((err) => setError(`Failed to load team dossier: ${err.message}`))
      .finally(() => setLoadingTeam(false));
  }, [teamId]);

  useEffect(() => {
    if (mode === "matchup" && attackerTeamId) {
      loadTeamDossier(attackerTeamId).catch((err) => console.error("Attacker load error:", err));
    }
  }, [mode, attackerTeamId]);

  useEffect(() => {
    if (!mapName || mapCache[mapName]) return;
    fetch(`./data/maps/${mapName}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((m: MapData) => setMapCache((prev) => ({ ...prev, [mapName]: m })))
      .catch((err) => console.error("Map load error:", err));
  }, [mapName, mapCache]);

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

  const dossier = teamId ? dossierCache[teamId] || null : null;
  const attackerDossier = attackerTeamId ? dossierCache[attackerTeamId] || null : null;
  const mapSection = dossier && mapName ? dossier.maps[mapName] || null : null;
  const attackerMapSection = attackerDossier && mapName ? attackerDossier.maps[mapName] || null : null;
  const mapData = mapName ? mapCache[mapName] || null : null;
  const activeReplay = mapSection && activeReplayId ? mapSection.replays[activeReplayId] || null : null;

  // Live Multi-Signal Joint Bayesian Belief evaluation (<1ms)
  const jointBelief = useMemo(
    () => evaluateJointBelief(mapSection?.jointBayes, signalEvidence),
    [mapSection, signalEvidence]
  );

  // Live 2.5D Threat Field & Dijkstra Anti-Strat Route computation (<4ms, coupled to Joint Bayes!)
  const threatField = useMemo(() => {
    if (!mapData || !mapSection || activeLayer !== "route") return null;
    return buildThreatField(mapData, mapSection, timeFilter, jointBelief.sitePosteriors);
  }, [mapData, mapSection, activeLayer, timeFilter, jointBelief]);

  const routeComparison = useMemo(() => {
    if (!mapData || !mapSection || !threatField || activeLayer !== "route") return null;
    const start: [number, number] = routeStartWorld || [
      mapData.landmarks.attackerSpawn.x,
      mapData.landmarks.attackerSpawn.y,
    ];
    return computeAntiStratRoutes(mapData, mapSection, threatField, start, routeTargetSite);
  }, [mapData, mapSection, threatField, activeLayer, routeStartWorld, routeTargetSite]);

  // v5 Counterfactual 2.5D Wargame evaluation (Smoke LOS occlusion + Trap Clear + Real Replay Stress-Test)
  const wargameEval = useMemo(() => {
    if (!mapData || !mapSection || (activeLayer !== "wargame" && panelTab !== "wargame")) return null;
    const start: [number, number] = routeStartWorld || [
      mapData.landmarks.attackerSpawn.x,
      mapData.landmarks.attackerSpawn.y,
    ];
    return evaluateCounterfactualWargame(
      mapData,
      mapSection,
      timeFilter,
      start,
      routeTargetSite,
      counterUtil,
      timingDeltaSec,
      jointBelief.sitePosteriors,
      customWaypoints
    );
  }, [mapData, mapSection, activeLayer, panelTab, timeFilter, routeStartWorld, routeTargetSite, counterUtil, timingDeltaSec, jointBelief, customWaypoints]);

  // v5 OMWU Spatial Stackelberg-Nash Minimax Playbook
  const stackelberg = useMemo(() => {
    if (!mapData || !mapSection || (activeLayer !== "wargame" && panelTab !== "wargame" && !timeoutOpen)) return null;
    const start: [number, number] = routeStartWorld || [
      mapData.landmarks.attackerSpawn.x,
      mapData.landmarks.attackerSpawn.y,
    ];
    return solveSpatialStackelbergPlaybook(mapData, mapSection, timeFilter, start, counterUtil);
  }, [mapData, mapSection, activeLayer, panelTab, timeoutOpen, timeFilter, routeStartWorld, counterUtil]);

  // v6 Stage 60s Timeout Commander Card
  const timeoutCard = useMemo(() => {
    if (!timeoutOpen || !dossier || !mapData || !mapSection) return null;
    const start: [number, number] = routeStartWorld || [
      mapData.landmarks.attackerSpawn.x,
      mapData.landmarks.attackerSpawn.y,
    ];
    const recs = autoUtilRecs.length > 0 ? autoUtilRecs : optimizeCounterUtilityKit(mapData, mapSection, timeFilter, start, routeTargetSite, 3);
    return buildStageTimeoutCard(
      dossier.name,
      mapData,
      mapSection,
      enemyEconomy,
      scoreline,
      jointBelief,
      wargameEval,
      stackelberg,
      recs
    );
  }, [timeoutOpen, dossier, mapData, mapSection, routeStartWorld, autoUtilRecs, timeFilter, routeTargetSite, enemyEconomy, scoreline, jointBelief, wargameEval, stackelberg]);

  const handleAutoOptimizeUtil = () => {
    if (!mapData || !mapSection) return;
    const start: [number, number] = routeStartWorld || [
      mapData.landmarks.attackerSpawn.x,
      mapData.landmarks.attackerSpawn.y,
    ];
    const recs = optimizeCounterUtilityKit(mapData, mapSection, timeFilter, start, routeTargetSite, 3);
    setAutoUtilRecs(recs);
    setCounterUtil(recs.map((r) => r.item));
  };

  useEffect(() => {
    if (pendingAutoOpt && mapData && mapSection) {
      const start: [number, number] = [mapData.landmarks.attackerSpawn.x, mapData.landmarks.attackerSpawn.y];
      const recs = optimizeCounterUtilityKit(mapData, mapSection, timeFilter, start, "auto", 3);
      setAutoUtilRecs(recs);
      setCounterUtil(recs.map((r) => r.item));
      setPendingAutoOpt(false);
    }
  }, [pendingAutoOpt, mapData, mapSection, timeFilter]);

  const handleDropCounterUtil = (pt: [number, number]) => {
    if (!mapData) return;
    if (wargameTool === "route") {
      setCustomWaypoints((prev) => [...prev.slice(-7), pt]);
      return;
    }
    const callout = closestCallout(mapData, pt[0], pt[1]);
    const item: CounterUtilityItem = {
      id: `user-${wargameTool}-${Date.now()}`,
      kind: wargameTool,
      x: pt[0],
      y: pt[1],
      radiusWorld: COUNTER_UTIL_RADIUS[wargameTool],
      callout,
    };
    setCounterUtil((prev) => [...prev.slice(-5), item]);
    setAutoUtilRecs([]);
  };

  const filteredTeams = useMemo(() => {
    if (!index) return [];
    if (mode === "self") return index.teams.filter((t) => t.isCloud9);
    return index.teams.filter((t) => !t.isCloud9);
  }, [index, mode]);

  const utilityLayers = useMemo(() => (mapSection ? mapSection.utility[side] || [] : []), [mapSection, side]);

  const displayedAbilityButtons = useMemo(() => {
    if (activeLayer === "placeable") return utilityLayers.filter((u) => u.category === "placeable");
    return utilityLayers.slice(0, 14);
  }, [utilityLayers, activeLayer]);

  const handleModeSwitch = (nextMode: "opponent" | "self" | "matchup") => {
    setMode(nextMode);
    setActiveReplayId(null);
    if (!index) return;
    if (nextMode === "self") {
      const c9 = index.teams.find((t) => t.teamId === "79") || index.teams.find((t) => t.isCloud9);
      if (c9) setTeamId(c9.teamId);
      if (activeLayer === "matchup") setActiveLayer("placeable");
      if (panelTab === "matchup") setPanelTab("callouts");
    } else if (nextMode === "matchup") {
      setActiveLayer("matchup");
      setPanelTab("matchup");
      const opp = index.teams.find((t) => t.teamId === "96") || index.teams.find((t) => !t.isCloud9);
      if (opp && teamId === attackerTeamId) setTeamId(opp.teamId);
    } else {
      const opp = index.teams.find((t) => t.teamId === "96") || index.teams.find((t) => !t.isCloud9);
      if (opp && index.teams.find((t) => t.teamId === teamId)?.isCloud9) setTeamId(opp.teamId);
      if (activeLayer === "matchup") setActiveLayer("placeable");
      if (panelTab === "matchup") setPanelTab("callouts");
    }
  };

  const handleOpenReplay = (replayId: string) => {
    if (!mapSection?.replays[replayId]) return;
    setActiveReplayId(replayId);
    setReplayTime(0);
    setIsPlaying(true);
  };

  const handleTabChange = (t: PanelTab) => {
    setPanelTab(t);
    setActiveReplayId(null);
    if (t === "tells") {
      setActiveLayer("tells");
      setSide("defender");
    } else if (t === "route") {
      setActiveLayer("route");
      setSide("defender");
    } else if (t === "wargame") {
      setActiveLayer("wargame");
      setSide("defender");
    } else if (t === "setups") {
      setActiveLayer("setups");
      setSide("defender");
    } else if (t === "operator") {
      setActiveLayer("operator");
    } else if (t === "matchup") {
      setMode("matchup");
      setActiveLayer("matchup");
      if (index && teamId === attackerTeamId) {
        const alt = index.teams.find((tm) => tm.teamId !== attackerTeamId);
        if (alt) setTeamId(alt.teamId);
      }
    }
  };

  const handleJumpFocus = (focus: CoachCallout["focus"]) => {
    setActiveReplayId(null);
    if (focus.side) setSide(focus.side);
    setActiveLayer(focus.layer);
    if (focus.layer === "tells") setPanelTab("tells");
    else if (focus.layer === "route") setPanelTab("route");
    else if (focus.layer === "setups") setPanelTab("setups");
    else if (focus.layer === "operator") setPanelTab("operator");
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
    setSignalEvidence({});
    setRouteStartWorld(null);
    setRouteTargetSite("auto");
    setCounterUtil([]);
    setCustomWaypoints([]);
    setAutoUtilRecs([]);
    setTimingDeltaSec(0);
  };

  const handleApplyScenario = (sc: PresetScenario) => {
    setActiveScenarioId(sc.id);
    setActiveReplayId(null);
    setSelectedAbility(null);
    setSelectedSetupId(null);
    setMode(sc.mode);
    if (sc.attackerTeamId) setAttackerTeamId(sc.attackerTeamId);
    setTeamId(sc.teamId);
    setMapName(sc.mapName);
    setSide(sc.side);
    setActiveLayer(sc.layer);
    setPanelTab(sc.tab);
    setSignalEvidence(sc.signals || {});
    setRouteStartWorld(null);
    setRouteTargetSite("auto");
    setCounterUtil([]);
    setCustomWaypoints([]);
    setAutoUtilRecs([]);
    setTimingDeltaSec(0);
    setView3D(Boolean(sc.open3D));
    if (sc.autoOptimizeUtil) setPendingAutoOpt(true);
  };

  const handleSwapMatchupSides = () => {
    const prevAtk = attackerTeamId;
    const prevDef = teamId;
    setAttackerTeamId(prevDef);
    setTeamId(prevAtk);
  };

  const handleExportBrief = () => {
    if (!dossier || !mapSection) return;
    const tells = mapSection.bayesianTells?.tells.slice(0, 4) || [];
    const op = mapSection.weapons.defender?.operator;
    const lines = [
      `# VectorScout v3 Pre-Match Scouting Brief — ${dossier.name} on ${mapSection.map.toUpperCase()}`,
      `> GRID Official Telemetry + Riot Sub-Meter Callouts (${mapSection.games} maps · ${mapSection.defRounds} DEF / ${mapSection.atkRounds} ATK rds · Patches: ${mapSection.patches.join(", ")})`,
      ``,
      `## 1. IGL Round-Start Bayesian Tells (0–15s)`,
      ...(tells.length
        ? tells.map(
            (t) =>
              `- **IF SPOT ${t.agent} ${t.displayName} @ ${t.zone}** → **${t.targetWeakSite} Site Weak/Solo: ${Math.round(t.prior * 100)}% → ${Math.round(t.posterior * 100)}%** (${t.k}/${t.n} rds, ${t.lift.toFixed(2)}× lift, CI ${Math.round(t.ci[0] * 100)}–${Math.round(t.ci[1] * 100)}%)`
          )
        : ["- No single-cue tells above lift threshold on this sample."]),
      ``,
      `## 2. Top Coaching Callouts & Counter-Strats`,
      ...mapSection.callouts.map((c) => `- **[${c.tag}] ${c.headline}**\n  - Evidence: ${c.evidence}\n  - Action: ${c.counter}`),
      ``,
      `## 3. Defensive Setup Archetypes`,
      ...mapSection.defensiveSetups.map(
        (s) => `- **${s.label}** — ${Math.round(s.frequency * 100)}% (${s.rounds}/${s.totalDefRounds} rds) · Def WR ${Math.round(s.defWinRate * 100)}%\n  - Counter: ${s.counterStrat}`
      ),
      ``,
      `## 4. Full-Presence 4D Operator Profile (Defense)`,
      op
        ? `- Buy Rate: ${Math.round(op.buyRate * 100)}% (${op.buyRounds}/${op.totalRounds} rds) · Win Rate ${Math.round(op.winRateWith * 100)}% w/ Op vs ${Math.round(op.winRateWithout * 100)}% w/o · Full-Presence Coverage: ${Math.round((op.fullPresenceCoverage || 0) * 100)}%`
        : "- No Defense Operator buys recorded on this map.",
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `VectorScout_${dossier.name.replace(/\s+/g, "_")}_${mapSection.map.toUpperCase()}_Brief.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (error) {
    return <div className="min-h-screen flex items-center justify-center p-6 text-rose-300 font-mono text-sm">{error}</div>;
  }

  if (!index) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#070B14] text-slate-300">
        <Radar className="w-8 h-8 text-sky-400 animate-spin" />
        <div className="font-mono text-xs tracking-wider uppercase text-sky-300">
          Loading VectorScout v3 Tactical Engine...
        </div>
      </div>
    );
  }

  const availableReplays = mapSection ? Object.values(mapSection.replays) : [];
  const availableSites = mapData ? Object.keys(mapData.landmarks.sites).sort() : ["A", "B"];

  return (
    <div className="min-h-screen flex flex-col bg-[#070B14] text-slate-100">
      {/* TOP WAR-ROOM HEADER */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070B14]/95 backdrop-blur-md">
        <div className="max-w-[1640px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-sky-400 to-emerald-500 flex items-center justify-center shadow-lg shadow-sky-500/20">
              <Radar className="w-5 h-5 text-slate-950 stroke-[2.4]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-white">
                  Vector<span className="text-sky-400">Scout</span>
                </h1>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  v7 TEXTURED 3D + STACKELBERG
                </span>
                {index.walkforward && (
                  <button
                    onClick={() => setPanelTab("backtest")}
                    className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 transition"
                    title="Out-of-sample verified on 783 unseen maps — click for full calibration curve"
                  >
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    +{index.walkforward.weakSitePrediction.brierSkillScorePct}% BSS ·{" "}
                    {(index.walkforward.weakSitePrediction.expectedCalibrationError * 100).toFixed(1)}% ECE
                  </button>
                )}
              </div>
              <div className="text-[10.5px] font-mono text-slate-400">
                {index.corpus.seriesCount} GRID series · {index.corpus.gamesCount} maps ·{" "}
                {(index.corpus.roundsCount / 1000).toFixed(1)}k rds ·{" "}
                {(index.corpus.utilityCastsCount / 1000).toFixed(0)}k 3D casts
              </div>
            </div>
          </div>

          <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-lg p-0.5">
            <button
              onClick={() => handleModeSwitch("opponent")}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "opponent" ? "bg-rose-500/20 text-rose-200 border border-rose-500/40" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Eye className="w-3.5 h-3.5" /> Scout Opp
            </button>
            <button
              onClick={() => handleModeSwitch("self")}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "self" ? "bg-sky-500/25 text-sky-200 border border-sky-400/50" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Shield className="w-3.5 h-3.5" /> C9 Self-Scout
            </button>
            <button
              onClick={() => handleModeSwitch("matchup")}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "matchup" ? "bg-emerald-500/25 text-emerald-200 border border-emerald-400/50" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Swords className="w-3.5 h-3.5" /> H2H Matchup
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === "matchup" && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-mono text-rose-300 font-bold">ATK</span>
                <select
                  id="attacker-selector"
                  name="attackerTeamId"
                  value={attackerTeamId}
                  onChange={(e) => setAttackerTeamId(e.target.value)}
                  aria-label="Select Attacking Team"
                  className="bg-slate-900 border border-rose-500/50 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-100 focus:outline-none"
                >
                  {index.teams.map((t) => (
                    <option key={t.teamId} value={t.teamId}>
                      {t.name} ({t.games}g)
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleSwapMatchupSides}
                  className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-sky-400 text-slate-300 hover:text-white transition"
                  title="Swap ATK / DEF Teams"
                  aria-label="Swap Attack and Defense Teams"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
                <span className="text-[10px] font-mono text-cyan-300 font-bold">DEF</span>
              </div>
            )}

            <select
              id="team-selector"
              name="teamId"
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              aria-label="Select Team"
              className="bg-slate-900 border border-slate-700/90 hover:border-sky-500/60 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-100 focus:outline-none focus:border-sky-400"
            >
              {(mode === "matchup" ? index.teams : filteredTeams).map((t) => (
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
              className="bg-slate-900 border border-slate-700/90 hover:border-sky-500/60 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-100 uppercase focus:outline-none focus:border-sky-400"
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

            {mode !== "matchup" && (
              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                <button
                  onClick={() => {
                    setSide("defender");
                    setSelectedAbility(null);
                  }}
                  className={`px-2 py-1 rounded text-xs font-semibold flex items-center gap-1 transition ${
                    side === "defender" ? "bg-sky-500/25 text-sky-200 border border-sky-500/40" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Shield className="w-3 h-3" /> DEF
                </button>
                <button
                  onClick={() => {
                    setSide("attacker");
                    setSelectedAbility(null);
                  }}
                  className={`px-2 py-1 rounded text-xs font-semibold flex items-center gap-1 transition ${
                    side === "attacker" ? "bg-rose-500/25 text-rose-200 border border-rose-500/40" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Swords className="w-3 h-3" /> ATK
                </button>
              </div>
            )}

            <button
              onClick={() => setTimeoutOpen(true)}
              disabled={!mapSection}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 text-xs font-bold transition disabled:opacity-40"
              title="Open 60-Second Live Stage Timeout Call-Card + Voice IGL Script"
            >
              <Timer className="w-3.5 h-3.5" /> 60s Timeout
            </button>

            <button
              onClick={() => setView3D((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${
                view3D
                  ? "bg-cyan-500/25 border-cyan-400 text-cyan-100"
                  : "bg-slate-900 hover:border-cyan-500/60 border-slate-700 text-cyan-300"
              }`}
              title="Switch between 2D Tactical Minimap and 3D Extruded Hologram War-Table"
            >
              <Box className="w-3.5 h-3.5" /> {view3D ? "2D Map" : "3D Holo"}
            </button>

            <button
              onClick={handleExportBrief}
              disabled={!mapSection}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-sky-200 text-xs font-semibold transition disabled:opacity-40"
              title="Export 1-Click Coach Pre-Match Brief (.md)"
            >
              <Download className="w-3.5 h-3.5" /> Brief
            </button>

            <button
              onClick={() => setWorkflowOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/45 text-emerald-200 text-xs font-semibold transition"
              title="Inspect JetBrains IDE + Junie + Shift-Left Physics Gates"
            >
              <Cpu className="w-3.5 h-3.5" /> JetBrains AI
            </button>
          </div>
        </div>

        {/* 1-CLICK LIVE COACHING SCENARIOS BAR */}
        <div className="border-t border-slate-800/70 bg-slate-950/60">
          <div className="max-w-[1640px] mx-auto px-4 py-1.5 flex items-center gap-2 overflow-x-auto">
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300 shrink-0">
              <Zap className="w-3 h-3" /> 1-Click Scenarios:
            </span>
            {PRESET_SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                onClick={() => handleApplyScenario(sc)}
                title={sc.hint}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono whitespace-nowrap border transition ${
                  activeScenarioId === sc.id
                    ? "bg-amber-500/20 border-amber-400/60 text-amber-200 font-semibold"
                    : "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-sky-500/50 hover:text-sky-200"
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <WorkflowModal
        open={workflowOpen}
        onClose={() => setWorkflowOpen(false)}
        corpus={index.corpus}
        walkforward={index.walkforward}
        onJumpToBacktest={() => setPanelTab("backtest")}
      />

      <TimeoutDrawer
        open={timeoutOpen}
        onClose={() => setTimeoutOpen(false)}
        enemyEconomy={enemyEconomy}
        onEconomyChange={setEnemyEconomy}
        scoreline={scoreline}
        onScorelineChange={setScoreline}
        card={timeoutCard}
      />

      {/* MAIN 3-COLUMN TACTICAL WAR ROOM */}
      <main className="flex-1 max-w-[1640px] w-full mx-auto px-4 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT COLUMN */}
        <section className="lg:col-span-3 flex flex-col gap-3">
          {dossier && mapSection && (
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <div className="text-sm font-bold text-white">{dossier.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">
                    {mapSection.map.toUpperCase()} · {mapSection.games} maps · P{mapSection.patches.slice(-2).join(", P")}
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
                    {Math.round(mapSection.defWinRate * 100)}% <span className="text-[10px] text-slate-500">({mapSection.defRounds}r)</span>
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-400">ATK WIN RATE</div>
                  <div className="text-sm font-bold text-rose-300">
                    {Math.round(mapSection.atkWinRate * 100)}% <span className="text-[10px] text-slate-500">({mapSection.atkRounds}r)</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Spatial Layer Selector */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-sky-300">
                <Layers className="w-3.5 h-3.5" /> TACTICAL ENGINE LAYER
              </span>
              <button
                onClick={() => setShowCallouts((v) => !v)}
                className={`inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                  showCallouts ? "bg-sky-500/15 border-sky-500/40 text-sky-300" : "bg-slate-900 border-slate-800 text-slate-500"
                }`}
              >
                <MapPin className="w-2.5 h-2.5" /> Callouts
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["wargame", "Wargame", "2.5D Util + Nash"],
                  ["placeable", "Placeables", "2.5D Wall/Arc"],
                  ["tells", "Joint Bayes", "Multi-Signal 0–15s"],
                  ["route", "Anti-Strat", "2.5D Dijkstra Path"],
                  ["operator", "4D Operator", "Full-Presence"],
                  ["setups", "Def Setups", "5-Man Anchors"],
                ] as const
              ).map(([id, title, sub]) => (
                <button
                  key={id}
                  onClick={() => {
                    setActiveLayer(id);
                    setActiveReplayId(null);
                    if (id === "setups") {
                      setSide("defender");
                      setPanelTab("setups");
                    } else if (id === "tells") {
                      setSide("defender");
                      setPanelTab("tells");
                    } else if (id === "route") {
                      setSide("defender");
                      setPanelTab("route");
                    } else if (id === "wargame") {
                      setSide("defender");
                      setPanelTab("wargame");
                    } else if (id === "operator") {
                      setPanelTab("operator");
                    }
                  }}
                  className={`text-left rounded-lg border px-2.5 py-1.5 transition ${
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

            {/* Patch Era Recency Filter */}
            <div>
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-slate-400 mb-1">
                <History className="w-3 h-3" /> PATCH META WINDOW
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  onClick={() => setPatchEra("all")}
                  className={`py-1 rounded text-[10.5px] font-mono border transition ${
                    patchEra === "all" ? "bg-sky-500/20 border-sky-400/60 text-sky-200 font-bold" : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All Patches ({mapSection?.patches.length || 0})
                </button>
                <button
                  onClick={() => setPatchEra("recent")}
                  className={`py-1 rounded text-[10.5px] font-mono border transition ${
                    patchEra === "recent" ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200 font-bold" : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Recent ({mapSection?.recentPatches?.join("/") || "Latest"})
                </button>
              </div>
            </div>

            {/* Round Clock Filter */}
            <div>
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-slate-400 mb-1">
                <Clock className="w-3 h-3" /> ROUND CLOCK WINDOW
              </div>
              <div className="grid grid-cols-5 gap-1">
                {(["all", "pre", "0-20s", "20-40s", "40s+"] as const).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTimeFilter(tf)}
                    className={`py-1 rounded text-[10px] font-mono border transition ${
                      timeFilter === tf ? "bg-sky-500/20 border-sky-400/60 text-sky-200 font-bold" : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {tf === "all" ? "ALL" : tf === "pre" ? "PRE" : tf}
                  </button>
                ))}
              </div>
            </div>

            {(activeLayer === "placeable" || activeLayer === "utility") && (
              <div>
                <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-400 mb-1">
                  <span>ABILITY FILTER ({displayedAbilityButtons.length})</span>
                  {selectedAbility && (
                    <button onClick={() => setSelectedAbility(null)} className="text-sky-400 hover:underline">
                      Clear
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1 max-h-[112px] overflow-y-auto pr-1">
                  {displayedAbilityButtons.map((u) => (
                    <button
                      key={u.ability}
                      onClick={() => setSelectedAbility((prev) => (prev === u.ability ? null : u.ability))}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono border transition ${
                        selectedAbility === u.ability ? "bg-cyan-500/25 border-cyan-400 text-cyan-200 font-semibold" : "bg-slate-900/80 border-slate-800 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      {u.displayName} <span className="text-slate-500">({u.totalCasts})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 1-Click 2D Mini-Replay Proof Bank */}
          <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3 flex-1">
            <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-emerald-400 mb-2">
              <span className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" /> 20s 2D PROOF REPLAYS
              </span>
              <span className="text-slate-500">{availableReplays.length} clips</span>
            </div>
            <div className="space-y-1.5 max-h-[168px] overflow-y-auto pr-1">
              {availableReplays.map((rp) => (
                <button
                  key={rp.replayId}
                  onClick={() => handleOpenReplay(rp.replayId)}
                  className={`w-full text-left flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition ${
                    activeReplayId === rp.replayId ? "bg-emerald-500/15 border-emerald-400/60 text-emerald-200" : "bg-slate-900/60 border-slate-800/80 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <span className="truncate pr-2">
                    R{rp.roundNum} vs {rp.opponent} ({rp.score})
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <span className={rp.won ? "text-emerald-400" : "text-rose-400"}>{rp.won ? "W" : "L"}</span>
                    <PlayCircle className="w-3.5 h-3.5 text-sky-400" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* CENTER COLUMN: Official Riot Aligned 60fps Tactical Canvas */}
        <section className="lg:col-span-5 flex flex-col">
          {loadingTeam || !mapData || !mapSection ? (
            <div className="w-full aspect-square max-w-[630px] mx-auto rounded-xl border border-slate-800 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-slate-400 font-mono text-xs">
              <Crosshair className="w-6 h-6 text-sky-400 animate-spin" />
              Aligning Riot tactical minimap & 2.5D threat field...
            </div>
          ) : (
            <>
              {view3D ? (
                <Hologram3DCanvas
                  mapData={mapData}
                  mapSection={mapSection}
                  routeComparison={routeComparison}
                  wargameEval={wargameEval}
                  counterUtil={counterUtil}
                  customWaypoints={customWaypoints}
                  activeReplay={activeReplay}
                  replayTime={replayTime}
                />
              ) : (
                <TacticalMapCanvas
                  mapData={mapData}
                  activeLayer={activeLayer}
                  side={side}
                  timeFilter={timeFilter}
                  patchEra={patchEra}
                  showCallouts={showCallouts}
                  utilityLayers={utilityLayers}
                  selectedAbility={selectedAbility}
                  setups={mapSection.defensiveSetups}
                  selectedSetupId={selectedSetupId}
                  jointBelief={jointBelief}
                  signalEvidence={signalEvidence}
                  jointSignals={mapSection.jointBayes?.signals || []}
                  weaponProfile={mapSection.weapons[side]?.[selectedWeapon] || null}
                  selectedWeapon={selectedWeapon}
                  threatField={threatField}
                  routeComparison={routeComparison}
                  routeStartWorld={routeStartWorld}
                  onSetRouteStart={setRouteStartWorld}
                  wargameEval={wargameEval}
                  counterUtil={counterUtil}
                  customWaypoints={customWaypoints}
                  onDropCounterUtil={handleDropCounterUtil}
                  matchupAttackerSection={attackerMapSection}
                  matchupDefenderSection={mapSection}
                  matchupAttackerName={attackerDossier?.name}
                  matchupDefenderName={dossier?.name}
                  activeReplay={activeReplay}
                  replayTime={replayTime}
                  onSelectReplay={handleOpenReplay}
                />
              )}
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

        {/* RIGHT COLUMN */}
        <section className="lg:col-span-4 h-[720px]">
          {dossier && mapSection ? (
            <EvidencePanel
              tab={panelTab}
              onTabChange={handleTabChange}
              teamName={dossier.name}
              isSelfScout={mode === "self"}
              mapSection={mapSection}
              side={side}
              selectedWeapon={selectedWeapon}
              onSelectWeapon={setSelectedWeapon}
              selectedSetupId={selectedSetupId}
              onSelectSetup={setSelectedSetupId}
              jointBelief={jointBelief}
              signalEvidence={signalEvidence}
              onToggleSignalEvidence={(sigId, next) => {
                setSignalEvidence((prev) => ({ ...prev, [sigId]: next }));
                setActiveLayer("tells");
              }}
              onResetSignalEvidence={() => setSignalEvidence({})}
              routeTargetSite={routeTargetSite}
              onRouteTargetSiteChange={setRouteTargetSite}
              routeComparison={routeComparison}
              onResetRouteStart={() => setRouteStartWorld(null)}
              availableSites={availableSites}
              wargameTool={wargameTool}
              onSelectWargameTool={setWargameTool}
              counterUtil={counterUtil}
              onRemoveCounterUtil={(id) => {
                setCounterUtil((prev) => prev.filter((u) => u.id !== id));
                setAutoUtilRecs([]);
              }}
              onClearCounterUtil={() => {
                setCounterUtil([]);
                setAutoUtilRecs([]);
              }}
              customWaypoints={customWaypoints}
              onClearCustomWaypoints={() => setCustomWaypoints([])}
              onAutoOptimizeUtil={handleAutoOptimizeUtil}
              autoUtilRecs={autoUtilRecs}
              timingDeltaSec={timingDeltaSec}
              onTimingDeltaChange={setTimingDeltaSec}
              wargameEval={wargameEval}
              stackelberg={stackelberg}
              matchupAttackerSection={attackerMapSection}
              matchupDefenderSection={mapSection}
              matchupAttackerName={attackerDossier?.name}
              matchupDefenderName={dossier.name}
              onJumpFocus={handleJumpFocus}
              onOpenReplay={handleOpenReplay}
              damageCalibration={index.damageCalibration}
              walkforward={index.walkforward}
              corpus={index.corpus}
            />
          ) : (
            <div className="h-full rounded-xl border border-slate-800 bg-slate-950/70 flex items-center justify-center text-xs font-mono text-slate-500">
              Select team & map to inspect causal scouting intelligence.
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
