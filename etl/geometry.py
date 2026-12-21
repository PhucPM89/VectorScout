"""Physically grounded spatial geometry & statistical models for VectorScout.

Core invariants:
1. Placeable utility (Trapwire, Turret, Alarmbot, Spycam, Arc Rose, Shear, Trademark, etc.)
   is projected along the observed 3D aim vector onto an empirical walkable/wall-boundary
   occupancy grid reconstructed strictly from real pro player coordinates on each map.
2. Non-damaging ranged utility (Recon, Smokes, Flashes) NEVER fabricates a ballistic landing
   spot — it exposes the exact observed cast origin and 2D/3D aim corridor vector.
3. Damaging thrown utility (Nanoswarm, Incendiary, Snake Bite, Paint Shells, Razorvine,
   Shock Bolt, Guided Salvo, etc.) fits a pitch-angle distance calibrator against real
   GRID `player-damaged-player` impact positions with an honest 80/20 holdout MAE in meters.
4. All frequencies expose Wilson 95% confidence intervals and exact k/n sample sizes.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from scipy import ndimage
from sklearn.cluster import KMeans


def wilson_ci(k: int, n: int, z: float = 1.96) -> Tuple[float, float]:
    """Return (low, high) Wilson score 95% confidence interval in [0.0, 1.0]."""
    if n <= 0:
        return (0.0, 0.0)
    k = max(0, min(k, n))
    p = k / n
    denom = 1.0 + (z * z) / n
    center = (p + (z * z) / (2.0 * n)) / denom
    half = (z * math.sqrt((p * (1.0 - p) + (z * z) / (4.0 * n)) / n)) / denom
    return (max(0.0, round(center - half, 4)), min(1.0, round(center + half, 4)))


@dataclass
class RayProjectionResult:
    proj_x: float
    proj_y: float
    distance_cm: float
    hit_type: str  # "wall", "floor", "range_cap", "origin"


class WalkableMapGrid:
    """Empirical 2D walkable & wall-boundary grid reconstructed from pro player telemetry."""

    def __init__(
        self,
        map_name: str,
        min_x: float,
        max_x: float,
        min_y: float,
        max_y: float,
        grid_size: int = 128,
    ) -> None:
        self.map_name = map_name
        # Pad bounds slightly so edge casts never clip
        pad_x = max(250.0, (max_x - min_x) * 0.04)
        pad_y = max(250.0, (max_y - min_y) * 0.04)
        self.min_x = float(min_x - pad_x)
        self.max_x = float(max_x + pad_x)
        self.min_y = float(min_y - pad_y)
        self.max_y = float(max_y + pad_y)
        self.grid_size = grid_size
        self.cell_w = (self.max_x - self.min_x) / grid_size
        self.cell_h = (self.max_y - self.min_y) / grid_size
        self.density = np.zeros((grid_size, grid_size), dtype=np.int32)
        self.walkable = np.zeros((grid_size, grid_size), dtype=bool)
        self.boundary = np.zeros((grid_size, grid_size), dtype=bool)

    def world_to_cell(self, x: float, y: float) -> Tuple[int, int]:
        cx = int((x - self.min_x) / self.cell_w)
        cy = int((y - self.min_y) / self.cell_h)
        cx = max(0, min(self.grid_size - 1, cx))
        cy = max(0, min(self.grid_size - 1, cy))
        return cx, cy

    def add_points(self, xs: np.ndarray, ys: np.ndarray) -> None:
        if len(xs) == 0:
            return
        cx = np.floor((xs - self.min_x) / self.cell_w).astype(np.int32)
        cy = np.floor((ys - self.min_y) / self.cell_h).astype(np.int32)
        mask = (cx >= 0) & (cx < self.grid_size) & (cy >= 0) & (cy < self.grid_size)
        np.add.at(self.density, (cy[mask], cx[mask]), 1)

    def finalize(self, min_visits: int = 2) -> None:
        """Build clean walkable interior & wall-boundary mask via binary morphology."""
        raw = self.density >= min_visits
        if not np.any(raw):
            raw = self.density >= 1
        # Close 1-cell gaps inside corridors and smooth tiny isolated outliers
        closed = ndimage.binary_closing(raw, iterations=1)
        # Keep only components with >= 4 cells to drop telemetry glitches
        labeled, n_comp = ndimage.label(closed)
        if n_comp > 0:
            counts = np.bincount(labeled.ravel())
            keep = counts >= 4
            keep[0] = False
            self.walkable = keep[labeled]
            if not np.any(self.walkable):
                self.walkable = closed
        else:
            self.walkable = closed
        # Wall boundary = non-walkable cells directly adjacent to walkable cells
        dilated = ndimage.binary_dilation(self.walkable, iterations=1)
        self.boundary = dilated & (~self.walkable)

    def project_placeable(
        self,
        x: float,
        y: float,
        z: float,
        vx: float,
        vy: float,
        vz: float,
        max_range_cm: float,
        eye_height_cm: float = 155.0,
    ) -> RayProjectionResult:
        """Project 3D aim ray onto empirical wall boundary or floor plane, clamped to max_range_cm."""
        norm = math.sqrt(vx * vx + vy * vy + vz * vz)
        if norm < 1e-6:
            return RayProjectionResult(x, y, 0.0, "origin")
        vx, vy, vz = vx / norm, vy / norm, vz / norm

        # Floor intersection distance when aiming downward (vz < -0.08)
        floor_dist = max_range_cm
        hit_floor = False
        if vz < -0.08:
            d_floor = eye_height_cm / (-vz)
            if 20.0 <= d_floor <= max_range_cm:
                floor_dist = d_floor
                hit_floor = True

        # Ray-march in 50 cm steps along horizontal direction to find empirical wall boundary
        horiz = math.sqrt(vx * vx + vy * vy)
        if horiz < 1e-4:
            return RayProjectionResult(x, y, 0.0, "floor" if hit_floor else "origin")

        step_cm = 50.0
        limit = floor_dist
        d = step_cm
        prev_x, prev_y = x, y
        started_inside = self._is_walkable(x, y)

        while d <= limit:
            nx = x + vx * d
            ny = y + vy * d
            if started_inside and not self._is_walkable(nx, ny):
                # Hit wall boundary: snap to last walkable boundary edge
                return RayProjectionResult(
                    round((prev_x + nx) * 0.5, 1),
                    round((prev_y + ny) * 0.5, 1),
                    round(d, 1),
                    "wall",
                )
            prev_x, prev_y = nx, ny
            d += step_cm

        final_d = limit
        return RayProjectionResult(
            round(x + vx * final_d, 1),
            round(y + vy * final_d, 1),
            round(final_d, 1),
            "floor" if hit_floor else "range_cap",
        )

    def _is_walkable(self, x: float, y: float) -> bool:
        cx = int((x - self.min_x) / self.cell_w)
        cy = int((y - self.min_y) / self.cell_h)
        if cx < 0 or cx >= self.grid_size or cy < 0 or cy >= self.grid_size:
            return False
        return bool(self.walkable[cy, cx])

    def to_compact_payload(self) -> dict:
        """Export compact run-length / row-bitmask representation for 60fps Canvas rendering."""
        # Downsample or keep 128x128 encoded as hex strings per row (128 bits = 32 hex chars/row = ~4KB!)
        walk_rows: List[str] = []
        wall_rows: List[str] = []
        for r in range(self.grid_size):
            w_bits = 0
            b_bits = 0
            for c in range(self.grid_size):
                if self.walkable[r, c]:
                    w_bits |= 1 << c
                if self.boundary[r, c]:
                    b_bits |= 1 << c
            walk_rows.append(f"{w_bits:032x}")
            wall_rows.append(f"{b_bits:032x}")
        return {
            "gridSize": self.grid_size,
            "bounds": {
                "minX": round(self.min_x, 1),
                "maxX": round(self.max_x, 1),
                "minY": round(self.min_y, 1),
                "maxY": round(self.max_y, 1),
            },
            "walkableHex": walk_rows,
            "wallHex": wall_rows,
        }


@dataclass
class MapLandmarks:
    sites: Dict[str, Tuple[float, float]]  # {"A": (x, y), "B": (x, y), ...}
    defender_spawn: Tuple[float, float]
    attacker_spawn: Tuple[float, float]
    mid_center: Tuple[float, float]

    def label_point(self, x: float, y: float) -> str:
        """Assign deterministic, map-accurate tactical zone label from physical landmarks."""
        # Check distance to bomb sites first
        best_site = None
        best_dist = float("inf")
        for sname, (sx, sy) in self.sites.items():
            d = math.hypot(x - sx, y - sy)
            if d < best_dist:
                best_dist = d
                best_site = sname
        d_def = math.hypot(x - self.defender_spawn[0], y - self.defender_spawn[1])
        d_atk = math.hypot(x - self.attacker_spawn[0], y - self.attacker_spawn[1])
        d_mid = math.hypot(x - self.mid_center[0], y - self.mid_center[1])

        if best_site and best_dist <= 1850.0:
            return f"{best_site} Site"
        if d_def <= 1700.0:
            return "Defender Spawn"
        if d_atk <= 1700.0:
            return "Attacker Spawn"
        if best_site and best_dist <= 3400.0:
            # Distinguish Defender-side approach vs Attacker-side Main
            if d_atk < d_def:
                return f"{best_site} Main"
            return f"{best_site} Link"
        if d_mid <= 2600.0:
            return "Mid"
        return f"{best_site} Approach" if best_site else "Mid"

    def to_dict(self) -> dict:
        return {
            "sites": {k: {"x": round(v[0], 1), "y": round(v[1], 1)} for k, v in self.sites.items()},
            "defenderSpawn": {"x": round(self.defender_spawn[0], 1), "y": round(self.defender_spawn[1], 1)},
            "attackerSpawn": {"x": round(self.attacker_spawn[0], 1), "y": round(self.attacker_spawn[1], 1)},
            "mid": {"x": round(self.mid_center[0], 1), "y": round(self.mid_center[1], 1)},
        }


def discover_map_landmarks(
    plant_points: Sequence[Tuple[float, float]],
    def_spawn_points: Sequence[Tuple[float, float]],
    atk_spawn_points: Sequence[Tuple[float, float]],
    n_sites: int = 2,
) -> MapLandmarks:
    """Discover exact Bomb Site & Spawn centroids purely from real match telemetry."""
    if def_spawn_points:
        d_arr = np.array(def_spawn_points, dtype=np.float64)
        def_spawn = (float(np.median(d_arr[:, 0])), float(np.median(d_arr[:, 1])))
    else:
        def_spawn = (0.0, 0.0)

    if atk_spawn_points:
        a_arr = np.array(atk_spawn_points, dtype=np.float64)
        atk_spawn = (float(np.median(a_arr[:, 0])), float(np.median(a_arr[:, 1])))
    else:
        atk_spawn = (0.0, 0.0)

    sites: Dict[str, Tuple[float, float]] = {}
    if len(plant_points) >= n_sites * 3:
        p_arr = np.array(plant_points, dtype=np.float64)
        km = KMeans(n_clusters=n_sites, n_init=10, random_state=42)
        km.fit(p_arr)
        centers = km.cluster_centers_
        # Order sites deterministically by cross-product angle relative to (atk -> def) axis
        ax = def_spawn[0] - atk_spawn[0]
        ay = def_spawn[1] - atk_spawn[1]
        def _side_key(c: np.ndarray) -> float:
            # Left-to-right from attacker perspective
            rx = c[0] - atk_spawn[0]
            ry = c[1] - atk_spawn[1]
            return ax * ry - ay * rx
        ordered = sorted(centers, key=_side_key)
        labels = ["A", "B", "C"][:n_sites]
        for lbl, c in zip(labels, ordered):
            sites[lbl] = (float(c[0]), float(c[1]))
    elif plant_points:
        p_arr = np.array(plant_points, dtype=np.float64)
        sites["A"] = (float(np.mean(p_arr[:, 0])), float(np.mean(p_arr[:, 1])))

    mid = (
        0.5 * (def_spawn[0] + atk_spawn[0]),
        0.5 * (def_spawn[1] + atk_spawn[1]),
    )
    return MapLandmarks(sites=sites, defender_spawn=def_spawn, attacker_spawn=atk_spawn, mid_center=mid)


class DamageCalibrator:
    """Honest per-ability pitch-to-distance regressor fitted ONLY on damaging abilities.

    Uses 80/20 deterministic holdout split to report true spatial MAE in meters.
    """

    def __init__(self) -> None:
        self.models: Dict[str, dict] = {}

    def fit(self, samples_by_ability: Dict[str, List[Tuple[float, float]]]) -> Dict[str, dict]:
        """samples_by_ability[ability] = list of (view_z, observed_horiz_dist_cm)."""
        report: Dict[str, dict] = {}
        for ability, pairs in samples_by_ability.items():
            # Filter physically plausible projectile distances (1m to 55m)
            clean = [(vz, d) for vz, d in pairs if 100.0 <= d <= 5500.0 and -0.95 <= vz <= 0.95]
            if len(clean) < 25:
                continue
            arr = np.array(clean, dtype=np.float64)
            # Deterministic 80/20 holdout split
            rng = np.random.default_rng(42)
            idx = rng.permutation(len(arr))
            split = int(len(arr) * 0.8)
            train = arr[idx[:split]]
            test = arr[idx[split:]]

            # Polynomial ridge fit: d = w0 + w1 * vz + w2 * vz^2
            X_tr = np.column_stack([np.ones(len(train)), train[:, 0], train[:, 0] ** 2])
            y_tr = train[:, 1]
            reg = np.diag([0.0, 1.0, 5.0])
            w = np.linalg.solve(X_tr.T @ X_tr + reg, X_tr.T @ y_tr)

            X_te = np.column_stack([np.ones(len(test)), test[:, 0], test[:, 0] ** 2])
            preds = np.clip(X_te @ w, 150.0, 4500.0)
            mae_cm = float(np.mean(np.abs(preds - test[:, 1])))
            median_err_cm = float(np.median(np.abs(preds - test[:, 1])))
            baseline_mae_cm = float(np.mean(np.abs(np.median(y_tr) - test[:, 1])))

            model_info = {
                "weights": [round(float(v), 3) for v in w],
                "trainSamples": int(len(train)),
                "holdoutSamples": int(len(test)),
                "holdoutMaeMeters": round(mae_cm / 100.0, 2),
                "holdoutMedianMeters": round(median_err_cm / 100.0, 2),
                "baselineMaeMeters": round(baseline_mae_cm / 100.0, 2),
                "medianDistMeters": round(float(np.median(arr[:, 1])) / 100.0, 2),
            }
            self.models[ability] = model_info
            report[ability] = model_info
        return report

    def predict_impact(
        self, ability: str, x: float, y: float, vx: float, vy: float, vz: float
    ) -> Optional[Tuple[float, float, float]]:
        """Predict calibrated 2D impact point for a damaging ability, or None if uncalibrated."""
        m = self.models.get(ability)
        if not m:
            return None
        horiz = math.hypot(vx, vy)
        if horiz < 1e-4:
            return None
        w0, w1, w2 = m["weights"]
        dist_cm = max(150.0, min(4200.0, w0 + w1 * vz + w2 * vz * vz))
        ux, uy = vx / horiz, vy / horiz
        return (round(x + ux * dist_cm, 1), round(y + uy * dist_cm, 1), round(dist_cm, 1))
