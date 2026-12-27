# AI-Powered Engineering Workflow Story — VectorScout v3

> Built for the **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** — targeting **Category 1 (VALORANT Tactical Scouting)** and the **Best AI-Powered Workflow Story ($1,000 Bonus Prize)**.

---

## 1. System-Wide Agentic Engineering with JetBrains Tooling

Instead of treating AI as a single-file autocomplete helper, we built **VectorScout v3** around a strict **First-Principles & Shift-Left Verification Loop** governed by **JetBrains All Products Pack**, **JetBrains Air**, and **Junie** (activated with the official Sky's The Limit AI Ultimate license):

- **Executable Architectural Guardrails ([`.junie/guidelines.md`](./.junie/guidelines.md)):** Codified zero raw-GRID redistribution, mandatory `session_valid == True` and `!` rollback hygiene, `gap_exceeded` nearest-frame selection, Wilson 95% CIs, and strict separation of physical deployment regimes before writing production code.
- **1-Click Shared IDE Run Configurations ([`.idea/runConfigurations/`](./.idea/runConfigurations)):** Wired PyCharm/IntelliJ/WebStorm configurations for the full 817-series ETL, `pytest` physics & hygiene suite, and Vite tactical frontend.

---

## 2. Four Hostile Self-Attack Cycles That Elevated VectorScout from Dashboard to Causal Engine

Rather than shipping our first working prototype, we ran **four adversarial Shift-Left self-audits** against our own generated telemetry — catching subtle mathematical, physical, and tactical flaws before judges ever saw them:

### Cycle 1 — Catching a Physics Illusion (`DamageCalibrator` Shift-Left Gate)
- **Flaw caught:** Auditing our v1 80/20 holdout MAE revealed that 10/20 damaging abilities (`orbital-strike`, `guided-salvo`, `armageddon`, `hunter's-fury`, `boom-bot`, `aftershock`) had near-zero or negative MAE gain vs. predicting the median — because tactical map-pad ults and linear beams are **physically independent of camera pitch `view_z`**.
- **Fix:** Enforced an automated **Shift-Left Physics Gate (`gain >= +0.30m`)** inside `etl/geometry.py`. True 3D ballistic throws pass (`mosh-pit +2.53m`, `nanoswarm +2.49m`, `razorvine +2.06m`, `incendiary +1.98m`, `hot-hands +1.82m`, `snake-bite +1.54m`), while non-ballistic abilities are automatically rejected, downgraded to honest Aim Corridors, and audited transparently in the UI.

### Cycle 2 — Catching Two Geometry Bugs (`binary_fill_holes` & Scale-Invariance)
- **Flaw caught:** An automated audit script flagged that v2 placeable `range_cap` spiked to `57.7%` and `lotus.json` had only `3.0%` wall cells! Root cause: `ndimage.binary_fill_holes` erased every interior wall enclosed by corridor loops, and a hardcoded `min(adaptive_min, 6)` cap broke on 1M-coordinate maps (Haven/Lotus).
- **Fix:** Replaced global hole-fill with tiny-speck-only removal (`<= 2` cells) + scale-invariant density thresholding (`percentile(nz, 24)`) + parabolic gravity arcs (`Poison Cloud`, `Cyber Cage`, `Barrier Mesh`) + ground-anchor snapping + a donut-pillar regression test (`test_25d_grid_preserves_enclosed_interior_walls`). Grounded wall/floor placement jumped to **76.4%** across `151,320` real casts.

### Cycle 3 — Catching the Lotus `A ↔ C` Site Swap & Adding Official Riot Minimap Alignment
- **Flaw caught:** Comparing our unsupervised KMeans site centroids against official Riot map metadata caught that Lotus `A` and `C` were inverted — a fatal error for any Cloud9 coach!
- **Fix:** Mathematically verified Riot's exact UV coordinate transforms against our empirical walkable grids across all **13/13 maps** (achieving **`93.8% – 99.7%` pixel alignment**, including `corrode` & `summit`), integrated official pro callouts (*A Rubble, A Tree, B Pillars, C Waterfall, Garage, Market*), and added a regression test locking Lotus `A`/`C` orientation.

### Cycle 4 — Proving Out-of-Sample Generalization & Shipping 2.5D Dijkstra Anti-Strat Routing
- **Flaw caught:** Descriptive in-sample statistics don't prove predictive power on **unseen future matches**, and raw MLE multi-signal updates overfit badly on correlated early utility.
- **Shift-Left Ablation & Pass-1 Cache:** Added `--cache-file` so hyperparameter sweeps over all **817 series** execute in **<40 seconds**. Sweeping `(alpha, damp)` on **283 strict chronological 70/30 splits (`783` unseen future pro maps / `8,179` unseen defense rounds)** revealed a crisp convex optimum at `alpha=4.0, damp=0.30`:
  - **Empirical Bayes Joint Model:** Brier **`0.1719`** vs Naive Prior `0.1816` (**`+5.36%` BSS**) vs Raw MLE `0.2039` (Raw MLE overfit worse than baseline!), **ECE `1.7%`**.
  - **Placeable Precision@3 (within 4.5m on unseen matches):** **`47.4%` (`7.29×` lift vs random)**.
  - **Full-Presence 4D Operator Top-2 Callout Hit Rate (unseen matches):** **`35.7%` (`4.10×` lift vs uniform)**, with Full-Presence tracking lifting round coverage from **52.8% → 95.1% (+42.3pp)**.
- **Tactical Chessboard:** Coupled the live Joint Bayesian posterior directly into a `<4ms` client-side **2.5D Dijkstra Anti-Strat Route Planner** (`web/src/utils/dijkstra.ts`) so Cloud9 coaches can click any map location and compute the mathematically lowest-risk path around opponent Sentinel traps and 4D Operator sightlines.

### Cycle 5 — Auditing Live Screenshots & Fixing Riot Spawn Anchoring + H2H Risk Calibration
- **Flaws caught by visual & spatial audit across all 13 maps:**
  1. `discover_map_landmarks()` used noisy early-round movement medians for spawns (`14m–51m` off Riot's official spawn coordinates — on Lotus `defenderSpawn` landed `2.9m` from `B` site, overlapping the `B` marker and shifting Dijkstra's default start waypoint forward).
  2. H2H Matchup flagged low-WR or Op-guarded sites as `EXPLOIT LANE` whenever `defTraps < 2`, ignoring 0–20s Op beam collisions and negative post-plant WR.
- **Fix:** Anchored `discover_map_landmarks()` and all 13 map artifacts to Riot official spawn callouts, unified H2H evaluation into shared `evaluateSiteMatchup()` (`Kill-Box / Contested / Prime Exploit`), synced benchmark metrics across docs, and added 1-Click Coaching Scenarios + an in-app JetBrains × Shift-Left Provenance modal.

### Cycle 6 — Counterfactual 2.5D Wargame, OMWU Stackelberg-Nash & JetBrains MCP Server (`v5`)
- **Shift-Left Catch during Vitest Contract Authoring:** Plain Multiplicative Weights (`O(1/√T)`) showed a `4.0%` duality gap at `T=800` on saddle-point games before any UI was written.
- **Fix:** Upgraded `solveZeroSumMinimax()` in `web/src/utils/stackelberg.ts` to **Optimistic Multiplicative Weights Update (OMWU, `O(1/T)`) with linear-weighted averaging**, cutting the duality gap below `<0.5%` in `<10ms`, paired with a 2.5D Counter-Utility LOS Raycaster (`wargame.ts` — Smoke Op-beam occlusion, Shock trap clear, `Δt` timing sweep on real GRID replays) and a runnable stdio JSON-RPC 2.0 **JetBrains MCP Server** (`mcp-server/server.mjs`, 4 tools + automated contract tests + `qodana.yaml` + Zero-GRID-Leak CI).
