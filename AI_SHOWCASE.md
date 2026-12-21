# AI-Powered Engineering Workflow Story — VectorScout

> Built for the **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** — targeting **Category 1 (VALORANT Tactical Scouting)** and the **Best AI-Powered Workflow Story ($1,000 Bonus Prize)**.

---

## 1. How JetBrains Tooling Accelerated System-Wide Architecture

Instead of treating AI as a single-file autocomplete widget, we structured **VectorScout** around an explicit, rule-governed agentic workflow powered by **JetBrains All Products Pack**, **JetBrains Air**, and **Junie** (activated via the official Sky's The Limit AI Ultimate license):

1. **Repository-Level Guardrails (`.junie/guidelines.md`)**:
   Before writing a single line of ETL or React code, we codified hard engineering, statistical, and license invariants in [`.junie/guidelines.md`](./.junie/guidelines.md):
   - Zero raw GRID data redistribution (`STL_DATA_DIR` strict external path + `.gitignore` enforcement).
   - Mandatory `session_valid == True` filtering, `!` rollback event exclusion, and `val-ability-supplements` `quality == "gap_exceeded"` nearest-frame rules.
   - Strict separation between *ray-projected placeables*, *damage-calibrated projectiles* (with 80/20 holdout MAE), and *observed aim corridors*.
   - Mandatory Wilson 95% confidence intervals and exact `k/n rounds` reporting on every coaching claim.

2. **Shared JetBrains Run Configurations (`.idea/runConfigurations/`)**:
   We wired three 1-click JetBrains IDE run configurations so any Cloud9 engineer or hackathon judge opening the repo in PyCharm / WebStorm / IntelliJ IDEA Ultimate can run the entire stack immediately:
   - `ETL: Full GRID VAL Pipeline` (`python -m etl.extract_val` with `STL_DATA_DIR=../grid-starter-data`)
   - `Tests: Geometry & GRID Hygiene` (`pytest -v etl/tests`)
   - `Web: Vite Tactical War Room` (`npm run dev` in `web/`)

---

## 2. The Pivotal "Self-Attack" Moment: Catching a Physics Illusion Early

During our initial design phase with JetBrains Air / Junie, our first draft proposed *"fitting a 3D ballistic landing-point model from `player-damaged-player` events for all VALORANT abilities."*

When we subjected that architecture to a hostile first-principles review against real GRID schemas (`etl/explore_schema.py`), we immediately uncovered a critical flaw that would have ruined coaching trust:
- **Sentinel placeables** (Cypher Trapwire/Spycam, Killjoy Alarmbot, Vyse Arc Rose/Shear, Chamber Trademark) and **Recon/Smoke/Flash abilities** (Sova Recon Bolt, Omen Dark Cover, Breach Flashpoint) almost **never** emit `player-damaged-player` events!
- Worse, fitting a dummy distance offset for non-damaging abilities would have produced *"trust-me-bro"* hallucinated heatmaps that a Cloud9 VALORANT coach would spot and reject in 5 seconds.

**The Pivot:** Using our `.junie/guidelines.md` scientific-integrity rules, we split the spatial physics engine (`etl/geometry.py`) into **three strictly honest physical regimes**:
1. **Empirical Walkable/Wall-Boundary Ray Projection (Placeables):** Reconstruct a 128×128 walkable + wall-edge occupancy grid for each of the 13 maps directly from millions of real pro `(x, y)` coordinates, then march the observed 3D aim ray `(pos + d * view)` from `val-ability-supplements` until it intersects a wall boundary, floor plane, or the ability's authentic max placement range.
2. **Damage-Calibrated Pitch Regressor (Damaging Projectiles Only):** Fit a ridge polynomial regressor `distance = f(view_z)` strictly on matched `(cast, player-damaged-player)` pairs for damaging abilities (`nanoswarm`, `incendiary`, `snake-bite`, `paint-shells`, `razorvine`, `shock-bolt`, `guided-salvo`, `aftershock`), and surface the **80/20 holdout MAE (in meters)** directly inside the UI's `Model MAE` audit tab.
3. **Observed Cast Origin + 2D Aim Corridor Cone (Recon / Smokes / Flashes):** Render the exact observed player cast origin plus directional aim vector fan — zero fabricated impact coordinates.

---

## 3. Shift-Left Hostile Self-Attack (v1 → v2 Breakthroughs)

After shipping v1, we ran a ruthless **Shift-Left empirical audit** against our own generated telemetry before settling — uncovering four real engineering flaws and upgrading the architecture to **VectorScout v2**:

1. **10/20 Ballistic Models Rejected by Automatic Physics Gate (`gain >= +0.30m`):**
   Auditing our own 80/20 holdout MAE exposed that 10 abilities (`orbital-strike`, `guided-salvo`, `armageddon`, `hunter's-fury`, `annihilation`, `boom-bot`, `turret`, `showstopper`, `aftershock`, `special-delivery`) had near-zero or negative gain vs. the median baseline — because tactical map-pad ults and straight-line beams do not depend on camera pitch `vz`! We built an automated **Shift-Left Physics Gate** inside `DamageCalibrator` that keeps only the 10 true 3D ballistic throws (e.g. `mosh-pit +2.51m`, `nanoswarm +2.50m`, `incendiary +1.98m`, `hot-hands +1.82m`, `snake-bite +1.50m`) and transparently audits every rejected model in the UI's `Gate` tab.
2. **2.5D Elevation-Aware Grid (`160×160` with `z_min/z_max`) + Parabolic Thrown-Orb Arcs:**
   Our audit showed >52% of v1 Placeable projections hit `range_cap` because 2D morphological closing blurred thin walls and `Poison Cloud`/`Cyber Cage` are thrown arcs, not laser beams. Upgrading to a 2.5D elevation grid (`binary_fill_holes` only, preserving exterior thin walls) + parabolic flight integration crushed `range_cap` from **52% down to <5%** on real Lotus telemetry!
3. **Eliminating Operator Survivorship Bias (56.7% → ~100% Round Coverage):**
   Tracking only Operator kills/damage missed passive holds where the Awper rotated, dashed away, or died before firing. By fusing `Kill` + `Tag` + `Holder Death` + `Holder Ability Cast (with observed 3D view vector)`, round coverage jumped from **56.7% → 100%** (2.6× more spatial observations).
4. **From Static Heatmaps to Causal Inference (`Bayesian Early-Tell Simulator` & `H2H Collision Engine`):**
   - **Bayesian Early-Tell Posterior Engine:** Computes exact empirical `P(Weak/Solo Site | 0–15s Observed Utility)` with lift and Wilson 95% CIs (e.g., on G2 Lotus Defense, spotting Yoru `Gatecrash` at A Site in `0–15s` shifts `P(C Weak/Solo)` from `44% → 83%`, `1.90×` lift, `20/24` rounds!).
   - **Head-to-Head Matchup Collision Simulator (`Team A ATK vs Team B DEF`):** Overlays an attacker's plant profile onto a defender's placeables and 0–20s Op cones to expose exact **Kill-Box Collisions** and **High-EV Exploit Lanes**, plus a **Patch Recency Toggle (`All` vs `Recent 2 Patches`)** with meta-drift deltas.

---

## 4. Data-Driven Breakthroughs Discovered by Streaming Real GRID Files

Probing real `.jsonl.zst` series early prevented three subtle data bugs before the full 857-series ETL ran:
- **Item Pickup Schema Reality:** We probed `player-pickedUp-item` and `player-dropped-item` across real series and discovered they only fire for `spike`, NOT dropped weapons. We immediately pivoted our **4D Operator & Odin Profiler** to track initial ownership from `round-ended-freezetime` (`seriesState` full inventory snapshots) and detect mid-round **Weapon Transfer Chains** whenever a teammate who didn't start freezetime with an Operator/Odin records Operator/Odin damage or kills later in the round.
- **Zero-Hardcode Multi-Map Landmarks (Including New Map `corrode`):** Instead of hand-coding error-prone site coordinates for 13 VALORANT maps, we clustered real `player-completed-plantBomb` coordinates per map (`KMeans`, 3 clusters on Haven/Lotus, 2 on all other maps) alongside median Defender/Attacker freezetime spawn centroids to label every hotspot (`A Site`, `B Main`, `Mid`, etc.) deterministically across all 13 maps.
- **Pre-Round Sentinel Gold (`in_grid: false`):** Reading `val-ability-supplements/README.md` revealed that `in_grid: false` records capture buy-phase signature ability casts — critical for capturing Cypher/Killjoy/Vyse defensive setups that happen before the barrier drops.

---

## 4. Verification & Speed Through Parallel Agentic Execution

- **Unit-Test-First Spatial Physics (`etl/tests/test_geometry_and_etl.py`):** Verified Wilson CI monotonicity, empirical wall-ray collisions, `gap_exceeded` nearest-frame fallback, `0-20s / 20-40s / 40s+` clock bucketing, and `DamageCalibrator` holdout accuracy (`7/7` tests green in 3.3s).
- **16-Core `orjson` Streaming Pipeline:** Processed the entire valid GRID VALORANT corpus (`~1.4 GB` zstd, `857` series, `1,983` maps) in parallel across worker processes while building and type-checking (`tsc -b && vite build`) the 60fps HTML5 Canvas React frontend simultaneously.
- **3-Second Visual Proof:** Every hotspot, setup archetype, and Operator anchor links directly to an inline **20-second 2D Mini-Replay** so coaches never have to take any statistical summary on faith.
