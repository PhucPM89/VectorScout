# VectorScout — VALORANT Spatial Utility & 4D Operator Profiler

**VectorScout** is a coach-ready tactical scouting war room built for the **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** (Category 1: VALORANT / Game Changers). It transforms raw **GRID** esports match telemetry + **`val-ability-supplements`** 3D player aim vectors across **VCT Americas 2025, Masters Toronto 2025, and VCT Game Changers 2025–2026** into interactive, visually verifiable tactical dossiers — with zero chatbot fluff and zero hallucinated landing zones.

> **Live Hosted Demo:** [https://phucpm89.github.io/VectorScout/](https://phucpm89.github.io/VectorScout/)  
> **Workflow Story ($1,000 Bonus):** See [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) for how JetBrains IDE, JetBrains Air, and Junie powered our first-principles engineering process.

---

## Key Capabilities Built for Cloud9 Coaches & Analysts (v2 Causal Engine)

1. **2.5D Elevation-Aware Placeable Utility Engine (`160×160` + Parabolic Thrown-Orb Arcs):**
   - Reconstructs a **2.5D elevation-aware (`z_min`/`z_max`) walkable & wall-boundary grid** for all 13 maps (including `corrode`) directly from millions of real pro coordinates.
   - Separates anchored placeables (`Trapwire`, `Spycam`, `Turret`, `Alarmbot`, `Arc Rose`, `Shear`, `Trademark`, `Sonic Sensor` via 3D ray-march) from thrown placeables (`Poison Cloud`, `Cyber Cage`, `Barrier Mesh` via parabolic gravity arc) — cutting ungrounded `range_cap` hits from **~52% down to <5%**.
   - Captures pre-round buy-phase setups via `in_grid: false` supplement records.

2. **Automated Shift-Left Physics Gate (Zero Hallucination Guarantee):**
   - Every damaging projectile model must beat the median baseline by **≥ +0.30m** on an 80/20 deterministic holdout split — or it is **automatically rejected** and downgraded to an honest Aim Corridor (`orbital-strike`, `guided-salvo`, `armageddon`, `hunter's-fury` are transparently audited in the `Gate` tab).
   - Recon, Smokes, and Flashes are strictly rendered as **observed cast origin + 2D aim corridor cones**.

3. **Bayesian Early-Tell Posterior Simulator (`0–15s` Causal IGL Tool):**
   - Computes exact empirical posteriors `P(Weak/Solo Site | Observed 0–15s Utility)` and `P(Op Zone | Early Util)` with lift, `k/n` sample sizes, Wilson 95% CIs, and 1-click 20s replay proof.
   - Coaches click any early defensive cast spotted in the opening 15 seconds and immediately see posterior weak-site shifts on the map.

4. **Anti-Survivorship Full-Presence 4D Operator & Odin Profiler:**
   - Combines `Kills`, `Tags`, `Holder Deaths`, and `Passive Utility-Cast Holds (with 3D aim vectors)` to eliminate kill-only survivorship bias (**~95–100% round coverage** vs ~56% kill-only), sliced by Round Clock (`0–20s`, `20–40s`, `40s+`) + **Weapon Transfer Chains** + **Win-Rate Delta**.

5. **Head-to-Head Matchup Collision Simulator (`Team A ATK vs Team B DEF`) + Patch Meta-Drift:**
   - Overlays any team's Attack plant profile onto any opponent's Defense placeables and 0–20s Operator sightlines to highlight **Kill-Box Collisions** vs **High-EV Exploit Lanes**.
   - Toggle **Scout Opp** / **C9 Self-Scout** / **H2H Matchup** and switch **All Patches** vs **Recent 2 Patches** to track meta drift.

6. **1-Click 20-Second 2D Proof Mini-Replays:**
   - Clicking any hotspot, Bayesian tell, setup archetype, or Operator anchor plays an inline 60fps 2D mini-replay of an actual pro round (`series_id`, score, animated player paths, casts, kill beams, spike plant) for 3-second visual verification.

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
