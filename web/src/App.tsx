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
import { runAdversarial5v5MonteCarlo } from "./utils/monteCarlo5v5";
import { runCoEvolutionArmsRace, type CoEvolutionArmsRaceResult } from "./utils/coevolution";
import { forkRealProRound, type ForkInterventionKind, type ParallelRealityForkResult } from "./utils/timelineFork";
import { compileTacticalCommand } from "./utils/tacticalCompiler";
import { exportVectorScoutCardPng } from "./utils/scoutCard";
import { computeBo3VetoPlan } from "./utils/seriesVeto";
import { Bo3VetoDrawer } from "./components/Bo3VetoDrawer";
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
    label: "3D War-Table",
    hint: "Textured Riot 3D floor + 3D utility arcs + 3D Smoke-clipped 4D Op lasers",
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
    label: "Wargame + Nash",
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
  const [coEvoResult, setCoEvoResult] = useState<CoEvolutionArmsRaceResult | null>(null);
  const [activeFork, setActiveFork] = useState<ParallelRealityForkResult | null>(null);
  const [cmdInput, setCmdInput] = useState<string>("");
  const [cmdToast, setCmdToast] = useState<string | null>(null);
  const [briefChapter, setBriefChapter] = useState<number>(0);

  // v6 3D Hologram War-Table & 60-Second Stage Timeout Commander state
  const [view3D, setView3D] = useState<boolean>(false);
  const [timeoutOpen, setTimeoutOpen] = useState<boolean>(false);
  const [vetoOpen, setVetoOpen] = useState<boolean>(false);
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
    if (attackerTeamId) {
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

  // Live Multi-Signal Joint Bayesian Belief evaluation (<1ms)
  const jointBelief = useMemo(
    () => evaluateJointBelief(mapSection?.jointBayes, signalEvidence),
    [mapSection, signalEvidence]
  );

  // Live 2.5D Threat Field & Dijkstra Anti-Strat Route computation (<4ms, coupled to Joint Bayes!)
  const threatField = useMemo(() => {
    if (!mapData || !mapSection || activeLayer !== "route") return null;
    return buildThreatField(mapData, mapSection, timeFilter, jointBelief.sitePosteriors);
  }, [mapData, mapSection, activeLayer, view3D, timeFilter, jointBelief]);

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

  // v10 Closed-Loop 5v5 Adaptive Defender Rotation Monte-Carlo Simulator
  const monteCarlo5v5 = useMemo(() => {
    if (!mapData || !mapSection || !wargameEval) return null;
    const execPath =
      customWaypoints.length >= 2
        ? customWaypoints
        : wargameEval.counterfactualRoute.directRoute.pathWorld;
    return runAdversarial5v5MonteCarlo(mapData, mapSection, execPath, counterUtil, 160);
  }, [mapData, mapSection, wargameEval, customWaypoints, counterUtil]);

  const rawRealReplay =
    mapSection && activeReplayId && activeReplayId !== "sim-coevo-survivor" && activeReplayId !== "sim-5v5-live"
      ? mapSection.replays[activeReplayId] || null
      : null;

  const activeReplay =
    activeFork && rawRealReplay
      ? activeFork.forkedReplay
      : activeReplayId === "sim-coevo-survivor"
      ? coEvoResult?.survivorPlayableReplay || null
      : activeReplayId === "sim-5v5-live"
      ? monteCarlo5v5?.playableSimReplay || null
      : rawRealReplay;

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

  const handleRunCoEvo = () => {
    if (!mapData || !mapSection || !wargameEval) return;
    const execPath =
      customWaypoints.length >= 2
        ? customWaypoints
        : wargameEval.counterfactualRoute.directRoute.pathWorld;
    const res = runCoEvolutionArmsRace(mapData, mapSection, execPath, counterUtil);
    setCoEvoResult(res);
  };

  useEffect(() => {
    if (briefChapter <= 0 || !mapData || !mapSection) return;
    if (briefChapter === 1) {
      setView3D(true);
      setActiveLayer("setups");
      setPanelTab("tells");
      setCmdToast("DIRECTOR CH 1/4: Opponent Setup Alpha + Empirical Bayes Weak-Site Exploit");
    } else if (briefChapter === 2) {
      setView3D(true);
      setActiveLayer("wargame");
      setPanelTab("wargame");
      handleAutoOptimizeUtil();
      setCmdToast("DIRECTOR CH 2/4: Submodular 3-Utility Smoke/Clear Cut on 3D War-Table");
    } else if (briefChapter === 3) {
      setView3D(true);
      handleRunCoEvo();
      setCmdToast("DIRECTOR CH 3/4: 6-Gen Red-vs-Blue Co-Evolutionary Arms Race -> Nash Survivor!");
    } else if (briefChapter === 4) {
      const firstRp = Object.values(mapSection.replays)[0];
      if (firstRp) {
        setActiveReplayId(firstRp.replayId);
        const fk = forkRealProRound(mapData, mapSection, firstRp, 4, "smoke_kill_angle", counterUtil);
        setActiveFork(fk);
        setReplayTime(3.2);
        setIsPlaying(true);
      }
      setCmdToast("DIRECTOR CH 4/4: Real GRID Pro Round Parallel Reality Fork LIVE in 3D!");
    }
    const timer = window.setTimeout(() => {
      setBriefChapter((c) => (c > 0 && c < 4 ? c + 1 : 0));
    }, 5500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [briefChapter]);

  const handleRunCommand = (rawText?: string) => {
    const q = (rawText ?? cmdInput).trim();
    if (!index || !q) return;
    const plan = compileTacticalCommand(q, index);
    setCmdToast(plan.summary);
    for (const act of plan.actions) {
      if (act.type === "SET_TEAM" && act.value) setTeamId(act.value);
      else if (act.type === "SET_MAP" && act.value) handleMapChange(act.value);
      else if (act.type === "SET_MODE" && act.value) handleModeSwitch(act.value as "opponent" | "self" | "matchup");
      else if (act.type === "SET_LAYER" && act.value) {
        setActiveLayer(act.value as ActiveLayer);
        if (["wargame", "tells", "route", "setups", "operator", "matchup"].includes(act.value)) {
          setPanelTab(act.value as PanelTab);
        }
      } else if (act.type === "SET_VIEW_3D") setView3D(act.value === "true");
      else if (act.type === "AUTO_OPTIMIZE_KIT") setPendingAutoOpt(true);
      else if (act.type === "RUN_COEVO") {
        setActiveLayer("wargame");
        setPanelTab("wargame");
        window.setTimeout(() => handleRunCoEvo(), 60);
      } else if (act.type === "PLAY_5V5_SIM") {
        setActiveLayer("wargame");
        setPanelTab("wargame");
        window.setTimeout(() => handleOpenReplay("sim-5v5-live"), 80);
      } else if (act.type === "OPEN_VETO") {
        setVetoOpen(true);
      } else if (act.type === "OPEN_PROOF") {
        setPanelTab("backtest");
      } else if (act.type === "EXPORT_CARD") {
        if (dossier && mapSection) exportVectorScoutCardPng(dossier, mapSection, wargameEval);
      } else if (act.type === "OPEN_TIMEOUT") {
        if (act.economy) setEnemyEconomy(act.economy);
        setTimeoutOpen(true);
      } else if (act.type === "FORK_FIRST_REPLAY" && mapSection && mapData) {
        const firstRp = Object.values(mapSection.replays)[0];
        if (firstRp) {
          setActiveReplayId(firstRp.replayId);
          const fk = forkRealProRound(mapData, mapSection, firstRp, act.forkSec ?? 4, act.forkKind ?? "smoke_kill_angle", counterUtil);
          setActiveFork(fk);
          setReplayTime(Math.max(0, (act.forkSec ?? 4) - 0.8));
          setIsPlaying(true);
        }
      }
    }
  };

  const handleForkReality = (kind: ForkInterventionKind) => {
    if (!mapData || !mapSection || !rawRealReplay) return;
    const forkSec = Math.max(1, Math.min(16, Math.round(replayTime)));
    const res = forkRealProRound(mapData, mapSection, rawRealReplay, forkSec, kind, counterUtil);
    setActiveFork(res);
    setReplayTime(Math.max(0, forkSec - 0.8));
    setIsPlaying(true);
  };

  const handleOpenReplay = (replayId: string) => {
    setActiveFork(null);
    if (replayId === "sim-coevo-survivor") {
      if (!coEvoResult?.survivorPlayableReplay) return;
      setActiveReplayId("sim-coevo-survivor");
      setReplayTime(0);
      setIsPlaying(true);
      return;
    }
    if (replayId === "sim-5v5-live") {
      if (!monteCarlo5v5?.playableSimReplay) return;
      setActiveReplayId("sim-5v5-live");
      setReplayTime(0);
      setIsPlaying(true);
      return;
    }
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
    setCoEvoResult(null);
    setActiveFork(null);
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
    <div className="min-h-screen flex flex-col bg-[#090B0E] text-[#E5E7EB]">
      {/* VCT MASTERS MATTE TACTICAL HEADER */}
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
                    onClick={() => setPanelTab("backtest")}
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
              onClick={() => handleModeSwitch("opponent")}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "opponent" ? "bg-[#FF4655] text-white" : "text-[#9CA3AF] hover:text-white"
              }`}
            >
              <Eye className="w-3.5 h-3.5" /> Scout Opp
            </button>
            <button
              onClick={() => handleModeSwitch("self")}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition flex items-center gap-1.5 ${
                mode === "self" ? "bg-[#E5E7EB] text-[#090B0E]" : "text-[#9CA3AF] hover:text-white"
              }`}
            >
              <Shield className="w-3.5 h-3.5" /> C9 Self-Scout
            </button>
            <button
              onClick={() => handleModeSwitch("matchup")}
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
                  onChange={(e) => setAttackerTeamId(e.target.value)}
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
                  onClick={handleSwapMatchupSides}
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
              onChange={(e) => setTeamId(e.target.value)}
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
              onChange={(e) => handleMapChange(e.target.value)}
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
                  onClick={() => {
                    setSide("defender");
                    setSelectedAbility(null);
                  }}
                  className={`px-2 py-1 rounded text-xs font-semibold transition ${
                    side === "defender" ? "bg-[#E5E7EB] text-[#090B0E]" : "text-[#9CA3AF] hover:text-white"
                  }`}
                >
                  DEF
                </button>
                <button
                  onClick={() => {
                    setSide("attacker");
                    setSelectedAbility(null);
                  }}
                  className={`px-2 py-1 rounded text-xs font-semibold transition ${
                    side === "attacker" ? "bg-[#FF4655] text-white" : "text-[#9CA3AF] hover:text-white"
                  }`}
                >
                  ATK
                </button>
              </div>
            )}

            <button
              onClick={() => setTimeoutOpen(true)}
              disabled={!mapSection}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#FF4655] hover:bg-[#E13B49] text-white text-xs font-bold transition disabled:opacity-40"
              title="Open 60-Second Live Stage Timeout Call-Card + Voice IGL Script"
            >
              <Timer className="w-3.5 h-3.5" /> 60s Timeout
            </button>

            <button
              onClick={() => setView3D((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold transition ${
                view3D
                  ? "bg-[#E5E7EB] border-[#E5E7EB] text-[#090B0E]"
                  : "bg-[#111419] hover:border-[#4B5563] border-[#262C36] text-[#E5E7EB]"
              }`}
              title="Switch between 2D Tactical Minimap and 3D Extruded Hologram War-Table"
            >
              <Box className="w-3.5 h-3.5" /> {view3D ? "2D Map" : "3D Table"}
            </button>

            <button
              onClick={handleExportBrief}
              disabled={!mapSection}
              className="p-1.5 rounded-md bg-[#111419] hover:border-[#4B5563] border border-[#262C36] text-[#9CA3AF] hover:text-white transition disabled:opacity-40"
              title="Export 1-Click Coach Pre-Match Brief (.md)"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => dossier && mapSection && exportVectorScoutCardPng(dossier, mapSection, wargameEval)}
              disabled={!mapSection}
              className="px-2 py-1 rounded-md bg-[#111419] hover:border-[#FF4655] border border-[#262C36] text-[11px] font-mono font-bold text-white/85 hover:text-white transition disabled:opacity-40"
              title="Export 1600x900 Stage Coaching Call-Sheet (.PNG) for iPad / Slack"
            >
              Card .PNG
            </button>

            <button
              onClick={() => setVetoOpen(true)}
              disabled={!dossier || !attackerDossier}
              className="px-2.5 py-1 rounded-md bg-[#00AEFF]/15 hover:bg-[#00AEFF]/25 border border-[#00AEFF]/50 text-[11px] font-mono font-bold text-[#7AD6FF] hover:text-white transition disabled:opacity-40"
              title="Open Multi-Map Bo3 Series Veto & Ban/Pick Advisor (Cloud9 vs Opponent)"
            >
              Bo3 Veto
            </button>

            <button
              onClick={() => setBriefChapter((c) => (c > 0 ? 0 : 1))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-mono font-bold transition ${
                briefChapter > 0
                  ? "bg-[#10B981] border-[#10B981] text-[#080A0F] animate-pulse"
                  : "bg-[#111419] hover:border-[#10B981] border-[#262C36] text-[#10B981]"
              }`}
              title="Launch Autonomous 4-Chapter 3D Broadcast Coach Director"
            >
              {briefChapter > 0 ? `■ Ch ${briefChapter}/4` : "▶ Auto-Brief"}
            </button>
            <button
              onClick={() => setWorkflowOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#111419] hover:border-[#4B5563] border border-[#262C36] text-[#9CA3AF] hover:text-white text-xs font-mono transition"
              title="Inspect JetBrains IDE + Junie + Shift-Left Physics Gates"
            >
              <Cpu className="w-3.5 h-3.5" /> MCP
            </button>
          </div>
        </div>

        {/* MINIMAL SCENARIO RIBBON */}
        <div className="border-t border-[#171B22] bg-[#0D1015]">
          <div className="max-w-[1640px] mx-auto px-5 py-1.5 flex items-center gap-2 overflow-x-auto">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#6B7280] shrink-0">
              Presets
            </span>
            {PRESET_SCENARIOS.slice(0, 3).map((sc) => (
              <button
                key={sc.id}
                onClick={() => handleApplyScenario(sc)}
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
              value={PRESET_SCENARIOS.slice(3).some((sc) => sc.id === activeScenarioId) ? (activeScenarioId ?? "") : ""}
              onChange={(e) => {
                const sc = PRESET_SCENARIOS.find((x) => x.id === e.target.value);
                if (sc) handleApplyScenario(sc);
              }}
              className="px-2 py-0.5 rounded bg-[#080A0F] border border-[#262C36] text-[11px] font-mono text-[#9CA3AF] hover:text-white outline-none"
            >
              <option value="">More Scenarios ▾</option>
              {PRESET_SCENARIOS.slice(3).map((sc) => (
                <option key={sc.id} value={sc.id}>{sc.label}</option>
              ))}
            </select>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunCommand();
              }}
              className="ml-auto flex items-center gap-1.5 shrink-0"
            >
              <input
                value={cmdInput}
                onChange={(e) => setCmdInput(e.target.value)}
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
              <button onClick={() => setCmdToast(null)} className="text-white/45 hover:text-white shrink-0">
                ×
              </button>
            </div>
          )}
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

      {/* FULL-VIEWPORT 2-PANE TACTICAL STUDIO (VCT MASTERS / RIB.GG ARCHITECTURE) */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-[calc(100vh-88px)] bg-[#080A0F]">
        {/* PRIMARY UNOBSTRUCTED MAP / 3D WAR-TABLE STAGE */}
        <section className="relative flex-1 flex flex-col justify-between px-6 py-4 bg-[radial-gradient(ellipse_at_center,_rgba(255,70,85,0.06)_0%,_rgba(8,10,15,1)_68%)]">
          {/* FLOATING TOP TELEMETRY RIBBON */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            {dossier && mapSection && (
              <div>
                <div className="flex items-baseline gap-3">
                  <h2 className="font-display text-3xl font-black tracking-wide uppercase text-white leading-none">
                    {dossier.name}
                  </h2>
                  <span className="font-display text-2xl font-bold uppercase text-[#FF4655] leading-none">
                    {mapSection.map}
                  </span>
                </div>
                <div className="flex items-center gap-4 mt-1 text-xs font-mono text-white/55">
                  <span>
                    DEF <strong className="text-white">{Math.round(mapSection.defWinRate * 100)}%</strong> ({mapSection.defRounds}r)
                  </span>
                  <span>
                    ATK <strong className="text-white">{Math.round(mapSection.atkWinRate * 100)}%</strong> ({mapSection.atkRounds}r)
                  </span>
                  <span>{mapSection.games} maps · Patch {mapSection.patches.slice(-2).join("/")}</span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <div className="flex items-center bg-black/50 border border-white/10 rounded p-0.5">
                <button
                  onClick={() => setPatchEra("all")}
                  className={`px-2 py-0.5 rounded transition ${patchEra === "all" ? "bg-white text-[#080A0F] font-bold" : "text-white/55 hover:text-white"}`}
                >
                  All
                </button>
                <button
                  onClick={() => setPatchEra("recent")}
                  className={`px-2 py-0.5 rounded transition ${patchEra === "recent" ? "bg-white text-[#080A0F] font-bold" : "text-white/55 hover:text-white"}`}
                >
                  Recent
                </button>
              </div>

              <div className="flex items-center bg-black/50 border border-white/10 rounded p-0.5">
                {(["all", "pre", "0-20s", "20-40s", "40s+"] as const).map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTimeFilter(tf)}
                    className={`px-2 py-0.5 rounded transition ${
                      timeFilter === tf ? "bg-white text-[#080A0F] font-bold" : "text-white/55 hover:text-white"
                    }`}
                  >
                    {tf === "all" ? "ALL" : tf === "pre" ? "PRE" : tf}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setShowCallouts((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border transition ${
                  showCallouts ? "bg-white/10 border-white/30 text-white" : "bg-black/40 border-white/10 text-white/45"
                }`}
              >
                <MapPin className="w-3 h-3" /> Callouts
              </button>
            </div>
          </div>

          {/* CENTER MASSIVE TACTICAL CANVAS */}
          <div className="flex-1 flex flex-col items-center justify-center my-2">
            {loadingTeam || !mapData || !mapSection ? (
              <div className="w-full max-w-[660px] aspect-square flex flex-col items-center justify-center gap-2 text-white/50 font-mono text-xs">
                <Crosshair className="w-6 h-6 text-[#FF4655] animate-spin" />
                Aligning official Riot minimap & 2.5D threat field...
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
                  <div className="w-full max-w-[680px]">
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
                  </div>
                )}
                {activeReplay && (
                  <div className="w-full max-w-[680px]">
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
                      isRealProReplay={Boolean(rawRealReplay)}
                      activeFork={activeFork}
                      onForkReality={handleForkReality}
                      onExitFork={() => setActiveFork(null)}
                      onClose={() => {
                        setActiveReplayId(null);
                        setIsPlaying(false);
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {/* ABILITY FILTER PILLS (VISIBLE IN PLACEABLES / UTILITY LAYER) */}
          {(activeLayer === "placeable" || activeLayer === "utility") && displayedAbilityButtons.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-2">
              <span className="text-[10px] font-mono text-white/45 uppercase mr-1">Filter Ability:</span>
              <button
                onClick={() => setSelectedAbility(null)}
                className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition ${
                  selectedAbility === null ? "bg-white text-[#080A0F] font-bold" : "bg-white/[0.05] text-white/65 hover:text-white"
                }`}
              >
                All ({displayedAbilityButtons.length})
              </button>
              {displayedAbilityButtons.slice(0, 10).map((u) => (
                <button
                  key={u.ability}
                  onClick={() => setSelectedAbility((prev) => (prev === u.ability ? null : u.ability))}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition ${
                    selectedAbility === u.ability
                      ? "bg-[#FF4655] text-white font-bold"
                      : "bg-white/[0.05] text-white/70 hover:bg-white/[0.1]"
                  }`}
                >
                  {u.displayName} ({u.totalCasts})
                </button>
              ))}
            </div>
          )}

          {/* FLOATING BOTTOM LAYER DOCK + 20s REPLAY FILMSTRIP */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["wargame", "Wargame"],
                  ["placeable", "Placeables"],
                  ["tells", "Joint Bayes"],
                  ["route", "Anti-Strat"],
                  ["operator", "4D Operator"],
                  ["setups", "Def Setups"],
                ] as const
              ).map(([id, title]) => (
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
                  className={`px-3 py-1.5 rounded text-xs font-mono font-semibold transition ${
                    activeLayer === id
                      ? "bg-[#FF4655] text-white"
                      : "bg-white/[0.05] text-white/65 hover:text-white hover:bg-white/[0.1]"
                  }`}
                >
                  {title}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[10px] font-mono text-white/40 uppercase mr-1 flex items-center gap-1 shrink-0">
                <Activity className="w-3 h-3 text-[#10B981]" /> Replays
              </span>
              {availableReplays.slice(0, 4).map((rp) => (
                <button
                  key={rp.replayId}
                  onClick={() => handleOpenReplay(rp.replayId)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono whitespace-nowrap transition ${
                    activeReplayId === rp.replayId
                      ? "bg-white text-[#080A0F] font-bold"
                      : "bg-white/[0.04] text-white/70 hover:bg-white/[0.09] hover:text-white"
                  }`}
                >
                  <PlayCircle className="w-3 h-3" />
                  R{rp.roundNum} {rp.opponent}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* RIGHT SINGLE-SURFACE ARCHITECTURAL COMMAND INSPECTOR */}
        <aside className="w-full lg:w-[440px] shrink-0 border-l border-white/10 h-[calc(100vh-88px)]">
          {dossier && mapSection ? (
            <EvidencePanel
              tab={panelTab}
              onTabChange={handleTabChange}
              teamId={dossier.teamId}
              teamName={dossier.name}
              allTeams={index.teams}
              onSelectTwinTeam={(tid) => { setTeamId(tid); setMode("opponent"); setPanelTab("callouts"); }}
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
              onSelectWargameTool={(t) => {
                setWargameTool(t);
                setActiveLayer("wargame");
                setView3D(false);
              }}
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
              monteCarlo={monteCarlo5v5}
              onPlaySim5v5={() => handleOpenReplay("sim-5v5-live")}
              coEvo={coEvoResult}
              onRunCoEvo={handleRunCoEvo}
              onPlayCoEvoSurvivor={() => {
                setView3D(true);
                handleOpenReplay("sim-coevo-survivor");
              }}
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
            <div className="h-full bg-[#0C0F15] flex items-center justify-center text-xs font-mono text-white/40">
              Select team & map to inspect scouting intelligence.
            </div>
          )}
        </aside>
      </main>
      {vetoOpen && attackerDossier && dossier && (
        <Bo3VetoDrawer
          plan={computeBo3VetoPlan(attackerDossier, dossier)}
          onSelectMap={(m) => {
            if (dossier.maps[m]) {
              setMapName(m);
              setPanelTab("callouts");
            }
          }}
          onClose={() => setVetoOpen(false)}
        />
      )}
    </div>
  );
}
