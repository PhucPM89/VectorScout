"""Physically grounded 2.5D spatial geometry & Shift-Left Physics Gate for VectorScout v2.

Core invariants:
1. 2.5D Elevation-Aware WalkableMapGrid (160x160 cells storing z_min & z_max per cell)
   reconstructed from millions of real pro coordinates — fills single-cell interior noise
   via binary_fill_holes WITHOUT closing exterior thin walls/chokepoints.
2. Placeable utility:
   - Thrown placeables (Viper Poison Cloud, Cypher Cyber Cage, Deadlock Barrier Mesh)
     integrate a true parabolic gravity flight arc (v0 + g) against walls & floor.
   - Anchored placeables (Trapwire, Spycam, Turret, Alarmbot, Arc Rose, Shear, Trademark,
     Sonic Sensor) ray-march 3D aim vectors against 2.5D wall/ledge/floor boundaries.
3. Shift-Left Physics Gate in DamageCalibrator:
   - Fits a pitch-angle ridge regressor on 80/20 deterministic holdout.
   - AUTOMATICALLY REJECTS any ability whose holdout MAE fails to beat the median baseline
     by at least `min_gain_m = 0.30m` (e.g., tactical map-pad ults like Orbital Strike,
     Guided Salvo, Armageddon, or linear beams like Hunter's Fury).
   - Rejected abilities fall back cleanly to honest `aim_corridor` rendering and are audited
     transparently in the UI's Physics Gate table.
4. All probabilities expose Wilson 95% confidence intervals and exact k/n sample counts.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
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
    """Empirical 2.5D elevation-aware walkable & wall-boundary grid."""

    def __init__(
        self,
        map_name: str,
        min_x: float,
        max_x: float,
        min_y: float,
        max_y: float,
        grid_size: int = 160,
    ) -> None:
        self.map_name = map_name
        pad_x = max(220.0, (max_x - min_x) * 0.035)
        pad_y = max(220.0, (max_y - min_y) * 0.035)
        self.min_x = float(min_x - pad_x)
        self.max_x = float(max_x + pad_x)
        self.min_y = float(min_y - pad_y)
        self.max_y = float(max_y + pad_y)
        self.grid_size = grid_size
        self.cell_w = (self.max_x - self.min_x) / grid_size
        self.cell_h = (self.max_y - self.min_y) / grid_size
        self.density = np.zeros((grid_size, grid_size), dtype=np.int32)
        self.z_min = np.full((grid_size, grid_size), np.inf, dtype=np.float32)
        self.z_max = np.full((grid_size, grid_size), -np.inf, dtype=np.float32)
        self.walkable = np.zeros((grid_size, grid_size), dtype=bool)
        self.boundary = np.zeros((grid_size, grid_size), dtype=bool)

    def add_points(
        self,
        xs: np.ndarray,
        ys: np.ndarray,
        zs: Optional[np.ndarray] = None,
    ) -> None:
        if len(xs) == 0:
            return
        cx = np.floor((xs - self.min_x) / self.cell_w).astype(np.int32)
        cy = np.floor((ys - self.min_y) / self.cell_h).astype(np.int32)
        mask = (cx >= 0) & (cx < self.grid_size) & (cy >= 0) & (cy < self.grid_size)
        cx_m, cy_m = cx[mask], cy[mask]
        np.add.at(self.density, (cy_m, cx_m), 1)
        if zs is not None:
            zf = zs[mask].astype(np.float32)
            valid_z = np.isfinite(zf)
            if np.any(valid_z):
                np.minimum.at(self.z_min, (cy_m[valid_z], cx_m[valid_z]), zf[valid_z])
                np.maximum.at(self.z_max, (cy_m[valid_z], cx_m[valid_z]), zf[valid_z])

    def finalize(self, min_visits: int = 2) -> None:
        """Build crisp 2.5D walkable mask preserving ALL interior walls, pillars, and chokes.

        NEVER uses global binary_fill_holes (which erases interior walls enclosed by corridor loops!).
        Instead fills ONLY isolated 1-2 cell telemetry specks while keeping every real wall intact.
        """
        nz = self.density[self.density > 0]
        if len(nz) > 200 and int(np.sum(nz)) > 25000:
            # Scale-invariant density threshold (no hardcoded cap!) drops airborne/jump pixels over walls
            # across both 150k-pt maps (Abyss) and 1.2M-pt maps (Haven/Lotus).
            adaptive_min = max(min_visits, int(np.percentile(nz, 24)))
            raw = self.density >= adaptive_min
        else:
            raw = self.density >= min_visits
        if not np.any(raw):
            raw = self.density >= 1

        # Fill ONLY tiny 1-2 cell non-walkable specks inside dense corridors (preserve real walls >= 3 cells!)
        inv_lbl, n_inv = ndimage.label(~raw)
        if n_inv > 0:
            inv_counts = np.bincount(inv_lbl.ravel())
            tiny_holes = (inv_counts <= 2) & (np.arange(len(inv_counts)) > 0)
            cleaned = raw | tiny_holes[inv_lbl]
        else:
            cleaned = raw

        # Drop isolated tiny walkable glitches (< 4 cells)
        labeled, n_comp = ndimage.label(cleaned)
        if n_comp > 0:
            counts = np.bincount(labeled.ravel())
            keep = counts >= 4
            keep[0] = False
            self.walkable = keep[labeled]
            if not np.any(self.walkable):
                self.walkable = cleaned
        else:
            self.walkable = cleaned
        dilated = ndimage.binary_dilation(self.walkable, iterations=1)
        self.boundary = dilated & (~self.walkable)

    def _cell_state(self, x: float, y: float, ray_z: float, has_z: bool) -> str:
        cx = int((x - self.min_x) / self.cell_w)
        cy = int((y - self.min_y) / self.cell_h)
        if cx < 0 or cx >= self.grid_size or cy < 0 or cy >= self.grid_size:
            return "wall"
        if not self.walkable[cy, cx]:
            return "wall"
        if has_z:
            c_zmin = float(self.z_min[cy, cx])
            if np.isfinite(c_zmin):
                if ray_z < c_zmin - 35.0:
                    return "wall"  # Hit raised platform / wall face below walkable surface
                if ray_z <= c_zmin + 18.0:
                    return "floor"
        return "open"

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
        is_thrown_placeable: bool = False,
        is_ground_placeable: bool = False,
    ) -> RayProjectionResult:
        """Project 3D aim ray (or parabolic orb arc) onto 2.5D empirical walls & floors."""
        norm = math.sqrt(vx * vx + vy * vy + vz * vz)
        if norm < 1e-6:
            return RayProjectionResult(x, y, 0.0, "origin")
        vx, vy, vz = vx / norm, vy / norm, vz / norm
        has_z = bool(np.any(np.isfinite(self.z_min)))

        # Mode A: Parabolic gravity arc for thrown placeables (Poison Cloud, Cyber Cage, Barrier Mesh)
        if is_thrown_placeable:
            v0 = 1320.0
            g = 980.0
            px, py, pz = x, y, z + eye_height_cm
            pvx, pvy, pvz = vx * v0, vy * v0, vz * v0
            dt_s = 0.04
            for _ in range(55):
                nx = px + pvx * dt_s
                ny = py + pvy * dt_s
                pvz -= g * dt_s
                nz = pz + pvz * dt_s
                dist = math.hypot(nx - x, ny - y)
                if dist >= 70.0:
                    st = self._cell_state(nx, ny, nz, has_z)
                    if st == "wall":
                        return RayProjectionResult(round(px, 1), round(py, 1), round(dist, 1), "wall")
                    if nz <= z + 15.0 or st == "floor":
                        return RayProjectionResult(round(nx, 1), round(ny, 1), round(dist, 1), "floor")
                if dist >= max_range_cm:
                    return RayProjectionResult(round(nx, 1), round(ny, 1), round(dist, 1), "range_cap")
                px, py, pz = nx, ny, nz
            return RayProjectionResult(round(px, 1), round(py, 1), round(math.hypot(px - x, py - y), 1), "floor")

        # Mode B: Direct 3D ray-march for anchored placeables (Trapwire, Spycam, Turret, Arc Rose, Shear, Trademark)
        horiz = math.hypot(vx, vy)
        if horiz < 1e-4:
            return RayProjectionResult(round(x, 1), round(y, 1), 0.0, "floor" if vz < 0 else "origin")

        step_cm = 35.0
        eye_z = z + eye_height_cm
        prev_x, prev_y = x, y
        d = step_cm
        started_inside = self._is_walkable(x, y)

        while d <= max_range_cm:
            nx = x + vx * d
            ny = y + vy * d
            nz = eye_z + vz * d
            if nz <= z + 15.0:
                return RayProjectionResult(round(nx, 1), round(ny, 1), round(d, 1), "floor")
            if started_inside and d >= 50.0:
                st = self._cell_state(nx, ny, nz, has_z)
                if st == "wall":
                    return RayProjectionResult(
                        round(0.5 * (prev_x + nx), 1),
                        round(0.5 * (prev_y + ny), 1),
                        round(d, 1),
                        "wall",
                    )
                if st == "floor":
                    return RayProjectionResult(round(nx, 1), round(ny, 1), round(d, 1), "floor")
            prev_x, prev_y = nx, ny
            d += step_cm

        # If ground-placed device (Turret/Alarmbot/Trademark/Shear/Lockdown/Rendezvous/Barrier Orb)
        # reaches open walkable floor at max placement range, it snaps vertically onto the ground plane!
        end_x = round(x + vx * max_range_cm, 1)
        end_y = round(y + vy * max_range_cm, 1)
        if is_ground_placeable and self._is_walkable(end_x, end_y):
            return RayProjectionResult(end_x, end_y, round(max_range_cm, 1), "floor")

        return RayProjectionResult(end_x, end_y, round(max_range_cm, 1), "range_cap")

    def _is_walkable(self, x: float, y: float) -> bool:
        cx = int((x - self.min_x) / self.cell_w)
        cy = int((y - self.min_y) / self.cell_h)
        if cx < 0 or cx >= self.grid_size or cy < 0 or cy >= self.grid_size:
            return False
        return bool(self.walkable[cy, cx])

    def to_compact_payload(self) -> dict:
        """Export crisp 128x128 downsampled hex bitmask + 2.5D elevation stats for fast 60fps Canvas."""
        out_n = 128
        # Downsample 160x160 -> 128x128 for compact ~9KB JSON per map while keeping physics at full 160x160
        scale = self.grid_size / out_n
        walk_rows: List[str] = []
        wall_rows: List[str] = []
        for r in range(out_n):
            sr0 = int(r * scale)
            sr1 = min(self.grid_size, max(sr0 + 1, int((r + 1) * scale)))
            w_bits = 0
            b_bits = 0
            for c in range(out_n):
                sc0 = int(c * scale)
                sc1 = min(self.grid_size, max(sc0 + 1, int((c + 1) * scale)))
                if np.any(self.walkable[sr0:sr1, sc0:sc1]):
                    w_bits |= 1 << c
                if np.any(self.boundary[sr0:sr1, sc0:sc1]):
                    b_bits |= 1 << c
            walk_rows.append(f"{w_bits:032x}")
            wall_rows.append(f"{b_bits:032x}")

        valid_z = self.z_min[np.isfinite(self.z_min)]
        z_span_m = round(float((np.percentile(valid_z, 98) - np.percentile(valid_z, 2)) / 100.0), 1) if len(valid_z) > 20 else 0.0
        return {
            "gridSize": out_n,
            "physicsGridSize": self.grid_size,
            "elevationSpanMeters": z_span_m,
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
    sites: Dict[str, Tuple[float, float]]
    defender_spawn: Tuple[float, float]
    attacker_spawn: Tuple[float, float]
    mid_center: Tuple[float, float]
    callouts: Optional[List[dict]] = None
    minimap_meta: Optional[dict] = None

    def label_point(self, x: float, y: float) -> str:
        """Return official Riot tournament callout (e.g. 'A Rubble', 'B Pillars', 'C Waterfall')."""
        if self.callouts:
            best_name = None
            best_d = float("inf")
            for c in self.callouts:
                d = math.hypot(x - c["x"], y - c["y"])
                if d < best_d:
                    best_d = d
                    best_name = c["name"]
            if best_name:
                return best_name
        # Fallback if map not in callouts catalog
        best_site = None
        best_dist = float("inf")
        for sname, (sx, sy) in self.sites.items():
            d = math.hypot(x - sx, y - sy)
            if d < best_dist:
                best_dist = d
                best_site = sname
        d_def = math.hypot(x - self.defender_spawn[0], y - self.defender_spawn[1])
        d_atk = math.hypot(x - self.attacker_spawn[0], y - self.attacker_spawn[1])
        if best_site and best_dist <= 1850.0:
            return f"{best_site} Site"
        if d_def <= 1700.0:
            return "Defender Spawn"
        if d_atk <= 1700.0:
            return "Attacker Spawn"
        if best_site and best_dist <= 3400.0:
            return f"{best_site} Main" if d_atk < d_def else f"{best_site} Link"
        return "Mid"

    def site_of_point(self, x: float, y: float) -> Optional[str]:
        """Map any world coordinate to official superRegion site ('A'|'B'|'C') or None if Mid/Spawn."""
        if self.callouts:
            best_sr = None
            best_d = float("inf")
            for c in self.callouts:
                d = math.hypot(x - c["x"], y - c["y"])
                if d < best_d:
                    best_d = d
                    best_sr = c.get("superRegion", "")
            if best_sr in self.sites:
                return best_sr
            return None
        return self.nearest_site(x, y)

    def nearest_site(self, x: float, y: float) -> Optional[str]:
        best_site = None
        best_dist = float("inf")
        for sname, (sx, sy) in self.sites.items():
            d = math.hypot(x - sx, y - sy)
            if d < best_dist:
                best_dist = d
                best_site = sname
        return best_site

    def to_dict(self) -> dict:
        out = {
            "sites": {k: {"x": round(v[0], 1), "y": round(v[1], 1)} for k, v in self.sites.items()},
            "defenderSpawn": {"x": round(self.defender_spawn[0], 1), "y": round(self.defender_spawn[1], 1)},
            "attackerSpawn": {"x": round(self.attacker_spawn[0], 1), "y": round(self.attacker_spawn[1], 1)},
            "mid": {"x": round(self.mid_center[0], 1), "y": round(self.mid_center[1], 1)},
        }
        if self.callouts:
            out["callouts"] = self.callouts
        if self.minimap_meta:
            out["minimap"] = self.minimap_meta
        return out


_OFFICIAL_CALLOUTS_CACHE: Optional[Dict[str, dict]] = None


def load_official_map_callouts() -> Dict[str, dict]:
    global _OFFICIAL_CALLOUTS_CACHE
    if _OFFICIAL_CALLOUTS_CACHE is None:
        p = Path(__file__).resolve().parent / "map_callouts.json"
        if p.exists():
            _OFFICIAL_CALLOUTS_CACHE = json.loads(p.read_text(encoding="utf-8"))
        else:
            _OFFICIAL_CALLOUTS_CACHE = {}
    return _OFFICIAL_CALLOUTS_CACHE


def discover_map_landmarks(
    plant_points: Sequence[Tuple[float, float]],
    def_spawn_points: Sequence[Tuple[float, float]],
    atk_spawn_points: Sequence[Tuple[float, float]],
    n_sites: int = 2,
    map_name: Optional[str] = None,
) -> MapLandmarks:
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

    official_all = load_official_map_callouts()
    official = official_all.get(map_name.lower()) if map_name else None

    if official and official.get("callouts"):
        cos_by_name = {c["name"].upper(): c for c in official["callouts"]}
        if "DEFENDER SPAWN" in cos_by_name:
            ds_co = cos_by_name["DEFENDER SPAWN"]
            def_spawn = (float(ds_co["x"]), float(ds_co["y"]))
        if "ATTACKER SPAWN" in cos_by_name and map_name and map_name.lower() != "summit":
            as_co = cos_by_name["ATTACKER SPAWN"]
            atk_spawn = (float(as_co["x"]), float(as_co["y"]))

    sites: Dict[str, Tuple[float, float]] = {}
    if official and official.get("sites"):
        # Use exact official Riot site identity (prevents A/C swaps!) refined by nearest plant cluster
        official_sites = {k: (float(v["x"]), float(v["y"])) for k, v in official["sites"].items()}
        if len(plant_points) >= len(official_sites) * 3:
            p_arr = np.array(plant_points, dtype=np.float64)
            # Snap each plant to its closest official site to get exact default-plant centroid
            by_site: Dict[str, List[Tuple[float, float]]] = {k: [] for k in official_sites}
            for px, py in plant_points:
                best_k = min(official_sites.keys(), key=lambda k: math.hypot(px - official_sites[k][0], py - official_sites[k][1]))
                by_site[best_k].append((px, py))
            for k, orig_pt in official_sites.items():
                if len(by_site[k]) >= 3:
                    arr_k = np.array(by_site[k], dtype=np.float64)
                    sites[k] = (float(np.median(arr_k[:, 0])), float(np.median(arr_k[:, 1])))
                else:
                    sites[k] = orig_pt
        else:
            sites = official_sites
    elif len(plant_points) >= n_sites * 3:
        p_arr = np.array(plant_points, dtype=np.float64)
        km = KMeans(n_clusters=n_sites, n_init=10, random_state=42)
        km.fit(p_arr)
        centers = km.cluster_centers_
        ax = def_spawn[0] - atk_spawn[0]
        ay = def_spawn[1] - atk_spawn[1]
        ordered = sorted(centers, key=lambda c: ax * (c[1] - atk_spawn[1]) - ay * (c[0] - atk_spawn[0]))
        for lbl, c in zip(["A", "B", "C"][:n_sites], ordered):
            sites[lbl] = (float(c[0]), float(c[1]))
    elif plant_points:
        p_arr = np.array(plant_points, dtype=np.float64)
        sites["A"] = (float(np.mean(p_arr[:, 0])), float(np.mean(p_arr[:, 1])))

    mid = (0.5 * (def_spawn[0] + atk_spawn[0]), 0.5 * (def_spawn[1] + atk_spawn[1]))
    minimap_meta = None
    callouts_list = None
    if official:
        callouts_list = official.get("callouts")
        minimap_meta = {
            "image": official["minimapImage"],
            "xMultiplier": official["xMultiplier"],
            "yMultiplier": official["yMultiplier"],
            "xScalarToAdd": official["xScalarToAdd"],
            "yScalarToAdd": official["yScalarToAdd"],
            "alignmentHitRate": official["alignmentHitRate"],
        }
    return MapLandmarks(
        sites=sites,
        defender_spawn=def_spawn,
        attacker_spawn=atk_spawn,
        mid_center=mid,
        callouts=callouts_list,
        minimap_meta=minimap_meta,
    )


class DamageCalibrator:
    """Per-ability pitch-to-distance regressor gated by a strict Shift-Left Physics Gate.

    Any ability whose 80/20 holdout MAE does not beat the median baseline by >= `min_gain_m`
    (default 0.30m) is REJECTED automatically and never used to project impact coordinates.
    Both passed and rejected entries are returned in the audit report for full transparency.
    """

    def __init__(self, min_gain_m: float = 0.30) -> None:
        self.min_gain_m = min_gain_m
        self.models: Dict[str, dict] = {}
        self.audit_report: Dict[str, dict] = {}

    def fit(
        self,
        samples_by_ability: Dict[str, List[Tuple[float, float]]],
        physics_notes: Optional[Dict[str, str]] = None,
    ) -> Dict[str, dict]:
        report: Dict[str, dict] = {}
        notes = physics_notes or {}
        for ability, pairs in samples_by_ability.items():
            clean = [(vz, d) for vz, d in pairs if 100.0 <= d <= 5500.0 and -0.95 <= vz <= 0.95]
            if len(clean) < 25:
                continue
            arr = np.array(clean, dtype=np.float64)
            rng = np.random.default_rng(42)
            idx = rng.permutation(len(arr))
            split = int(len(arr) * 0.8)
            train = arr[idx[:split]]
            test = arr[idx[split:]]

            X_tr = np.column_stack([np.ones(len(train)), train[:, 0], train[:, 0] ** 2])
            y_tr = train[:, 1]
            reg = np.diag([0.0, 1.0, 5.0])
            w = np.linalg.solve(X_tr.T @ X_tr + reg, X_tr.T @ y_tr)

            X_te = np.column_stack([np.ones(len(test)), test[:, 0], test[:, 0] ** 2])
            preds = np.clip(X_te @ w, 150.0, 4500.0)
            mae_m = round(float(np.mean(np.abs(preds - test[:, 1]))) / 100.0, 2)
            med_err_m = round(float(np.median(np.abs(preds - test[:, 1]))) / 100.0, 2)
            base_mae_m = round(float(np.mean(np.abs(np.median(y_tr) - test[:, 1]))) / 100.0, 2)
            gain_m = round(base_mae_m - mae_m, 2)
            passed = gain_m >= self.min_gain_m

            info = {
                "weights": [round(float(v), 3) for v in w],
                "trainSamples": int(len(train)),
                "holdoutSamples": int(len(test)),
                "holdoutMaeMeters": mae_m,
                "holdoutMedianMeters": med_err_m,
                "baselineMaeMeters": base_mae_m,
                "gainMeters": gain_m,
                "medianDistMeters": round(float(np.median(arr[:, 1])) / 100.0, 2),
                "gatePassed": passed,
                "rejectionReason": (
                    ""
                    if passed
                    else (notes.get(ability) or f"Gain {gain_m:+.2f}m < +{self.min_gain_m:.2f}m threshold; downgraded to Aim Corridor")
                ),
            }
            report[ability] = info
            if passed:
                self.models[ability] = info
        self.audit_report = report
        return report

    def predict_impact(
        self, ability: str, x: float, y: float, vx: float, vy: float, vz: float
    ) -> Optional[Tuple[float, float, float]]:
        """Predict calibrated 2D impact ONLY for abilities that PASSED the Shift-Left Physics Gate."""
        m = self.models.get(ability)
        if not m or not m.get("gatePassed"):
            return None
        horiz = math.hypot(vx, vy)
        if horiz < 1e-4:
            return None
        w0, w1, w2 = m["weights"]
        dist_cm = max(150.0, min(4200.0, w0 + w1 * vz + w2 * vz * vz))
        ux, uy = vx / horiz, vy / horiz
        return (round(x + ux * dist_cm, 1), round(y + uy * dist_cm, 1), round(dist_cm, 1))
