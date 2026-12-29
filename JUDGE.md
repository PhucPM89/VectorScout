# VectorScout v25.0 — 30-Second Judge Fast-Path

> **Cloud9 × JetBrains: Sky's The Limit Hackathon 2026**
> **Category 1:** VALORANT / Game Changers Tactical Scouting, Counterfactual Wargame & Exact Game-Theory Engine
> **Bonus Track:** Best AI-Powered Workflow Story ([`AI_SHOWCASE.md`](./AI_SHOWCASE.md))

---

## 1. Live Interactive Verification (Zero Login, Zero Setup)
Open **[https://phucpm89.github.io/VectorScout/](https://phucpm89.github.io/VectorScout/)** — zero login, instant load:

1. **Instant 3-Second Coach Brief (`CALL #1 / #2 / #3`):**
   - Look immediately at the top of the right panel: **3 Ordered Counter Calls** (`Weak-Site Exploit`, `4D Operator Corridor`, `Dominant Sentinel Placeable`), each backed by exact `k/n` counts, Wilson 95% CIs, and automatic **`LOW SAMPLE (n < 15)`** abstention.
2. **Exact Primal-Dual Simplex LP + CELF Submodular Wargame (`Wargame` tab):**
   - Click **`⚡ Auto-Optimize 3-Util`** (CELF submodular optimizer — `47.4 ms`, **`3.81×`** speedup, bit-exact) or click directly on the `99.7%`-aligned Riot Lotus minimap to drop Smokes/Clears/Recons.
   - Watch **2.5D Line-of-Sight Raycast** sever 4D Operator sightlines (`✕ CUT`), neutralize Sentinel traps, stress-test execute routes against archived real GRID pro rounds (`SAVED` / `CAUGHT`), and solve the **Exact Primal-Dual Simplex LP Zero-Sum Nash Equilibrium (`dualityGap = 1.11e-16` IEEE-754 machine epsilon, `10.66×` faster than OMWU)**.
3. **Exact 7-Map Asymmetric Side-Choice Bo3 Veto SPNE (`Bo3 Veto` button):**
   - Solves all `974` subgame states in `0.16 ms` under true VCT starting-side selection rules — proven across **all `861` (`42×41/2`) real VCT & GC pro matchups**: **never worse (`861/861`)** and **strictly beats Greedy on `107/861` matchups (up to `+3.11%` Bo3 win prob)**.
4. **Exact Raiffa-Schlaifer EVSI + 5-Fold LOMO Hierarchical EB (`Frontier` & `Backtest` tabs):**
   - Inspect the **Bellman 2-Step Adaptive Probe Policy Tree** (zero magic multipliers), **5-Fold LOMO CV Hierarchical EB Prior (`-20.3%` MSE across `422` team-maps / `24,542` held-out rounds)**, and strict chronological **70/30 Walk-Forward Proof (`783` unseen future maps: `0.1719` Brier, `+5.36%` BSS, `1.7%` ECE, `7.29×` Placeable P@3, `4.10×` 4D Op Top-2)**.

---

## 2. Verify Every Claim Locally (<60s)

```bash
# 1. Python ETL, 2.5D Geometry & Joint Bayes Suite (10/10 Pytest)
python -m pytest -v etl/tests/

# 2. Frontend Mathematical Engines, Simplex LP, Bo3 SPNE & 13-Map Invariants (32/32 Vitest)
cd web && npm ci && npm test -- --run && npm run build

# 3. JetBrains AI / Junie MCP Server Contract Suite (5 live JSON-RPC 2.0 tools incl. solve_bo3_spne_veto)
cd .. && node mcp-server/test_mcp.mjs
```

---

## 3. JetBrains Tools, Benchmark Receipts & GRID Compliance
- **Receipts:** [`benchmarks/walkforward_report.json`](./benchmarks/walkforward_report.json), [`v11_falsification_bench.json`](./benchmarks/v11_falsification_bench.json), [`v18_simplex_celf_bench.json`](./benchmarks/v18_simplex_celf_bench.json), [`v21_singlepass_routes_bench.json`](./benchmarks/v21_singlepass_routes_bench.json), [`v24_tournament_spne_861_bench.json`](./benchmarks/v24_tournament_spne_861_bench.json).
- **IDE & CI:** [`.idea/runConfigurations/`](./.idea/runConfigurations/), [`.junie/guidelines.md`](./.junie/guidelines.md), [`qodana.yaml`](./qodana.yaml), [`mcp-server/server.mjs`](./mcp-server/server.mjs), and automated **Zero-GRID-Leak Guard** in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml).
