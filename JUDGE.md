# VectorScout v6 — 30-Second Judge Fast-Path

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> **Category 1:** VALORANT / Game Changers Tactical Scouting, Utility & Operator Profiler
> **Bonus Track:** Best AI-Powered Workflow Story

---

## 1. Live Interactive Verification (Zero Login, Zero Setup)
Open **[https://phucpm89.github.io/VectorScout/](https://phucpm89.github.io/VectorScout/)** and click the **1-Click Scenarios** bar at the top:

1. **`🧊 3D Hologram Table` + `⏱ 60s Timeout`** (`0–12s`):
   - Orbit the **60fps 3D Extruded Tactical War-Table** (`wallHex` extruded to real `ΔZ` elevation, 3D parabolic utility arcs, 3D Smoke Domes clipping 4D Operator lasers, marching emerald Dijkstra execute pulse).
   - Click **`60s Timeout`** in the header to toggle **Full / Force / Eco** enemy economy, inspect the **Next-Match Habit Persistence Audit** (`LOCKED META` vs `PATCH SHIFTING`), and click **`🔊 Speak IGL Call`** for a live spoken tactical timeout script.

1. **`⚡ Wargame + Stackelberg`** (`0–10s`):
   - Click **`⚡ Auto-Optimize 3-Util`** in the right panel (or click anywhere on the Riot-aligned Lotus minimap to drop Smokes / Shock Clears / Recon).
   - Watch **2.5D Line-of-Sight Raycast** physically sever G2's 4D Operator sightlines (`✕ CUT`), neutralize Sentinel traps, re-route the 2.5D Dijkstra Anti-Strat path live, scrub **`Δt` timing shift (`-2s..+3s`)** across archived GRID pro rounds, and inspect the **OMWU Minimax Stackelberg Playbook** (`duality gap < 0.5%`).
2. **`Joint Bayes (2 Cues)`** (`10–15s`):
   - Multi-signal Empirical Bayes updates weak-site posteriors simultaneously from **SPOTTED (`✓`)** + **CONFIRMED ABSENT (`✕`)** `0–15s` utility cues — directly coupled into the Dijkstra threat field.
3. **`C9 Haven 4D Op` & `C9 GC Self-Scout`** (`15–20s`):
   - Dedicated self-scouting for both **Cloud9 (VCT Tier 1)** and **Cloud9 GC (Game Changers)** with Anti-Survivorship Full-Presence 4D Operator tracking (`52.8% → 95.1%` round coverage) and 1-click **20s 2D Proof Replays**.
4. **`Backtest` Tab + `JetBrains AI` Modal** (`20–30s`):
   - Inspect strict chronological **70/30 Walk-Forward Out-of-Sample Backtest** (`+5.36%` Brier Skill Score, `1.7%` ECE on **783 unseen future maps / 8,179 defense rounds**), automated **+0.30m Shift-Left Physics Gate (`9 PASS / 10 REJECTED`)**, and JetBrains IDE + MCP provenance.

---

## 2. How to Verify Every Engineering Claim Locally (<60s)

```bash
# 1. Python ETL, 2.5D Geometry, Riot Callout Homography & Joint Bayes Suite (10 tests)
python -m pytest -v etl/tests/

# 2. Frontend Mathematical Engines (Joint Bayes, Dijkstra, OMWU Minimax, 2.5D Raycast Wargame, 13-Map Invariants — 10 tests)
cd web && npm ci && npm test && npm run build

# 3. JetBrains AI / Junie Model Context Protocol (MCP) Server Contract Suite (4 tools, JSON-RPC 2.0)
cd .. && node mcp-server/test_mcp.mjs
```

---

## 3. JetBrains Tools & GRID License Compliance
- **IDE Integration:** [`.idea/runConfigurations/`](./.idea/runConfigurations/) (`ETL_Pipeline`, `Pytest_Suite`, `Web_Dev_Server`, `MCP_Server`), [`.junie/guidelines.md`](./.junie/guidelines.md), [`qodana.yaml`](./qodana.yaml), and [`mcp-server/server.mjs`](./mcp-server/server.mjs).
- **CI Guardrails:** [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) runs `pytest`, `vitest`, `mcp-server/test_mcp.mjs`, production Vite build, and an automated **Zero-GRID-Leak Guard** proving zero raw `.zst`/`.jsonl`/`meta/*.csv` files exist in Git.
