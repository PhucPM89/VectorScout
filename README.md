# VectorScout v6 — VALORANT 3D Hologram War-Table, Counterfactual Wargame & Spatial Stackelberg-Nash Engine

**VectorScout** is an out-of-sample validated tactical wargame & scouting engine built for the **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** (Category 1: VALORANT / Game Changers). Powered by **817 official GRID VALORANT series (`1,983` maps · `40,595` rounds · `1.4M` 3D ability casts)** and mathematically aligned to **all 13 official Riot tactical minimaps & pro callouts (`93.8%–99.7%` verified pixel alignment)**, VectorScout fuses an interactive **60fps 3D Extruded Hologram War-Table**, a **60-Second Live Stage Timeout Commander with Voice IGL Script & Patch-Persistence Audit**, **2.5D Counter-Utility LOS Occlusion**, **OMWU Stackelberg-Nash Minimax Playbooks**, **Live Joint Bayesian Inference**, and a runnable **JetBrains MCP Server**.

> **Live Hosted Demo:** [https://phucpm89.github.io/VectorScout/](https://phucpm89.github.io/VectorScout/)  
> **30-Second Judge Fast-Path:** See [`JUDGE.md`](./JUDGE.md)  
> **AI Workflow Story ($1,000 Bonus):** See [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) · **JetBrains MCP Server:** [`mcp-server/server.mjs`](./mcp-server/server.mjs)  
> **Out-of-Sample Benchmark Artifact:** See [`benchmarks/walkforward_report.json`](./benchmarks/walkforward_report.json)

---

## Key Capabilities Built for Cloud9 Coaches & IGLs (v5)

0. **2.5D Counterfactual Wargame + Spatial Stackelberg-Nash Minimax Solver (NEW in v5):**
   - **Interactive Counter-Utility Raycaster:** Click anywhere on the Riot minimap to drop **Smokes** (physically severing 4D Operator sightlines via 2.5D LOS occlusion), **Shock Clears** (neutralizing Sentinel traps), or **Recon**, or hit **⚡ Auto-Optimize 3-Util** to run the submodular greedy kit optimizer.
   - **Real Archived Pro-Round Stress-Test + `Δt` Timing Perturbation (`-2s..+3s`):** Replays your execute path second-by-second against real GRID 20s defender trajectories using `wallHex` 2.5D LOS raycasts with Wilson 95% survival bounds.
   - **Unexploitable OMWU Minimax Playbook (`duality gap < 0.5%`):** Solves the exact zero-sum game across the opponent's real discovered defensive setups to guarantee a higher worst-case EV floor than naive single-site anti-stratting.
   - **JetBrains MCP Server (`mcp-server/server.mjs`) + Qodana + CI Guard:** Exposes 4 JSON-RPC 2.0 scouting/Bayes tools directly to JetBrains AI Assistant & Junie, verified by 20+ automated tests (`Pytest + Vitest + MCP`) and a Zero-GRID-Leak GitHub Actions CI guard.

1. **Official Riot Tactical Minimaps & Pro Callouts (`93.8%–99.7%` Verified Sub-Meter Alignment):**
   - Renders all 13 competitive maps (including `corrode` & `summit`) using Riot's verified UV coordinate transforms with real tournament callouts (*A Rubble, A Tree, B Pillars, C Waterfall, Garage, Catwalk, Market, Boat House*).
   - Combines with a **scale-invariant 2.5D Elevation-Aware Walkable/Wall Grid (`160×160`)** that preserves thin interior walls & separates wall-mounted placeables, parabolic thrown-orb arcs (`Poison Cloud`, `Cyber Cage`, `Barrier Mesh`), and ground-anchored devices (`Turret`, `Alarmbot`, `Shear`, `Trademark`) — achieving **76.4% direct wall/floor grounding** across `151,320` real pro placeables.

2. **Live Multi-Signal Joint Bayesian Belief Engine (`SPOTTED ✓` + `CONFIRMED ABSENT ✕`):**
   - Coaches and IGLs toggle **multiple** `0–15s` defensive cues simultaneously as **Spotted** or **Confirmed Absent** to compute damped Empirical Bayes joint posteriors (`α=4.0, damp=0.30`) for every bomb site (`P(Weak/Solo Site | Joint Evidence)`) with live Effective Sample Size (`ESS`) and visual Prior→Posterior shift bars.

3. **Chronological 70/30 Walk-Forward Out-of-Sample Backtest (Zero Leakage):**
   - Evaluated strictly on **783 unseen future pro maps (`8,179` unseen defense rounds)** across `283` chronological team-map splits:
     - **Weak-Site Joint Bayes:** Brier **`0.1719`** vs Naive Prior `0.1816` (**`+5.36%` Brier Skill Score**) vs unregularized Raw MLE `0.2039` (which overfits worse than baseline!) · **Expected Calibration Error `1.7%`**.
     - **Placeable Hotzone Precision@3 (within 4.5m on unseen matches):** **`47.4%` (`7.29×` lift vs random walkable)**.
     - **Full-Presence 4D Operator Top-2 Callout Hit Rate (unseen matches):** **`35.7%` (`4.10×` lift vs uniform)**.

4. **Interactive 2.5D Dijkstra Anti-Strat Route Planner & Ambush Risk Curve:**
   - Synthesizes a 3-layer empirical **Threat Cost Field** on the map's walkable terrain (`2.5D Placeable Traps + Full-Presence 4D Op Sightlines × Clock Window + Joint Bayesian Anchor Density`).
   - Click anywhere on the map to set a Start waypoint and instantly compare the **Direct Default Execute Path** against the **Lowest-Risk 2.5D Dijkstra Anti-Strat Route** (`-Δ Risk%`, point-by-point Ambush Risk Curve sparkline, choke-point hazard diagnostics, and recommended counter-utility kit).

5. **Anti-Survivorship Full-Presence 4D Operator Profiler + H2H Matchup + 20s 2D Proof Replays:**
   - Eliminates kill-only survivorship bias by fusing `Kills + Tags + Holder Deaths + Passive Utility-Cast Holds (3D aim vectors)` — lifting Op round coverage from **52.8% → 95.1% (+42.3pp)** across `5,754` Operator defense rounds (`100%` on G2, Sentinels, and Cloud9 Lotus!).
   - Dedicated **Scout Opp**, **C9 / C9 GC Self-Scout**, **H2H Matchup Collision (`ATK vs DEF` + Swap)**, **Patch Era (`All` vs `Recent 2 Patches`)**, **1-Click Coach Pre-Match Brief (`.md`) Export**, and inline **60fps 20-second 2D Proof Mini-Replays**.

6. **Automated Shift-Left Physics Gate (Zero Hallucination Guarantee):**
   - Every damaging projectile model must beat the median baseline by **≥ +0.30m** on an 80/20 holdout split — or is automatically rejected and downgraded to an honest Aim Corridor (`orbital-strike`, `guided-salvo`, `armageddon`, `hunter's-fury` transparently audited in the `Backtest` tab).

---

## Strict GRID Data Compliance
Per the official GRID Hackathon License (`LICENSE.md §4`), **zero raw GRID files** (`.zst`, `.jsonl`, `meta/*.csv`, `series.csv`, or extracted databases) are stored or committed in this repository. External source data is referenced strictly via `STL_DATA_DIR` (`../grid-starter-data`).

---

## Quick Start (Local Development & PyCharm / IntelliJ Run Configurations)

```bash
# 1. Install Python dependencies & run 10 unit/regression tests
pip install -r requirements.txt
pytest -v etl/tests/

# 2. Run the full 817-series v3 ETL + Walk-Forward Backtest (requires GRID starter data outside repo)
$env:STL_DATA_DIR = "D:\grid-starter-data"
python -m etl.extract_val

# 3. Launch the 60fps React + TypeScript War Room
cd web
npm install
npm run dev
```

*(Open `D:\VectorScout` in PyCharm / WebStorm / IntelliJ IDEA Ultimate to execute the pre-configured `.idea/runConfigurations/` directly.)*

## License
MIT License — see [`LICENSE`](./LICENSE).
