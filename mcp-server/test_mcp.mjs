import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, "server.mjs");

const child = spawn(process.execPath, [serverPath], { stdio: ["pipe", "pipe", "inherit"] });

const responses = new Map();
let buf = "";
child.stdout.on("data", (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && responses.has(msg.id)) {
      responses.get(msg.id)(msg);
      responses.delete(msg.id);
    }
  }
});

function rpc(id, method, params = {}) {
  return new Promise((resolve) => {
    responses.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

(async () => {
  const init = await rpc(1, "initialize", { clientInfo: { name: "jetbrains-test", version: "1.0" } });
  assert.equal(init.result.serverInfo.name, "vectorscout-mcp");

  const listed = await rpc(2, "tools/list");
  assert.equal(listed.result.tools.length, 5);

  const bench = await rpc(3, "tools/call", { name: "list_teams_and_benchmarks", arguments: { circuit: "VCT Tier 1" } });
  const benchJson = JSON.parse(bench.result.content[0].text);
  assert.equal(benchJson.corpus.seriesCount, 817);
  assert.ok(benchJson.walkforward.brierSkillScorePct > 5.0);

  const scout = await rpc(4, "tools/call", { name: "scout_team_map", arguments: { team: "G2 Esports", map: "lotus" } });
  const scoutJson = JSON.parse(scout.result.content[0].text);
  assert.equal(scoutJson.team, "G2 Esports");
  assert.ok(scoutJson.defRounds > 100);

  const bayes = await rpc(5, "tools/call", {
    name: "evaluate_joint_bayes",
    arguments: { team: "96", map: "lotus", spotted: ["sig-haunt-b-site"], absent: ["sig-dark-cover-c-main"] },
  });
  const bayesJson = JSON.parse(bayes.result.content[0].text);
  assert.ok(bayesJson.sitePosteriors.A.posterior > bayesJson.sitePosteriors.A.prior);

  const util = await rpc(6, "tools/call", { name: "recommend_counter_utility", arguments: { team: "G2 Esports", map: "lotus" } });
  const utilJson = JSON.parse(util.result.content[0].text);
  assert.ok(utilJson.trapClearTargets.length >= 1);

  const spne = await rpc(7, "tools/call", {
    name: "solve_bo3_spne_veto",
    arguments: { teamA: "Cloud9", teamB: "G2 Gozen" },
  });
  const spneJson = JSON.parse(spne.result.content[0].text);
  assert.equal(spneJson.statesEvaluated, 974);
  assert.equal(spneJson.optimalVetoSequence.length, 7);

  console.log("MCP_TESTS_OK", {
    tools: listed.result.tools.map((t) => t.name),
    g2LotusAWeakPosterior: bayesJson.sitePosteriors.A.posterior,
    spneBo3WinProbPct: spneJson.spneBo3WinProbPct,
    spneStates: spneJson.statesEvaluated,
  });
  child.kill();
})().catch((e) => {
  console.error(e);
  child.kill();
  process.exit(1);
});
