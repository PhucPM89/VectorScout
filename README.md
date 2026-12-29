# VectorScout — VALORANT Tactical Scouting, Counterfactual Wargame & Exact Game-Theory Engine

> **Category 1 (VALORANT / Game Changers) — Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> **"See the round before it happens."**

![VectorScout Live Tactical War-Room showing 3 Ordered Counter Calls and 99.7% Aligned Official Riot Lotus Minimap](./docs/hero.png)

**[▶ Launch Live App](https://phucpm89.github.io/VectorScout/)** · **[Watch 3-Min Demo Video](https://youtu.be/d9I0zbatQ9g)** · **[30-Second Judge Fast-Path](./JUDGE.md)** · **[JetBrains AI Workflow Story ($1,000 Bonus)](./AI_SHOWCASE.md)** · **[JetBrains Bonus Video](https://youtu.be/dZA6u_EHAoI)**

---

## Verified Out-of-Sample & Mathematical Benchmarks (Zero Leakage, Zero Magic Constants)

Powered by **817 official GRID VALORANT & Game Changers series (`1,983` maps · `40,595` rounds · `1.4M` 3D ability casts · 42 teams)** and aligned to **all 13 official Riot tactical minimaps (`93.8%–99.7%` verified UV pixel alignment)**. Every claim is backed by committed falsification receipts in [`benchmarks/`](./benchmarks/):

| Verified Benchmark (Strict Out-of-Sample / Exact Solver) | VectorScout | Baseline | Result | Receipt |
| :--- | :---: | :---: | :--- | :--- |
| **Weak-Site Joint Bayes Brier** (`783` unseen future maps, `19,516` preds) | **`0.1719`** | `0.1816` (Prior) / `0.2039` (MLE) | **`+5.36%` BSS · `1.7%` ECE** | [`walkforward_report.json`](./benchmarks/walkforward_report.json) |
| **Placeable Hotzone Precision@3** (`20,231` unseen pro casts) | **`47.35%`** | `6.50%` (Random walkable) | **`7.29×` lift** | [`walkforward_report.json`](./benchmarks/walkforward_report.json) |
| **4D Full-Presence Operator Top-2 Hit Rate** (`1,649` unseen Op rds) | **`35.66%`** | `8.69%` (Uniform) | **`4.10×` lift** (`52.8%→95.1%` coverage) | [`walkforward_report.json`](./benchmarks/walkforward_report.json) |
| **5-Fold LOMO CV Hierarchical EB Prior** (`422` team-maps, `24,542` rds) | **`0.00866` MSE** | `0.01086` (Naive) / `0.01101` (Map) | **`-20.3%` MSE** (`5/5` folds positive DNA lift) | [`v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json) |
| **Exact 7-Map Asymmetric Side-Choice Bo3 SPNE** (`861` all-pairs pro matchups) | **`838,614` states (`0.16ms`/Bo3)** | Greedy Veto | **Never worse (`861/861`), strictly beats Greedy on `107/861` (`+3.11%` max)** | [`v24_tournament_spne_861_bench.json`](./benchmarks/v24_tournament_spne_861_bench.json) |
| **Exact Primal-Dual Simplex LP Zero-Sum Nash** (`50×` solves) | **`2.80 ms` (`1.11e-16` gap)** | `29.88 ms` (`0.0036` OMWU) | **`10.66×` faster · machine-epsilon Nash** | [`v18_simplex_celf_bench.json`](./benchmarks/v18_simplex_celf_bench.json) |
| **CELF Submodular Counter-Utility + Co-Evolution Speedup** | **`88.5 ms` kit / `384 ms` CoEvo** | `180.8 ms` / `953 ms` | **`2.04×` kit · `2.48×` CoEvo (bit-exact)** | [`v16_coevo_speedup_bench.json`](./benchmarks/v16_coevo_speedup_bench.json) |
| **Automated Verification Suite** (`Vitest + Pytest + 5-Tool MCP + CI`) | **`32/32` TS + `10/10` Py + `5` MCP** | Zero raw GRID files committed | **CI + GitHub Pages GREEN** | [`.github/workflows/`](./.github/workflows/) |

---

## Core Capabilities for Cloud9 VALORANT & Game Changers Coaches

1. **3-Second Coach Executive Gameplan (`CoachTldrCard.tsx`):**
   - Opens directly with **3 Ordered Counter Calls (`CALL #1 / #2 / #3`)** — top weak-site exploit, 4D Operator sightline hazard, and dominant placeable trap — each backed by exact `k/n` counts, Wilson 95% CIs, and automatic **`LOW SAMPLE (n < 15)`** abstention.
2. **Exact Raiffa-Schlaifer EVSI + Bellman 2-Step Adaptive Probe Policy (`activeInfoGain.ts`):**
   - Computes exact Value of Sample Information in true calibrated win-rate percentage points (zero magic multipliers) and solves the optimal **2-Step Adaptive Policy Tree** (`Probe 1 → if Spotted check X2a | if Absent check X2b`).
3. **500-Iteration CFR+ Nash Playbook with Empirical-Bayes Bradley-Terry Payoffs (`nashCfr.ts`):**
   - Eliminates single-site predictability by solving the zero-sum matchup over real discovered defensive setups (`ε → 0`).
4. **Exact 7-Map Asymmetric Side-Choice Bo3 Veto SPNE (`seriesVeto.ts` & `Bo3VetoDrawer.tsx`):**
   - Models real VCT starting-side selection rules (non-picking team chooses DEF vs ATK for the 12-round first half) via exact backward induction over all `974` subgame states.
5. **2.5D Counterfactual Wargame, 20s Archived Pro Replays & 60fps 3D Hologram War-Table:**
   - Drop Smokes/Shock Clears on official Riot minimaps to physically sever 4D Op sightlines, stress-test execute routes against archived real GRID defender trajectories, and inspect **8D Behavioral DNA Twins** across all 42 VCT + Game Changers teams.
6. **Runnable JetBrains MCP Server (`mcp-server/server.mjs`) + PyCharm/WebStorm/Junie Workflow:**
   - Exposes **5 live JSON-RPC 2.0 tools** (`list_teams_and_benchmarks`, `scout_team_map`, `evaluate_joint_bayes`, `recommend_counter_utility`, `solve_bo3_spne_veto`) directly to JetBrains AI Assistant & Junie.

---

## Quickstart & Verification

```bash
# 1. Frontend unit tests (32/32 Vitest) & production build
cd web
npm ci
npm test -- --run
npm run build

# 2. Python ETL & geometry tests (10/10 Pytest)
cd ..
python -m pytest etl/tests -q

# 3. JetBrains MCP server self-test
node mcp-server/test_mcp.mjs
```
