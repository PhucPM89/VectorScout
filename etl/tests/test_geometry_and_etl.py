"""Unit tests for VectorScout spatial geometry, statistical CI, and GRID hygiene rules."""

from __future__ import annotations

import numpy as np
import pytest

from etl.constants import classify_time_bucket, get_ability_meta
from etl.extract_val import select_supplement_pose
from etl.geometry import DamageCalibrator, WalkableMapGrid, discover_map_landmarks, wilson_ci


def test_wilson_ci_bounds_and_monotonicity():
    lo, hi = wilson_ci(24, 40)
    assert 0.44 < lo < 0.60 < hi < 0.75
    assert wilson_ci(0, 0) == (0.0, 0.0)
    lo_big, hi_big = wilson_ci(240, 400)
    # Larger sample size narrows CI width
    assert (hi_big - lo_big) < (hi - lo)


def test_placeable_ray_projection_hits_empirical_wall():
    # Build a synthetic rectangular walkable room [1000..3000, 1000..3000]
    grid = WalkableMapGrid("testmap", 0.0, 4000.0, 0.0, 4000.0, grid_size=64)
    xs, ys = np.meshgrid(np.linspace(1100, 2900, 40), np.linspace(1100, 2900, 40))
    grid.add_points(xs.ravel(), ys.ravel())
    grid.finalize(min_visits=1)

    # Aim horizontally right (+x) from x=2500 toward the wall at x=3000 (max range 1000cm)
    res = grid.project_placeable(2500.0, 2000.0, 100.0, 1.0, 0.0, 0.0, max_range_cm=1000.0)
    assert res.hit_type == "wall"
    assert 2900.0 <= res.proj_x <= 3200.0
    assert abs(res.proj_y - 2000.0) < 50.0

    # Aim steeply downward -> hits floor before wall
    res_floor = grid.project_placeable(2000.0, 2000.0, 100.0, 0.6, 0.0, -0.8, max_range_cm=1000.0)
    assert res_floor.hit_type == "floor"
    assert res_floor.distance_cm < 300.0


def test_supplement_quality_rules_gap_exceeded_never_uses_interpolated():
    rec = {
        "quality": "gap_exceeded",
        "frame_before": {"offset_ms": -120, "position": {"x": 10, "y": 20, "z": 0}, "view": {"x": 1, "y": 0, "z": 0}},
        "frame_after": {"offset_ms": 1400, "position": {"x": 999, "y": 999, "z": 0}, "view": {"x": 0, "y": 1, "z": 0}},
        "interpolated": {"position": {"x": 500, "y": 500, "z": 0}, "view": {"x": 0.7, "y": 0.7, "z": 0}},
    }
    pose, is_5hz = select_supplement_pose(rec)
    assert pose is not None
    assert pose["position"]["x"] == 10  # Picked closer frame_before (-120ms), NOT interpolated
    assert is_5hz is False

    rec_ok = dict(rec, quality="ok", frame_after={"offset_ms": 80, "position": {"x": 15, "y": 25, "z": 0}, "view": {"x": 1, "y": 0, "z": 0}})
    pose_ok, is_5hz_ok = select_supplement_pose(rec_ok)
    assert pose_ok["position"]["x"] == 500  # Used interpolated when quality == ok
    assert is_5hz_ok is True


def test_time_buckets_for_4d_operator_profiler():
    assert classify_time_bucket(-5.0) == "pre"
    assert classify_time_bucket(0.0) == "0-20s"
    assert classify_time_bucket(19.9) == "0-20s"
    assert classify_time_bucket(20.0) == "20-40s"
    assert classify_time_bucket(39.9) == "20-40s"
    assert classify_time_bucket(40.0) == "40s+"


def test_damage_calibrator_holdout_mae_and_honesty():
    rng = np.random.default_rng(7)
    vz = rng.uniform(-0.3, 0.6, size=120)
    # True physical relationship: higher pitch => longer throw + noise
    dist = 1400.0 + 1800.0 * vz + rng.normal(0, 120.0, size=120)
    cal = DamageCalibrator()
    rep = cal.fit({"nanoswarm": list(zip(vz.tolist(), dist.tolist()))})
    assert "nanoswarm" in rep
    assert rep["nanoswarm"]["holdoutMaeMeters"] < rep["nanoswarm"]["baselineMaeMeters"]
    pred = cal.predict_impact("nanoswarm", 1000.0, 1000.0, 1.0, 0.0, 0.3)
    assert pred is not None and pred[0] > 2500.0
    # Non-calibrated ability returns None (never fabricates!)
    assert cal.predict_impact("recon-bolt", 1000.0, 1000.0, 1.0, 0.0, 0.3) is None


def test_discover_map_landmarks_orders_sites_and_labels():
    plants = [(1000.0, 3000.0)] * 10 + [(5000.0, 3000.0)] * 10
    def_sp = [(3000.0, 5000.0)] * 5
    atk_sp = [(3000.0, 1000.0)] * 5
    lm = discover_map_landmarks(plants, def_sp, atk_sp, n_sites=2)
    assert set(lm.sites.keys()) == {"A", "B"}
    assert lm.label_point(1050.0, 3050.0).endswith("Site")
    assert lm.label_point(3000.0, 5000.0) == "Defender Spawn"
    assert lm.label_point(3000.0, 1000.0) == "Attacker Spawn"


def test_ability_taxonomy_separation():
    assert get_ability_meta("trapwire").category == "placeable"
    assert get_ability_meta("trapwire").damage_calibratable is False
    assert get_ability_meta("nanoswarm").damage_calibratable is True
    assert get_ability_meta("recon-bolt").damage_calibratable is False
