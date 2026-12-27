"""Unit tests for VectorScout v2: 2.5D grid, thrown-orb arcs, Shift-Left Physics Gate, Bayesian Tells & GRID hygiene."""

from __future__ import annotations

import math

import numpy as np

from etl.backtest import fit_empirical_bayes_joint_model, predict_joint_site_posteriors
from etl.constants import classify_time_bucket, get_ability_meta
from etl.extract_val import _build_bayesian_tells, patch_sort_key, select_supplement_pose
from etl.geometry import DamageCalibrator, MapLandmarks, WalkableMapGrid, discover_map_landmarks, wilson_ci


def test_wilson_ci_bounds_and_monotonicity():
    lo, hi = wilson_ci(24, 40)
    assert 0.44 < lo < 0.60 < hi < 0.75
    assert wilson_ci(0, 0) == (0.0, 0.0)
    lo_big, hi_big = wilson_ci(240, 400)
    assert (hi_big - lo_big) < (hi - lo)


def test_25d_elevation_grid_wall_and_thrown_orb_arc():
    grid = WalkableMapGrid("testmap", 0.0, 4000.0, 0.0, 4000.0, grid_size=64)
    xs, ys = np.meshgrid(np.linspace(1100, 2900, 40), np.linspace(1100, 2900, 40))
    zs = np.zeros_like(xs)
    # Raised platform on x > 2400 (z = +300 cm, like Heaven/ledge)
    zs[xs > 2400] = 300.0
    grid.add_points(xs.ravel(), ys.ravel(), zs.ravel())
    grid.finalize(min_visits=1)

    # Low horizontal ray from z=0 at x=2000 aiming right hits the raised z=300 ledge wall around x=2400!
    res = grid.project_placeable(2000.0, 2000.0, 0.0, 1.0, 0.0, 0.0, max_range_cm=1000.0)
    assert res.hit_type == "wall"
    assert 2300.0 <= res.proj_x <= 2600.0

    # Thrown orb (Viper Poison Cloud) aimed slightly upward lands on floor via gravity arc (NOT range_cap)
    res_orb = grid.project_placeable(
        1500.0, 2000.0, 0.0, 0.96, 0.0, 0.25, max_range_cm=1350.0, is_thrown_placeable=True
    )
    assert res_orb.hit_type in ("floor", "wall")
    assert res_orb.distance_cm > 250.0


def test_25d_grid_preserves_enclosed_interior_walls():
    """Regression test: corridor loops enclosing an interior pillar MUST keep the pillar as wall."""
    grid = WalkableMapGrid("donut", 0.0, 4000.0, 0.0, 4000.0, grid_size=64)
    xs, ys = np.meshgrid(np.linspace(600, 3400, 60), np.linspace(600, 3400, 60))
    # Carve out a solid 800x800 cm central pillar [1600..2400, 1600..2400]
    outside_pillar = ~((xs >= 1600) & (xs <= 2400) & (ys >= 1600) & (ys <= 2400))
    grid.add_points(xs[outside_pillar], ys[outside_pillar], np.zeros(int(np.sum(outside_pillar))))
    grid.finalize(min_visits=1)

    # Center of pillar MUST remain non-walkable wall!
    assert grid._is_walkable(2000.0, 2000.0) is False
    # Ray from x=1200 aiming right (+x) MUST hit the interior pillar wall around x=1600!
    res = grid.project_placeable(1200.0, 2000.0, 0.0, 1.0, 0.0, 0.0, max_range_cm=1000.0)
    assert res.hit_type == "wall"
    assert 1500.0 <= res.proj_x <= 1750.0


def test_shift_left_physics_gate_rejects_noisy_map_pad_abilities():
    rng = np.random.default_rng(7)
    vz = rng.uniform(-0.3, 0.6, size=140)
    # True 3D ballistic throw: strong pitch signal -> PASS
    dist_good = 1400.0 + 1800.0 * vz + rng.normal(0, 120.0, size=140)
    # Map-pad global ability: distance totally independent of camera pitch -> REJECT
    dist_pad = rng.uniform(800.0, 3200.0, size=140)

    cal = DamageCalibrator(min_gain_m=0.30)
    rep = cal.fit(
        {"nanoswarm": list(zip(vz.tolist(), dist_good.tolist())), "orbital-strike": list(zip(vz.tolist(), dist_pad.tolist()))},
        physics_notes={"orbital-strike": "Map-pad targeted"},
    )
    assert rep["nanoswarm"]["gatePassed"] is True
    assert rep["orbital-strike"]["gatePassed"] is False
    assert "Map-pad" in rep["orbital-strike"]["rejectionReason"]
    # Passed model predicts impact; rejected model strictly returns None!
    assert cal.predict_impact("nanoswarm", 1000.0, 1000.0, 1.0, 0.0, 0.3) is not None
    assert cal.predict_impact("orbital-strike", 1000.0, 1000.0, 1.0, 0.0, 0.3) is None


def test_bayesian_early_tell_posterior_engine():
    lm = MapLandmarks(
        sites={"A": (1000.0, 1000.0), "B": (5000.0, 1000.0)},
        defender_spawn=(3000.0, 5000.0),
        attacker_spawn=(3000.0, 0.0),
        mid_center=(3000.0, 2500.0),
    )
    # Build 30 synthetic defense rounds:
    # 10 rounds with ("arc-rose", "B Link") -> 9/10 have A weak/solo!
    # 20 rounds without it -> only 4/20 have A weak/solo!
    recs = []
    for i in range(10):
        recs.append({
            "weakSites": {"A"} if i < 9 else {"B"},
            "earlyTells": {("arc-rose", "B Link")},
            "setupId": "setup-1",
            "opZones": {"B Site"},
            "won": i % 2 == 0,
            "replayId": "r1",
        })
    for i in range(20):
        recs.append({
            "weakSites": {"A"} if i < 4 else {"B"},
            "earlyTells": {("dark-cover", "A Main")},
            "setupId": "setup-2",
            "opZones": {"A Site"},
            "won": i % 2 == 0,
            "replayId": "r2",
        })
    bt = _build_bayesian_tells(recs, lm)
    assert bt["totalDefRounds"] == 30
    assert len(bt["tells"]) >= 1
    top = bt["tells"][0]
    assert top["ability"] == "arc-rose"
    assert top["targetWeakSite"] == "A"
    assert top["posterior"] == 0.9
    assert top["lift"] > 2.0
    assert top["opPosterior"]["zone"] == "B Site"


def test_supplement_quality_rules_gap_exceeded_never_uses_interpolated():
    rec = {
        "quality": "gap_exceeded",
        "frame_before": {"offset_ms": -120, "position": {"x": 10, "y": 20, "z": 0}, "view": {"x": 1, "y": 0, "z": 0}},
        "frame_after": {"offset_ms": 1400, "position": {"x": 999, "y": 999, "z": 0}, "view": {"x": 0, "y": 1, "z": 0}},
        "interpolated": {"position": {"x": 500, "y": 500, "z": 0}, "view": {"x": 0.7, "y": 0.7, "z": 0}},
    }
    pose, is_5hz = select_supplement_pose(rec)
    assert pose is not None and pose["position"]["x"] == 10 and is_5hz is False


def test_time_buckets_and_patch_sorting():
    assert classify_time_bucket(-5.0) == "pre"
    assert classify_time_bucket(12.0) == "0-20s"
    assert classify_time_bucket(25.0) == "20-40s"
    assert classify_time_bucket(45.0) == "40s+"
    assert sorted(["10.11", "10.04", "11.00", "12.07"], key=patch_sort_key) == ["10.04", "10.11", "11.00", "12.07"]


def test_discover_map_landmarks_and_taxonomy():
    plants = [(1000.0, 3000.0)] * 10 + [(5000.0, 3000.0)] * 10
    lm = discover_map_landmarks(plants, [(3000.0, 5000.0)] * 5, [(3000.0, 1000.0)] * 5, n_sites=2)
    assert set(lm.sites.keys()) == {"A", "B"}
    assert get_ability_meta("poison-cloud").is_thrown_placeable is True
    assert get_ability_meta("trapwire").is_thrown_placeable is False


def test_official_riot_lotus_callouts_prevent_site_swap():
    lm = discover_map_landmarks([], [], [], n_sites=3, map_name="lotus")
    # Official Riot Lotus A Site is at y ~ +5557; C Site is at y ~ -4819 (fixes v1/v2 A<->C swap!)
    assert lm.sites["A"][1] > 3000.0
    assert lm.sites["C"][1] < -2000.0
    assert lm.label_point(4401.0, 4918.0) == "A Rubble"
    assert lm.site_of_point(4401.0, 4918.0) == "A"
    # Official Riot Lotus spawns must anchor far from B Site (prevents B-site DEF SPAWN overlap)
    b_dist = math.hypot(lm.defender_spawn[0] - lm.sites["B"][0], lm.defender_spawn[1] - lm.sites["B"][1])
    assert b_dist > 2500.0
    assert lm.defender_spawn[0] > 8500.0
    assert lm.attacker_spawn[0] < 2500.0


def test_empirical_bayes_joint_model_spotted_and_absent_updates():
    recs = []
    for i in range(12):
        recs.append({
            "weakSites": {"C"} if i < 10 else {"A"},
            "earlyTells": {("gatecrash", "A Site"), ("haunt", "A Rubble")},
            "replayId": "r1",
        })
    for i in range(24):
        recs.append({
            "weakSites": {"A"} if i < 18 else {"C"},
            "earlyTells": {("dark-cover", "C Mound")},
            "replayId": "r2",
        })
    m = fit_empirical_bayes_joint_model(recs, ["A", "B", "C"], alpha=4.0, damp=0.55)
    prior_c = m["priors"]["C"]
    # Spotting BOTH Gatecrash @ A Site AND confirming Dark Cover @ C Mound ABSENT boosts P(C weak)!
    post_one = predict_joint_site_posteriors(m, {("gatecrash", "A Site")}, set())["C"]
    post_joint = predict_joint_site_posteriors(m, {("gatecrash", "A Site"), ("haunt", "A Rubble")}, {("dark-cover", "C Mound")})["C"]
    assert post_one > prior_c
    assert post_joint > post_one
    assert 0.0 < post_joint < 1.0
