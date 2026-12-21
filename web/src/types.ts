export interface CorpusMeta {
  seriesCount: number;
  gamesCount: number;
  roundsCount: number;
  utilityCastsCount: number;
  mapsCount: number;
  teamsInCatalog: number;
  topPatches: string[];
  topEvents: string[];
}

export interface DamageCalibEntry {
  weights: number[];
  trainSamples: number;
  holdoutSamples: number;
  holdoutMaeMeters: number;
  holdoutMedianMeters: number;
  baselineMaeMeters: number;
  medianDistMeters: number;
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
}

export interface AbilityTaxonomyEntry {
  displayName: string;
  agent: string;
  role: string;
  category: string;
  maxRangeMeters: number;
  damageCalibratable: boolean;
}

export interface VectorScoutIndex {
  generatedAt: string;
  corpus: CorpusMeta;
  damageCalibration: Record<string, DamageCalibEntry>;
  maps: string[];
  teams: TeamIndexEntry[];
  abilityTaxonomy: Record<string, AbilityTaxonomyEntry>;
}

export interface MapData {
  map: string;
  displayName: string;
  positionSamples: number;
  plantSamples: number;
  gridSize: number;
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
  replayId?: string | null;
}

export interface WeaponProfile {
  weapon: string;
  buyRounds: number;
  totalRounds: number;
  buyRate: number;
  buyCI: [number, number];
  winRateWith: number;
  winRateWithout: number;
  winRateDelta: number;
  holders: Array<{
    player: string;
    buyRounds: number;
    kills: number;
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

export interface CoachCallout {
  id: string;
  tag: string;
  severity: "high" | "medium";
  headline: string;
  evidence: string;
  counter: string;
  replayId?: string | null;
  focus: {
    layer: "placeable" | "setups" | "operator" | "utility";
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
  defWinRate: number;
  defWinCI: [number, number];
  atkRounds: number;
  atkWinRate: number;
  atkWinCI: [number, number];
  patches: string[];
  events: string[];
  topAgents: string[];
  utility: {
    defender: UtilityAbilityLayer[];
    attacker: UtilityAbilityLayer[];
  };
  defensiveSetups: DefensiveSetup[];
  weapons: {
    defender: Record<string, WeaponProfile>;
    attacker: Record<string, WeaponProfile>;
  };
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

export type ActiveLayer = "placeable" | "utility" | "operator" | "setups";
export type TimeFilter = "all" | "pre" | "0-20s" | "20-40s" | "40s+";
