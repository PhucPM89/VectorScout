#!/usr/bin/env node
/**
 * VectorScout MCP Server (Model Context Protocol over stdio JSON-RPC 2.0)
 * Plugs directly into JetBrains AI Assistant, Junie, WebStorm, and PyCharm so
 * esports analysts and developers can query live GRID-derived tactical intelligence
 * directly inside their IDE with zero API keys and zero raw GRID data leakage.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../web/public/data");

const indexData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "index.json"), "utf8"));
const teamCache = new Map();

function loadTeam(teamId) {
  const key = String(teamId);
  if (teamCache.has(key)) return teamCache.get(key);
  const p = path.join(DATA_DIR, "teams", `${key}.json`);
  if (!fs.existsSync(p)) return null;
  const data = JSON.parse(fs.readFileSync(p, "utf8"));
  teamCache.set(key, data);
  return data;
}

function sigmoid(x) {
  const c = Math.max(-18, Math.min(18, x));
  return 1 / (1 + Math.exp(-c));
}
function logit(p) {
  const c = Math.max(1e-4, Math.min(1 - 1e-4, p));
  return Math.log(c / (1 - c));
}

function resolveTeamId(query) {
  const q = String(query || "").trim().toLowerCase();
  const exact = indexData.teams.find((t) => t.teamId === q || t.name.toLowerCase() === q);
  if (exact) return exact.teamId;
  const partial = indexData.teams.find((t) => t.name.toLowerCase().includes(q));
  return partial ? partial.teamId : null;
}

const TOOLS = [
  {
    name: "list_teams_and_benchmarks",
    description: "Return VectorScout corpus metadata, out-of-sample walk-forward backtest benchmarks, and available teams (VCT & Game Changers).",
    inputSchema: {
      type: "object",
      properties: {
        circuit: { type: "string", description: "Optional filter: 'VCT Tier 1' or 'Game Changers'" },
      },
    },
  },
  {
    name: "scout_team_map",
    description: "Get pre-match scouting dossier (official Riot callouts, defensive setups, 4D Operator profile, and top Bayesian tells) for a team on a specific VALORANT map.",
    inputSchema: {
      type: "object",
      properties: {
        team: { type: "string", description: "Team ID (e.g., '96', '79') or name (e.g., 'G2 Esports', 'Cloud9', 'Cloud9 GC')" },
        map: { type: "string", description: "VALORANT map name (e.g., 'lotus', 'haven', 'ascent', 'split')" },
      },
      required: ["team", "map"],
    },
  },
  {
    name: "evaluate_joint_bayes",
    description: "Compute live multi-signal Empirical Bayes weak-site posteriors given 0-15s SPOTTED and CONFIRMED ABSENT defensive utility cues.",
    inputSchema: {
      type: "object",
      properties: {
        team: { type: "string", description: "Team ID or name" },
        map: { type: "string", description: "Map name" },
        spotted: { type: "array", items: { type: "string" }, description: "Signal IDs spotted in 0-15s (e.g. 'sig-haunt-b-site')" },
        absent: { type: "array", items: { type: "string" }, description: "Signal IDs confirmed absent in 0-15s" },
      },
      required: ["team", "map"],
    },
  },
  {
    name: "recommend_counter_utility",
    description: "Identify highest-priority Defender Sentinel placeables & 0-20s 4D Operator sightlines to neutralize with attacker counter-utility on a team/map.",
    inputSchema: {
      type: "object",
      properties: {
        team: { type: "string", description: "Defending team ID or name" },
        map: { type: "string", description: "Map name" },
      },
      required: ["team", "map"],
    },
  },
];

function handleToolCall(name, args = {}) {
  if (name === "list_teams_and_benchmarks") {
    const teams = args.circuit
      ? indexData.teams.filter((t) => t.circuit.toLowerCase() === String(args.circuit).toLowerCase())
      : indexData.teams;
    return {
      corpus: indexData.corpus,
      walkforward: indexData.walkforward?.weakSitePrediction
        ? {
            unseenFutureGames: indexData.walkforward.unseenFutureGames,
            unseenFutureDefRounds: indexData.walkforward.unseenFutureDefRounds,
            brierSkillScorePct: indexData.walkforward.weakSitePrediction.brierSkillScorePct,
            expectedCalibrationError: indexData.walkforward.weakSitePrediction.expectedCalibrationError,
            placeablePrecisionAt3: indexData.walkforward.placeableHotzonePrecisionAt3?.precisionAt3,
            operatorTop2HitRate: indexData.walkforward.operatorZoneTop2Prediction?.top2HitRate,
          }
        : null,
      teams: teams.map((t) => ({
        teamId: t.teamId,
        name: t.name,
        circuit: t.circuit,
        games: t.games,
        rounds: t.rounds,
        maps: t.maps,
      })),
    };
  }

  const tid = resolveTeamId(args.team);
  if (!tid) throw new Error(`Unknown team: ${args.team}`);
  const dossier = loadTeam(tid);
  const mKey = String(args.map || "").toLowerCase();
  const ms = dossier?.maps?.[mKey];
  if (!ms) {
    throw new Error(`No data for ${dossier?.name || tid} on map '${mKey}'. Available: ${Object.keys(dossier?.maps || {}).join(", ")}`);
  }

  if (name === "scout_team_map") {
    const op = ms.weapons?.defender?.operator || null;
    return {
      team: dossier.name,
      map: mKey,
      games: ms.games,
      defRounds: ms.defRounds,
      defWinRate: ms.defWinRate,
      atkRounds: ms.atkRounds,
      atkWinRate: ms.atkWinRate,
      topCallouts: ms.callouts.slice(0, 5),
      defensiveSetups: ms.defensiveSetups.slice(0, 3).map((s) => ({
        label: s.label,
        frequency: s.frequency,
        defWinRate: s.defWinRate,
        counterStrat: s.counterStrat,
      })),
      defenderOperator: op
        ? {
            buyRate: op.buyRate,
            winRateWith: op.winRateWith,
            winRateWithout: op.winRateWithout,
            fullPresenceCoverage: op.fullPresenceCoverage,
            holders: op.holders.slice(0, 3),
          }
        : null,
      jointSignalsAvailable: (ms.jointBayes?.signals || []).slice(0, 8).map((s) => ({
        id: s.id,
        displayName: s.displayName,
        zone: s.zone,
        baseRate: s.baseRate,
      })),
    };
  }

  if (name === "evaluate_joint_bayes") {
    const model = ms.jointBayes;
    if (!model) throw new Error("Joint Bayes model unavailable for this team/map.");
    const spottedSet = new Set(args.spotted || []);
    const absentSet = new Set(args.absent || []);
    const sites = Object.keys(model.priors);
    const logits = Object.fromEntries(sites.map((s) => [s, logit(model.priors[s])]));

    for (const sig of model.signals) {
      if (spottedSet.has(sig.id)) {
        for (const s of sites) logits[s] += sig.logOddsPresent[s] || 0;
      } else if (absentSet.has(sig.id)) {
        for (const s of sites) logits[s] += sig.logOddsAbsent[s] || 0;
      }
    }

    const posteriors = {};
    let bestSite = sites[0];
    let bestP = -1;
    for (const s of sites) {
      const p = sigmoid(logits[s]);
      posteriors[s] = {
        prior: Number(model.priors[s].toFixed(4)),
        posterior: Number(p.toFixed(4)),
        lift: Number((p / Math.max(0.01, model.priors[s])).toFixed(2)),
      };
      if (p > bestP) {
        bestP = p;
        bestSite = s;
      }
    }
    return { team: dossier.name, map: mKey, bestExploitSite: bestSite, sitePosteriors: posteriors };
  }

  if (name === "recommend_counter_utility") {
    const traps = [];
    for (const u of ms.utility?.defender || []) {
      if (u.category !== "placeable") continue;
      for (const cl of u.clusters.slice(0, 3)) {
        if (cl.rate >= 0.15) {
          traps.push({
            action: "CLEAR_TRAP",
            ability: u.displayName,
            zone: cl.zone,
            rate: cl.rate,
            coords: [Math.round(cl.cx), Math.round(cl.cy)],
          });
        }
      }
    }
    const op = ms.weapons?.defender?.operator;
    const opZones = (op?.zoneTiming || []).slice(0, 3).map((z) => ({
      action: "SMOKE_OP_LANE",
      zone: z.zone,
      early0_20s: z["0-20s"],
      total: z.total,
    }));
    return {
      team: dossier.name,
      map: mKey,
      trapClearTargets: traps.sort((a, b) => b.rate - a.rate).slice(0, 4),
      opSmokeTargets: opZones,
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === "notifications/initialized") return;

  try {
    if (method === "initialize") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "vectorscout-mcp", version: "5.0.0" },
        },
      });
    } else if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      const data = handleToolCall(params?.name, params?.arguments || {});
      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        },
      });
    } else if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } });
    }
  }
});
