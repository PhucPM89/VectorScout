# VectorScout — VALORANT Spatial Utility & 4D Operator Profiler

**VectorScout** is a coach-ready tactical scouting war room built for the **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** (Category 1: VALORANT / Game Changers). It transforms raw **GRID** esports match telemetry + **`val-ability-supplements`** 3D player aim vectors across **VCT Americas 2025, Masters Toronto 2025, and VCT Game Changers 2025–2026** into interactive, visually verifiable tactical dossiers — with zero chatbot fluff and zero hallucinated landing zones.

> **Live Hosted Demo:** [https://phucpm89.github.io/VectorScout/](https://phucpm89.github.io/VectorScout/)  
> **Workflow Story ($1,000 Bonus):** See [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) for how JetBrains IDE, JetBrains Air, and Junie powered our first-principles engineering process.

---

## Key Capabilities Built for Cloud9 Coaches & Analysts

1. **Empirical Wall-Ray Placeable Utility Engine (Priority #1 — Sentinels):**
   - Reconstructs a **128×128 empirical walkable & wall-boundary grid** for every map directly from millions of real pro `(x, y)` coordinates — zero fragile hardcoded map rasters (works seamlessly across all 13 maps including `corrode`).
   - Projects 3D aim rays (`position + d * view`) from `val-ability-supplements` onto the empirical wall/floor boundary, clamped to each ability's authentic placement range (`Trapwire`, `Spycam`, `Turret`, `Alarmbot`, `Arc Rose`, `Shear`, `Trademark`, `Sonic Sensor`).
   - Captures buy-phase pre-round setups via `in_grid: false` supplement records.

2. **Scientifically Honest Multi-Regime Utility Visualization:**
   - **Placeables:** Observed cast origin → dashed ray vector → projected wall/floor placement hotspot.
   - **Damaging Projectiles (`Nanoswarm`, `Incendiary`, `Snake Bite`, `Paint Shells`, `Razorvine`, `Shock Bolt`, `Guided Salvo`):** Pitch-angle ridge regressor calibrated strictly against GRID `player-damaged-player` impact positions with **80/20 holdout MAE (in meters)** published transparently in the `Model MAE` tab.
   - **Recon / Smokes / Flashes:** Strictly rendered as **observed cast origin + 2D aim corridor cone** — never fabricating impact spots where telemetry does not exist.

3. **4D Operator & Odin Profiler (`X, Y × Round Clock × Economy × Transfers`):**
   - Tracks initial freezetime ownership, round win-rate delta (`with Op vs without Op`), and exact `(shooter → victim)` sightlines color-coded by **Round Clock Window** (`0–20s` aggressive early holds vs `20–40s` mid-round vs `40s+` late/retake).
   - Detects mid-round **Weapon Transfer Chains** when a non-starting player picks up and engages with a dropped Operator/Odin.

4. **Defensive Setup Archetypes, Wilson 95% CIs & Counter-Strat Engine:**
   - Clusters early-round defensive formations (`Setup Alpha / Beta / Gamma`) using KMeans over telemetry-discovered Bomb Sites (`A`/`B`/`C` from `player-completed-plantBomb`) and spawns.
   - Every coaching callout reports exact sample sizes (`"24/40 defense rounds · 60%"`), **Wilson 95% confidence intervals**, and empirical counter-strat win rates.
   - Dedicated **Scout Opponent** vs **Cloud9 / C9 GC Self-Scout** toggle so Cloud9 staff can both anti-strat rivals (G2, Sentinels, NRG, MIBR, FlyQuest Red, etc.) and audit their own predictability.

5. **1-Click 20-Second 2D Proof Mini-Replays:**
   - Clicking any utility cluster, setup archetype, or Operator sightline opens a smooth 60fps 2D mini-replay of an actual pro round (`series_id`, opponent, round number, score, animated player paths, live ability casts, kill beams, and spike plant) so coaches verify insights visually in 3 seconds.

---

## Architecture & GRID Data Compliance

```text
STL_DATA_DIR (external: ../grid-starter-data, NEVER committed)
   ├── val/events_*_grid.jsonl.zst       ──┐
   ├── val-ability-supplements/*.zst     ──┼──► etl/extract_val.py (12-worker orjson ETL)
   └── meta/games.csv, teams.csv         ──┘        │
                                                    ▼
                                          etl/geometry.py
                              • Empirical 128×128 WalkableMapGrid
                              • Placeable 3D Wall/Floor Ray Projection
                              • DamageCalibrator (80/20 holdout MAE)
                              • Wilson 95% CI & KMeans Site/Setup Discovery
                                                    │
                                                    ▼
                               web/public/data/ (Aggregated JSONs Only)
                              • index.json, maps/*.json, teams/*.json
                                                    │
                                                    ▼
                           web/ (React 19 + TypeScript + Tailwind + 60fps Canvas)
```

### Strict Data Redistribution Compliance
Per the official GRID Hackathon License (`LICENSE.md §4`), **zero raw GRID files** (`.zst`, `.jsonl`, `meta/*.csv`, `series.csv`, or extracted databases) are stored or committed in this repository. Only compact aggregated spatial statistics, model outputs, and short 20-second replay excerpts are served to the web client.

---

## Quick Start (Local Development)

### Prerequisites
- Python 3.12+ (`pip install -r requirements.txt`)
- Node.js 20+ & npm
- Official GRID Starter Data cloned outside this repo (`STL_DATA_DIR=../grid-starter-data`)

### 1. Run Unit Tests (Geometry, Wilson CI & GRID Hygiene)
```bash
pytest -v etl/tests/
```

### 2. Run the Full Streaming ETL Pipeline
```bash
# Windows PowerShell
$env:STL_DATA_DIR = "D:\grid-starter-data"
python -m etl.extract_val

# Fast smoke run (40 series)
python -m etl.extract_val --limit 40
```

### 3. Launch the 60fps Tactical Web App
```bash
cd web
npm install
npm run dev
```

*(In PyCharm / WebStorm / IntelliJ IDEA Ultimate, open `D:\VectorScout` and run the pre-configured `.idea/runConfigurations/` directly.)*

---

## License
MIT License — see [`LICENSE`](./LICENSE).
