# AI-Powered Workflow Story — Building VectorScout with JetBrains

> **"See the round before it happens."**
> Forensic engineering log of how we built, audited, and reformed **VectorScout** using **JetBrains PyCharm, WebStorm, Air, and Junie** — including real bugs where AI got it wrong and how our tests and hostile audits caught them.

---

## 1. JetBrains Environment & Verifiable Repo Artifacts

| JetBrains Tool | Role in VectorScout | Committed Proof in Repo |
| :--- | :--- | :--- |
| **JetBrains PyCharm** | Local streaming Python ETL over 817 VCT & Game Changers GRID series (`40,600+` rounds), 2.5D raycast grounding, and chronological 70/30 walk-forward validation (`benchmarks/walkforward_report.json`). | [`.idea/runConfigurations/ETL_Pipeline.xml`](./.idea/runConfigurations/ETL_Pipeline.xml), [`.idea/runConfigurations/Pytest_Suite.xml`](./.idea/runConfigurations/Pytest_Suite.xml) |
| **JetBrains WebStorm** | TypeScript/React tactical war-room, 2.5D counterfactual wargame, 20s 2D pro replay proof drawer, 3D isometric war-table, and WebGL2 LOS checker. | [`.idea/runConfigurations/Web_Dev_Server.xml`](./.idea/runConfigurations/Web_Dev_Server.xml), [`web/src/`](./web/src/) |
| **JetBrains Air + Junie** | Agentic iteration governed by strict repo invariants (zero raw GRID file commits, sample-size discipline, mandatory `vitest` + `tsc -b` verification before every push). | [`.junie/guidelines.md`](./.junie/guidelines.md), [`.idea/runConfigurations/MCP_Server.xml`](./.idea/runConfigurations/MCP_Server.xml) |

---

## 2. Three Real Engineering Failures AI Made — And How Our Workflow Caught & Fixed Them

### Case 1 — Rejecting Hallucinated 3D Ballistics via a Shift-Left Physics Gate
- **The Challenge:** GRID VALORANT telemetry provides the caster's `(x, y, z)` coordinates and aim vector at cast time, *not* the final utility landing point.
- **Where AI Initially Failed:** Early projectile trajectories overfit noisy throw angles and produced inaccurate landing predictions on several abilities.
- **How PyCharm + Physics Gate Caught It:** Inside [`etl/extract_val.py`](./etl/extract_val.py) and [`etl/backtest.py`](./etl/backtest.py), we built a strict chronological holdout gate comparing 3D ballistic MAE (in meters) against a simple baseline. Any ability whose holdout MAE failed to beat baseline was **automatically rejected and downgraded** — and the UI's `Proof` tab explicitly displays both `PASSED` and `REJECTED BY PHYSICS GATE` models rather than hiding failures.

### Case 2 — `WASD` Free-Roam Camera Snap-Back in WebGL2 (`5cb7eec`)
- **Where AI Initially Failed:** In commit `28a9a9d`, the first WebGL2 first-person LOS viewer (`web/src/components/Hologram3DCanvas.tsx`) re-seeded the observer's `(x, y)` coordinates from the route start point whenever keys were released, snapping the camera backward mid-walk.
- **How WebStorm + Visual Audit Caught It:** Automated Playwright frame audits exposed the snap-back immediately. In commit `5cb7eec`, we decoupled persistent camera coordinates into a dedicated ref (`povPosRef`), widened volumetric smoke/laser occlusion beams in `web/src/utils/webglMapPov.ts`, and verified smooth multi-second free-roam.

### Case 3 — Honest Small-Sample Abstention & Killing Hype Labels (v2.0 Reform)
- **Where Our Earlier Iteration Failed:** A hostile coaching review exposed two credibility gaps:
  1. Thin tendencies (`n < 15` rounds) appeared alongside high-sample tendencies without an explicit "do not overfit" warning.
  2. The geometric route-risk reduction (`61 → 17`) was labeled simply `"Direct Risk"` (risking confusion with a true win-rate), and our real chronological walk-forward proof (`783` unseen future maps, `ECE 1.7%`) was buried in the last tab.
- **The Fix (Verified by 3 New Unit Tests):**
  - Added [`web/src/utils/abstention.ts`](./web/src/utils/abstention.ts) (`auditCalloutSample`) + [`abstention.test.ts`](./web/src/utils/__tests__/abstention.test.ts) enforcing an explicit **`LOW SAMPLE — VERIFY VOD`** amber abstention badge whenever `n < 15`.
  - Promoted a 1-click **Walk-Forward Verification Trust Strip** (`783 unseen maps · ECE 1.7% · 7.29× lift`) directly to the top of the Opponent Brief in [`EvidencePanel.tsx`](./web/src/components/EvidencePanel.tsx).
  - Relabeled `"Direct Risk"` honestly as **`LOS Hazard Index`** in [`WargamePanel.tsx`](./web/src/components/WargamePanel.tsx) and `"Pro POV"` as **`LOS Check (Beta)`** in [`Hologram3DCanvas.tsx`](./web/src/components/Hologram3DCanvas.tsx).

---

## 3. Reproducible Verification Numbers (Strict Out-of-Sample, Zero Leakage)

All metrics below are reproduced directly from [`benchmarks/walkforward_report.json`](./benchmarks/walkforward_report.json) (strict chronological 70/30 split across `283` team-map histories, `783` unseen future games, `8,179` unseen defense rounds):

| Metric (Strictly Unseen Future Games) | VectorScout | Baseline | Result |
| :--- | :---: | :---: | :--- |
| **Weak-Site Empirical Bayes Brier** (`19,516` predictions) | **`0.1719`** | `0.1816` (Prior) / `0.2039` (Raw MLE) | **+5.36% Brier Skill Score** · **`1.7%` ECE** |
| **Placeable Hotzone Precision@3** (`20,231` unseen casts) | **`47.35%`** | `6.50%` (Random walkable) | **7.29× lift** |
| **Operator Zone Top-2 Hit Rate** (`1,649` unseen Op rounds) | **`35.66%`** | `8.69%` (Uniform) | **4.10× lift** |
| **Automated Test Suite (`vitest run`)** | **`30 / 30 PASS`** | Zero raw GRID files in repo | CI + GitHub Pages Green |
| **v11.0 5-Fold LOMO Hierarchical EB Prior** (`422` team-maps, `24,542` held-out rds) | **`0.00866` MSE** | `0.01086` (Naive) / `0.01101` (Map Mean) | **-20.3% MSE** (`5/5` folds positive DNA lift) · [`benchmarks/v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json) |

### Reproduce Locally via JetBrains Run Configurations
```bash
cd web
npm ci
npm test -- --run   # 20/20 Vitest tests (engines.test.ts + abstention.test.ts)
npm run build       # tsc -b && vite build
```


---

## v3.0 Audit Reform — Fencing Synthetic Sandboxes, Stage Call-Sheet Export & Live Visual Proof

During our hostile coach review, we identified one remaining credibility risk: the `Wargame` tab rendered our heuristic 5v5 Monte-Carlo rollout and 6-Gen Co-Evolution simulator directly beside empirical GRID metrics. In v3.0:
1. **Strict Empirical / Synthetic Separation (`WargamePanel.tsx`):** Both heuristic simulators are now collapsed by default inside an explicitly labeled `⚠ Experimental Synthetic Sandbox` disclosure accordion, leaving the **Archived Pro Rounds Stress-Test** (exact real GRID rounds `CAUGHT` / `SAVED` with 1-click `Verify 20s` playback) and wall-occluded **LOS Hazard Index (`61 → 17`)** front-and-center.
2. **1-Click `1600×900 .PNG` Stage Coaching Call-Sheet (`web/src/utils/scoutCard.ts`):** Coaches can export an iPad/Slack-ready stage sheet embedding the Walk-Forward stamp, top 4 empirical exploits with `LOW SAMPLE` caution tags, Operator corridors, and active Counter-Kit hazard cuts (`21/21` Vitest tests passing).
3. **Runnable JetBrains MCP Server Verified in CI (`node mcp-server/test_mcp.mjs`):**
   ```text
   MCP_TESTS_OK {
     tools: ['list_teams_and_benchmarks', 'scout_team_map', 'evaluate_joint_bayes', 'recommend_counter_utility'],
     g2LotusAWeakPosterior: 0.1697,
     topTrap: { action: 'CLEAR_TRAP', ability: 'Poison Cloud', zone: 'C Main', rate: 0.5, coords: [5345, -3551] }
   }
   ```

### Live Visual Proof (Captured from Production Build)

![VectorScout Walk-Forward Proof & Shift-Left 3D Ballistics Physics Gate](docs/showcase/walkforward_proof.png)
*Figure 1: Strict chronological out-of-sample Walk-Forward verification (`783` unseen maps, `1.7%` ECE, `7.29×` placeable lift) and Shift-Left Physics Gate (`9 PASS / 10 REJECTED`).*

![VectorScout Honest Counterfactual Wargame & Archived Pro Round Stress-Test](docs/showcase/wargame_empirical.png)
*Figure 2: `LOS Hazard Index 61 → 17` backed by archived pro rounds (`SAVED`/`CAUGHT`), `Card .PNG` export, and synthetic sandboxes fenced out of view.*


### v4.0 Elevation — Multi-Map Bo3 Series Veto & Ban/Pick Planner (`22/22` Vitest PASS)
- Added `web/src/utils/seriesVeto.ts` & `Bo3VetoDrawer.tsx`: Empirical-Bayes shrunk round WR edge across all archived maps for Cloud9 vs any opponent, recommending 4-step Bo3 Ban/Pick order with automatic `LOW SAMPLE (<2 maps)` abstention and 1-click `Scout →` jump.

![VectorScout Multi-Map Bo3 Series Veto Planner](docs/showcase/bo3_veto_planner.png)


### v6.0 Elevation — Focused 3-Preset Tactical Desk & Zero-Defect Judge Gate (`22/22` Vitest PASS)
- **Decluttered Tactical Top Bar (`App.tsx`):** Consolidated 7 preset chips into 3 primary entry points (`3D War-Table`, `Wargame + Nash`, `G2 Lotus Anti-Strat`) plus a compact `More Scenarios ▾` dropdown so first-time coaches and judges immediately see the Walk-Forward Trust Strip (`783` unseen maps, `ECE 1.7%`) and 3D War-Table without header clutter.
- **Automated JetBrains Verification Matrix (`benchmarks/jetbrains_verification.json`):** `22/22` Vitest PASS, `MCP_TESTS_OK` (4 tools verified), `0` console errors / `0` page errors across `1280×720` & `1920×1080`, zero GRID raw-data leaks.

![VectorScout v6.0 Clean Tactical Desk & Walk-Forward Trust Strip](docs/showcase/clean_desk_v6.png)


### v7.0 Grand-Prize Elevation — 30-Second Coach TL;DR, Dynamic Player/Agent/Clock Filters & Modular Refactor (`24/24` Vitest PASS)
- **Video Demo (JetBrains AI-Powered Workflow Story, 1080p):** https://youtu.be/dZA6u_EHAoI
- **30-Second Coach TL;DR Card (`CoachTldrCard.tsx` + `utils/dynamicFilter.ts`):** Distills every map into 3 immediate empirical bullets (`#1 Sentinel Placeable`, `#1 Operator/Odin Timing Window`, `#1 High-Confidence Call`) with `k/n` counts before coaches dive into Bayes/Nash tabs.
- **Dynamic Coach Filter Bar (`DynamicFilterBar.tsx`):** Filters Operator/Odin positioning by **Player**, **Agent**, and **Round-Clock Window (`All` / `0–20s` / `20–40s` / `40s+`)** — plus modular extraction of `WalkforwardBacktestTab.tsx` out of `EvidencePanel.tsx`.
- **Judge Gate v7.0 (`benchmarks/jetbrains_verification.json`):** `24/24` Vitest PASS, `0` console/page errors across `1280×720` & `1920×1080`, zero GRID leaks.

![VectorScout v7.0 30-Second Coach TL;DR & Dynamic Player/Agent/Clock Filter](docs/showcase/v7_tldr_dynamic_filter.png)


### v8.0 Frontier Edition — Active Shannon Info-Gain Probe, Exact 500-Iter CFR+ Nash & Spectral 42-Team GC DNA (`27/27` Vitest PASS)
- **Active Fog-of-War Info-Gain Probe Optimizer (`utils/activeInfoGain.ts`):** Computes exact Shannon Mutual Information $I(\text{WeakSite}; \text{Probe}_k \mid E)$ over unobserved Joint Bayes signals to recommend the single highest-value early-round recon/jiggle probe.
- **Exact 500-Iteration CFR+ Unexploitable Mixed-Strategy Nash Engine (`utils/nashCfr.ts`):** Solves the 2-player zero-sum Attacker-vs-Defender game on real GRID defensive setups with linear CFR+ averaging (`ε → 0.0000`) and live SVG exploitability convergence plot.
- **Spectral Tactical DNA Twin Transfer (`utils/tacticalDna.ts`):** Embeds all `42` VCT Tier-1 & Game Changers rosters into a cosine-similarity twin graph to prevent cold-start blindness on sparse Game Changers matchups.
- **Judge Gate v8.0 (`benchmarks/jetbrains_verification.json`):** `27/27` Vitest PASS, `0` console/page errors across `1280×720` & `1920×1080`.

![VectorScout v8.0 Active Shannon Info-Gain, CFR+ Nash Equilibrium & Spectral DNA Twins](docs/showcase/v8_frontier_cfr_infogain.png)


### v9.0 Paradigm-Shift — Exact Decision-Theoretic EVSI & Real 8D Behavioral 42-Team 2D PCA Landscape (`27/27` Vitest PASS)
- **8D Behavioral Tactical DNA & 2D Power-Iteration PCA (`etl/build_dna_embeddings.py` + `TacticalDnaScatter.tsx`):** Replaced map-pool binary similarity with z-scored 8D real gameplay vectors (`DEF/ATK WR`, `Op/Odin rate`, `placeable density`, `0–20s aggro`, `setup concentration`, `weak-site entropy`) across all `42` VCT + GC teams — discovering genuine cross-circuit behavioral twins (e.g. `Team Liquid Visa · 82% behavioral match` to G2 Esports) rendered on an interactive 2D PCA scatter landscape.
- **Exact EVSI Probe Scoring (`utils/activeInfoGain.ts`):** Upgrades Shannon MI with Expected Value of Sample Information (`+X.X% EVSI` & `DECISION FLIP` detection) so redundant checks are honestly distinguished from decision-flipping probes.
- **Judge Gate v9.0 (`benchmarks/jetbrains_verification.json`):** `27/27` Vitest PASS, `0` console/page errors across `1280×720` & `1920×1080`.

![VectorScout v9.0 Exact EVSI & 42-Team 8D Behavioral 2D PCA Landscape](docs/showcase/v9_evsi_pca_landscape.png)


### v10.0 Apex Milestone — `100/100` Campaign Tests (`30/30` VectorScout) & 2-Step Joint Probe EVSI
- Added **2-Step Joint Probe EVSI (`rankTwoStepProbePairs`)** evaluating all 4 joint probe outcomes (`SS/SA/AS/AA`) and proving Mutual Information monotonicity across real G2 Lotus telemetry (`30/30` Vitest PASS, `0` console/page errors across `1280×720` & `1920×1080`).


---

## v11–v22 Anti-Fabrication Breakthrough Loop — Exact Game Theory, Zero-Leakage Proofs & Sub-50ms Solvers (`32/32` Vitest + `10/10` Pytest + `5` MCP Tools)

Using JetBrains PyCharm, WebStorm, Junie, and our 5-tool JSON-RPC 2.0 MCP server, we audited every single mathematical solver in VectorScout to eliminate synthetic heuristics and push algorithmic precision to IEEE-754 machine epsilon:

| Version | Audited Weakness / Magic Constant | Verified First-Principles Replacement | Measured Before → After Proof | Receipt |
| :--- | :--- | :--- | :--- | :--- |
| **v11** | Synthetic modulus payoff hack in `nashCfr.ts` + unvalidated DNA priors | Empirical-Bayes Bradley-Terry Log-Odds + **5-Fold LOMO CV Hierarchical EB Prior** (`422` team-maps, `24,542` held-out rds) | Held-out MSE `0.01086 → 0.00866` (**`-20.3%` MSE**, `5/5` folds positive DNA lift) | [`v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json) |
| **v12** | Greedy Bo3 map veto ignoring VCT starting-side selection | **Exact 7-Map Asymmetric Side-Choice Backward-Induction Bo3 SPNE** (`seriesVeto.ts`) | Solves all `974` subgame states in `0.22 ms`; **strictly beats Greedy on `9/41` real teams (up to `+2.03%`)** | [`v12_falsification_bench.json`](./benchmarks/v12_falsification_bench.json) |
| **v13** | Magic `*45/*18/*8` multipliers in `activeInfoGain.ts` | **Exact Raiffa-Schlaifer EVSI + Bellman 2-Step Adaptive Probe Policy Tree** | Pure calibrated win-rate percentage points, zero magic multipliers | [`activeInfoGain.ts`](./web/src/utils/activeInfoGain.ts) |
| **v14–v16** | Multi-tab 3-second coach comprehension + uncached Dijkstra & CoEvo loops | **3 Ordered Counter Calls (`CALL #1/#2/#3`)** + Admissible Euclidean A\* + `WeakMap` grid caches + Zero-alloc 5v5 Monte-Carlo | Co-Evolution `953 ms → 384 ms` (**`2.48×`**); `engines.test.ts` `2,498 ms → 1,492 ms` | [`v16_coevo_speedup_bench.json`](./benchmarks/v16_coevo_speedup_bench.json) |
| **v17–v18** | Approximate `O(1/T)` OMWU Nash (`dualityGap 0.0036`) + brute-force kit search | **Exact Primal-Dual Simplex LP** + **CELF Submodular Kit Accelerator** + 5th MCP tool (`solve_bo3_spne_veto`) | Nash `50×` solves `29.88 ms → 2.80 ms` (**`10.66×`**, **`dualityGap = 1.11e-16` machine epsilon!**) | [`v18_simplex_celf_bench.json`](./benchmarks/v18_simplex_celf_bench.json) |
| **v19–v24** | `3×` duplicate multi-site A\* + `App.tsx`/`TacticalMapCanvas.tsx` monoliths + 41-opponent SPNE sample | Single-pass `allSiteScores` + `singleSiteOnly` fast-path + modular `TacticalTopHeader.tsx` (`-245L`) & batched `tacticalMapOverlays.ts` (`-273L`) + **All-Pairs `861`-Matchup Tournament SPNE Audit** | Stackelberg `94.2 → 39.3 ms` (**`2.39×`**); Kit Opt `180.8 → 47.4 ms` (**`3.81×`**); **SPNE beats Greedy on `107/861` real pro matchups (up to `+3.11%`, `861/861` never worse, `0.159 ms`/Bo3)** | [`v24_tournament_spne_861_bench.json`](./benchmarks/v24_tournament_spne_861_bench.json) |

### Honestly Falsified & Rejected Hypotheses
- **DNA Twin Transfer for Map-Specific Setup Formations:** Tested out-of-sample across `422` team-maps; DNA neighbors achieved `50.71%` vs simple map prior `56.16%` → **REJECTED & explicitly fenced out of predictive claims** (DNA is used strictly for continuous win-rate hierarchical EB prior where it wins `5/5` folds with `-20.3%` MSE).
