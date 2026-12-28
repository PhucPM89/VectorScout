export interface CorpusMeta {
  seriesCount: number;
  gamesCount: number;
  roundsCount: number;
  utilityCastsCount: number;
  mapsCount: number;
  teamsInCatalog: number;
  placeableHitAudit?: Record<string, number>;
  physicsGateSummary?: { passed: number; rejected: number; minGainMeters: number };
  topPatches: string[];
  topEvents: string[];
}

export interface WalkforwardCalibrationBin {
  bin: string;
  count: number;
  predictedMean: number;
  observedRate: number;
}

export interface WalkforwardReport {
  methodology: string;
  teamMapSplitsEvaluated: number;
  unseenFutureGames: number;
  unseenFutureDefRounds: number;
  weakSitePrediction: {
    totalSitePredictions: number;
    naivePriorBrier: number;
    rawMleBrier: number;
    empiricalBayesBrier: number;
    brierSkillScorePct: number;
    naivePriorLogLoss: number;
    empiricalBayesLogLoss: number;
    top1PriorAccuracy: number;
    top1ModelAccuracy: number;
    top1EvalRounds: number;
    expectedCalibrationError: number;
    beatsNaivePrior: boolean;
    beatsRawMle: boolean;
    calibrationCurve: WalkforwardCalibrationBin[];
  };
  placeableHotzonePrecisionAt3: {
    unseenCastsEvaluated: number;
    hitWithin450cm: number;
    precisionAt3: number;
    randomWalkableBaseline: number;
    liftVsRandom: number;
  };
  operatorZoneTop2Prediction: {
    unseenOpRounds: number;
    top2HitRate: number;
    uniformBaseline: number;
    liftVsUniform: number;
  };
}

export interface DamageCalibEntry {
  weights: number[];
  trainSamples: number;
  holdoutSamples: number;
  holdoutMaeMeters: number;
  holdoutMedianMeters: number;
  baselineMaeMeters: number;
  gainMeters?: number;
  medianDistMeters: number;
  gatePassed?: boolean;
  rejectionReason?: string;
}

export interface TeamIndexEntry {
  teamId: string;
  name: string;
  isCloud9: boolean;
  circuit: "VCT Tier 1" | "Game Changers";
  games: number;
  rounds: number;
  maps: string[];
  events: string[];
  patches: string[];
  behavioralDna?: number[];
  dnaRaw?: number[];
  pca2d?: [number, number];
}

export interface AbilityTaxonomyEntry {
  displayName: string;
  agent: string;
  role: string;
  category: string;
  maxRangeMeters: number;
  damageCalibratable: boolean;
  isThrownPlaceable?: boolean;
}

export interface VectorScoutIndex {
  version?: string;
  generatedAt: string;
  corpus: CorpusMeta;
  walkforward?: WalkforwardReport;
  damageCalibration: Record<string, DamageCalibEntry>;
  maps: string[];
  teams: TeamIndexEntry[];
  abilityTaxonomy: Record<string, AbilityTaxonomyEntry>;
}

export interface MapCalloutPoint {
  name: string;
  superRegion: string;
  region: string;
  x: number;
  y: number;
}

export interface MapMinimapMeta {
  image: string;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
  alignmentHitRate: number;
}

export interface MapData {
  map: string;
  displayName: string;
  positionSamples: number;
  elevationSamples?: number;
  elevationSpanMeters?: number;
  plantSamples: number;
  gridSize: number;
  physicsGridSize?: number;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  walkableHex: string[];
  wallHex: string[];
  landmarks: {
    sites: Record<string, { x: number; y: number }>;
    defenderSpawn: { x: number; y: number };
    attackerSpawn: { x: number; y: number };
    mid: { x: number; y: number };
    callouts?: MapCalloutPoint[];
    minimap?: MapMinimapMeta;
  };
}

export interface UtilityCluster {
  cx: number;
  cy: number;
  ox: number;
  oy: number;
  ux: number;
  uy: number;
  zone: string;
  castCount: number;
  roundsUsed: number;
  totalRounds: number;
  rate: number;
  recentRounds?: number;
  recentTotal?: number;
  recentRate?: number;
  driftDelta?: number;
  ci: [number, number];
  hitType: "wall" | "floor" | "range_cap" | "damage_calibrated" | "aim_corridor" | "origin";
  topPlayer: string;
  share5Hz: number;
  preRoundShare: number;
  buckets: Record<string, number>;
  replayId?: string | null;
}

export interface UtilityAbilityLayer {
  ability: string;
  displayName: string;
  agent: string;
  role: string;
  category: string;
  totalCasts: number;
  damageCalibratedMaeM?: number | null;
  clusters: UtilityCluster[];
}

export interface DefensiveSetup {
  id: string;
  label: string;
  rounds: number;
  recentRounds?: number;
  totalDefRounds: number;
  frequency: number;
  freqCI: [number, number];
  defWinRate: number;
  defWinCI: [number, number];
  anchors: Array<{ x: number; y: number; zone: string; topAgent: string }>;
  signatureUtility: Array<{
    ability: string;
    displayName: string;
    zone: string;
    roundsUsed: number;
    rate: number;
    px: number;
    py: number;
  }>;
  counterStrat: string;
  replayId?: string | null;
}

export interface SitePosterior {
  prior: number;
  posterior: number;
  lift: number;
  delta: number;
  k: number;
  n: number;
  ci: [number, number];
}

export interface BayesianTell {
  id: string;
  ability: string;
  displayName: string;
  agent: string;
  zone: string;
  observedRounds: number;
  totalDefRounds: number;
  targetWeakSite: string;
  prior: number;
  posterior: number;
  lift: number;
  delta: number;
  k: number;
  n: number;
  ci: [number, number];
  sitePosteriors: Record<string, SitePosterior>;
  setupShift?: {
    setupId: string;
    prior: number;
    posterior: number;
    k: number;
    n: number;
  } | null;
  opPosterior?: {
    zone: string;
    rate: number;
    k: number;
    n: number;
  } | null;
  defWinRate: number;
  iglCall: string;
  replayId?: string | null;
}

export interface BayesianTellsSection {
  totalDefRounds: number;
  priors: Record<string, number>;
  tells: BayesianTell[];
}

export interface JointBayesSignal {
  id: string;
  ability: string;
  displayName: string;
  agent: string;
  zone: string;
  observedRounds: number;
  baseRate: number;
  topSite: string;
  singleLift: number;
  direction?: "WEAKENS" | "STACKS";
  logOddsPresent: Record<string, number>;
  logOddsAbsent: Record<string, number>;
  replayId?: string | null;
}

export interface JointBayesModel {
  nTrain: number;
  alpha: number;
  damp: number;
  priors: Record<string, number>;
  signals: JointBayesSignal[];
}

export interface WeaponSightline {
  sx: number;
  sy: number;
  vx: number;
  vy: number;
  t: number;
  bucket: string;
  player: string;
  zone: string;
  isKill: boolean;
  kind?: "kill" | "tag" | "death" | "hold";
  isRecent?: boolean;
  replayId?: string | null;
}

export interface WeaponProfile {
  weapon: string;
  buyRounds: number;
  recentBuyRounds?: number;
  recentTotalRounds?: number;
  totalRounds: number;
  buyRate: number;
  recentBuyRate?: number;
  buyCI: [number, number];
  fullPresenceCoverage?: number;
  killOnlyCoverage?: number;
  kindCounts?: Record<string, number>;
  winRateWith: number;
  winRateWithout: number;
  winRateDelta: number;
  holders: Array<{
    player: string;
    buyRounds: number;
    kills: number;
    deaths?: number;
    holds?: number;
    earlyEvents: number;
    midEvents: number;
    lateEvents: number;
    aggressiveEarlyPct: number;
  }>;
  transferCount: number;
  transfers: Array<{
    from: string;
    to: string;
    t: number;
    zone: string;
    roundNum: number;
    replayId?: string | null;
  }>;
  zoneTiming: Array<{
    zone: string;
    "0-20s": number;
    "20-40s": number;
    "40s+": number;
    total: number;
  }>;
  sightlines: WeaponSightline[];
}

export interface AttackSiteProfile {
  plants: number;
  share: number;
  winRate: number;
  winCI: [number, number];
  cx: number;
  cy: number;
}

export interface AttackProfile {
  totalPlants: number;
  plantRate: number;
  sites: Record<string, AttackSiteProfile>;
}

export interface CoachCallout {
  id: string;
  tag: string;
  severity: "high" | "medium";
  headline: string;
  evidence: string;
  counter: string;
  replayId?: string | null;
  focus: {
    layer: ActiveLayer;
    ability?: string;
    setupId?: string;
    weapon?: string;
    side?: "defender" | "attacker";
  };
}

export interface MiniReplay {
  replayId: string;
  seriesId: string;
  opponent: string;
  event: string;
  patch: string;
  roundNum: number;
  teamSide: "defender" | "attacker";
  won: boolean;
  winType: string;
  score: string;
  players: Record<string, { name: string; agent: string; tid: string; side: "defender" | "attacker" }>;
  tracks: Record<string, Array<[number, number, number]>>;
  casts: Array<{
    t: number;
    tid: string;
    side: string;
    ab: string;
    cat: string;
    ox: number;
    oy: number;
    px: number;
    py: number;
    vx: number;
    vy: number;
  }>;
  kills: Array<{
    t: number;
    killerTid: string;
    killerPid: string;
    kx: number;
    ky: number;
    victimPid: string;
    vx: number;
    vy: number;
    weapon: string;
  }>;
  plant?: { x: number; y: number; t: number } | null;
}

export interface TeamMapSection {
  map: string;
  games: number;
  defRounds: number;
  recentDefRounds?: number;
  defWinRate: number;
  defWinCI: [number, number];
  atkRounds: number;
  recentAtkRounds?: number;
  atkWinRate: number;
  atkWinCI: [number, number];
  patches: string[];
  recentPatches?: string[];
  events: string[];
  topAgents: string[];
  placeableHitAudit?: Record<string, number>;
  utility: {
    defender: UtilityAbilityLayer[];
    attacker: UtilityAbilityLayer[];
  };
  defensiveSetups: DefensiveSetup[];
  bayesianTells?: BayesianTellsSection;
  jointBayes?: JointBayesModel;
  weapons: {
    defender: Record<string, WeaponProfile>;
    attacker: Record<string, WeaponProfile>;
  };
  attackProfile?: AttackProfile;
  callouts: CoachCallout[];
  replays: Record<string, MiniReplay>;
}

export interface TeamDossier {
  teamId: string;
  name: string;
  summary: {
    games: number;
    gameWins: number;
    rounds: number;
    events: string[];
    patches: string[];
  };
  maps: Record<string, TeamMapSection>;
}

export type ActiveLayer = "placeable" | "utility" | "operator" | "setups" | "tells" | "route" | "wargame" | "matchup";
export type TimeFilter = "all" | "pre" | "0-20s" | "20-40s" | "40s+";
export type PatchEra = "all" | "recent";
export type SignalEvidenceState = "neutral" | "spotted" | "absent";
