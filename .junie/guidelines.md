# Junie & JetBrains Air Engineering Guidelines — VectorScout (VALORANT / GC Tactical Scouting)

## Architecture & Scientific Integrity Rules
1. **Zero Raw Data Leakage:** All raw GRID `.jsonl.zst`, `meta/*.csv`, and `val-ability-supplements/*.jsonl.zst` files live strictly outside this repository at `../grid-starter-data` (and are blocked in `.gitignore`). Only aggregated tactical statistics, calibrated spatial heatmaps, defensive setup clusters, 4D Operator profiles, and compact 20-second illustrative round replay excerpts are emitted to `web/public/data/`.
2. **Physical Honesty on Utility Placement:**
   - Never fabricate landing coordinates for non-damaging abilities (smokes, flashes, recon darts, trapwires) by claiming damage-model calibration where zero damage events exist.
   - For **Placeable utility** (Cypher, Killjoy, Vyse, Chamber), project the 3D aim ray `(position + d * view)` onto each map's empirical walkable/boundary geometry reconstructed from real pro player footsteps, bounded by each ability's authentic placement range.
   - For **Ranged / Thrown utility**, separate **Exact Cast Origin + 3D Aim Corridor Cone** (100% observed from `val-ability-supplements`) from **Damage-Calibrated Impact Zones** (computed strictly for damaging abilities with holdout MAE validation).
3. **GRID Stream Hygiene:**
   - Filter out invalid sessions (`session_valid == false` in `meta/games.csv`, empty series `2855902`, and duplicate multi-session feeds).
   - Never assume missing fields in partial `seriesState` snapshots (`includesFullState == false`) mean deletion; handle explicit `!` rollback actions cleanly.
   - Join strictly on string IDs (`team_id`, `player_id`, `series_id`, `grid_event_id`), never fragile display names.
4. **Evidence-First Coach UX (No Chatbot Slop):**
   - Every tactical insight must show explicit sample sizes (`"42/56 rounds · 75%"`), Wilson 95% confidence bounds, and clickable **2D Mini-Replay verification** so Cloud9 / Cloud9 GC coaches can visually audit every claim in seconds.
5. **Testing & Verification:**
   - Run `pytest etl/tests/` after any change to coordinate transforms, ray projection, setup clustering, or Operator timing windows.
   - Run `npm run build` in `web/` and verify zero TypeScript errors before deploying.
