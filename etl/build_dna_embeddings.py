"""Compute real 8-dimensional behavioral Tactical DNA vectors and 2D PCA projection
across all 42 VCT Tier-1 and Game Changers teams from VectorScout's aggregated team JSONs.

Zero raw GRID files touched; enriches web/public/data/index.json with behavioralDna & pca2d.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Dict, List


def main() -> None:
    data_dir = Path(__file__).resolve().parent.parent / "web" / "public" / "data"
    idx_path = data_dir / "index.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))

    raw_vecs: Dict[str, List[float]] = {}
    for entry in idx.get("teams", []):
        tid = str(entry["teamId"])
        tp = data_dir / "teams" / f"{tid}.json"
        if not tp.exists():
            continue
        doc = json.loads(tp.read_text(encoding="utf-8"))
        maps = list(doc.get("maps", {}).values())
        if not maps:
            continue

        def_w_sum = atk_w_sum = op_sum = odin_sum = place_sum = early_agg_sum = setup_conc_sum = entropy_sum = 0.0
        n_m = len(maps)
        for m in maps:
            def_w_sum += float(m.get("defWinRate", 0.5))
            atk_w_sum += float(m.get("atkWinRate", 0.5))
            w_def = m.get("weapons", {}).get("defender", {})
            op_p = w_def.get("operator", {})
            odin_p = w_def.get("odin", {})
            op_sum += float(op_p.get("buyRate", 0.0))
            odin_sum += float(odin_p.get("buyRate", 0.0))

            holders = op_p.get("holders", [])
            early_agg_sum += float(holders[0].get("aggressiveEarlyPct", 0.3)) if holders else 0.25

            utils = m.get("utility", {}).get("defender", [])
            pl_casts = sum(u.get("totalCasts", 0) for u in utils if u.get("category") == "placeable")
            def_rds = max(1, int(m.get("defRounds", 1)))
            place_sum += min(3.0, pl_casts / def_rds)

            setups = m.get("defensiveSetups", [])
            setup_conc_sum += float(setups[0].get("frequency", 0.35)) if setups else 0.35

            priors = m.get("bayesianTells", {}).get("priors", {})
            if priors:
                vals = [max(1e-6, float(v)) for v in priors.values()]
                s = sum(vals)
                h = -sum((v / s) * math.log2(v / s) for v in vals)
                entropy_sum += h
            else:
                entropy_sum += 1.0

        raw_vecs[tid] = [
            round(def_w_sum / n_m, 4),          # 0: DEF WR
            round(atk_w_sum / n_m, 4),          # 1: ATK WR
            round(op_sum / n_m, 4),             # 2: Operator buy rate
            round(odin_sum / n_m, 4),           # 3: Odin buy rate
            round(place_sum / n_m, 4),          # 4: Placeable util density / DEF rd
            round(early_agg_sum / n_m, 4),      # 5: Early 0-20s Op aggression
            round(setup_conc_sum / n_m, 4),     # 6: Primary setup concentration
            round(entropy_sum / n_m, 4),        # 7: Weak-site prior entropy
        ]

    # Z-score standardize across all teams so every behavioral dimension contributes cleanly
    tids = list(raw_vecs.keys())
    dim = 8
    means = [sum(raw_vecs[t][d] for t in tids) / len(tids) for d in range(dim)]
    stds = [
        max(1e-5, math.sqrt(sum((raw_vecs[t][d] - means[d]) ** 2 for t in tids) / len(tids)))
        for d in range(dim)
    ]
    Z = {t: [(raw_vecs[t][d] - means[d]) / stds[d] for d in range(dim)] for t in tids}

    # Exact 8x8 covariance matrix + 2D Power-Iteration PCA
    cov = [[0.0] * dim for _ in range(dim)]
    for t in tids:
        z = Z[t]
        for i in range(dim):
            for j in range(dim):
                cov[i][j] += z[i] * z[j] / len(tids)

    def power_eig(mat: List[List[float]]) -> tuple[float, List[float]]:
        v = [1.0 / math.sqrt(dim)] * dim
        for _ in range(60):
            nv = [sum(mat[i][j] * v[j] for j in range(dim)) for i in range(dim)]
            norm = max(1e-12, math.sqrt(sum(x * x for x in nv)))
            v = [x / norm for x in nv]
        lam = sum(v[i] * sum(mat[i][j] * v[j] for j in range(dim)) for i in range(dim))
        return lam, v

    lam1, pc1 = power_eig(cov)
    cov2 = [[cov[i][j] - lam1 * pc1[i] * pc1[j] for j in range(dim)] for i in range(dim)]
    lam2, pc2 = power_eig(cov2)

    proj = {}
    for t in tids:
        z = Z[t]
        x = sum(z[d] * pc1[d] for d in range(dim))
        y = sum(z[d] * pc2[d] for d in range(dim))
        proj[t] = (x, y)

    max_abs_x = max(1e-5, max(abs(p[0]) for p in proj.values()))
    max_abs_y = max(1e-5, max(abs(p[1]) for p in proj.values()))

    for entry in idx.get("teams", []):
        tid = str(entry["teamId"])
        if tid in Z:
            entry["behavioralDna"] = [round(v, 3) for v in Z[tid]]
            entry["dnaRaw"] = raw_vecs[tid]
            entry["pca2d"] = [
                round(proj[tid][0] / max_abs_x, 3),
                round(proj[tid][1] / max_abs_y, 3),
            ]

    idx_path.write_text(json.dumps(idx, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"BUILD_DNA_EMBEDDINGS_OK teams={len(tids)} pc1_var={lam1:.2f} pc2_var={lam2:.2f}")


if __name__ == "__main__":
    main()
