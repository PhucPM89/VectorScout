"""VectorScout v2 Streaming Multi-Process ETL over the full GRID VALORANT corpus.

Upgrades over v1 (driven by Shift-Left & First-Principles audit):
1. 2.5D Elevation-Aware WalkableMapGrid (160x160 with z_min/z_max) + parabolic thrown-orb arcs
   for Poison Cloud / Cyber Cage / Barrier Mesh (cuts ungrounded range_cap from ~52% -> <10%).
2. Shift-Left Physics Gate in DamageCalibrator: automatically rejects map-pad/global abilities
   whose 80/20 holdout MAE fails to beat baseline by >= 0.30m.
3. Full-Presence 4D Operator Profiler: captures Kills + Tags + Holder Deaths + Holder Ability Casts
   (with 3D aim vectors) to eliminate survivorship bias (~95-100% Op round coverage).
4. Bayesian Early-Tell Posterior Engine: computes exact empirical P(Weak/Solo Site | 0-15s Util),
   P(Setup | 0-15s Util), and P(Op Zone | 0-15s Util) with lift, k/n, Wilson 95% CI & 20s replay proof.
5. Attack Plant/Entry Profile (enables live Head-to-Head `Team A ATK vs Team B DEF` Collision Simulator)
   and Patch Era Meta-Drift (`All Patches` vs `Latest 2 Patches`).
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import math
import os
import pickle
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

import numpy as np
import orjson
import zstandard as zstd
from sklearn.cluster import KMeans

from etl.backtest import (
    fit_empirical_bayes_joint_model,
    run_chronological_walkforward_backtest,
)
from etl.constants import (
    ABILITY_TAXONOMY,
    PRIORITY_TEAM_IDS,
    THREE_SITE_MAPS,
    TRACKED_WEAPONS,
    classify_time_bucket,
    get_ability_meta,
)
from etl.geometry import (
    DamageCalibrator,
    MapLandmarks,
    WalkableMapGrid,
    discover_map_landmarks,
    wilson_ci,
)


def parse_iso_ts(ts: str) -> float:
    if not ts:
        return 0.0
    if ts.endswith("Z"):
        ts = ts[:-1] + "+00:00"
    return dt.datetime.fromisoformat(ts).timestamp()


def patch_sort_key(p: str) -> Tuple[int, int]:
    parts = str(p).split(".")
    try:
        return (int(parts[0]), int(parts[1]) if len(parts) > 1 else 0)
    except ValueError:
        return (0, 0)


def select_supplement_pose(rec: dict) -> Tuple[Optional[dict], bool]:
    fb = rec.get("frame_before")
    fa = rec.get("frame_after")
    is_5hz = False
    if fb and fa:
        dt_ms = abs((fa.get("offset_ms") or 0) - (fb.get("offset_ms") or 0))
        if 0 < dt_ms <= 450:
            is_5hz = True

    quality = rec.get("quality", "")
    interp = rec.get("interpolated")
    if quality in ("ok", "missing_after") and interp and interp.get("position") and interp.get("view"):
        return interp, is_5hz

    candidates = []
    if fb and fb.get("position") and fb.get("view"):
        candidates.append((abs(fb.get("offset_ms", 999999)), fb))
    if fa and fa.get("position") and fa.get("view"):
        candidates.append((abs(fa.get("offset_ms", 999999)), fa))
    if not candidates:
        return None, is_5hz
    candidates.sort(key=lambda pair: pair[0])
    return candidates[0][1], is_5hz


def _process_single_series(task: Tuple[str, str, str, Dict[str, dict], Set[str]]) -> Optional[dict]:
    series_id, grid_path, supp_path, valid_games_meta, replay_team_ids = task
    if not os.path.exists(grid_path):
        return None

    dctx = zstd.ZstdDecompressor()

    # 1. Load supplement records (includes 3D x, y, z + unit view vector)
    supp_by_game: Dict[str, List[dict]] = defaultdict(list)
    supp_by_event_id: Dict[str, dict] = {}
    map_xyz_samples: Dict[str, List[Tuple[float, float, float]]] = defaultdict(list)

    if supp_path and os.path.exists(supp_path):
        with open(supp_path, "rb") as fh, dctx.stream_reader(fh) as reader:
            raw = reader.read()
        for line in raw.splitlines():
            if not line:
                continue
            rec = orjson.loads(line)
            gid = str(rec.get("game_id", ""))
            if gid not in valid_games_meta:
                continue
            pose, is_5hz = select_supplement_pose(rec)
            if pose is None:
                continue
            pos = pose["position"]
            view = pose["view"]
            mname = valid_games_meta[gid]["map"]
            x, y, z = float(pos["x"]), float(pos["y"]), float(pos.get("z", 0.0))
            map_xyz_samples[mname].append((x, y, z))
            compact = {
                "gid": gid,
                "eid": str(rec.get("grid_event_id") or ""),
                "in_grid": bool(rec.get("in_grid", True)),
                "ts": parse_iso_ts(rec.get("occurred_at", "")),
                "pid": str(rec.get("player_id", "")),
                "ab": str(rec.get("ability", "")),
                "x": x,
                "y": y,
                "z": z,
                "vx": float(view["x"]),
                "vy": float(view["y"]),
                "vz": float(view.get("z", 0.0)),
                "is_5hz": is_5hz,
                "q": rec.get("quality", "ok"),
            }
            supp_by_game[gid].append(compact)
            if compact["eid"]:
                supp_by_event_id[compact["eid"]] = compact

    # 2. Stream GRID main events
    map_bounds: Dict[str, dict] = {}
    map_xy_positions: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    map_plants: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    map_def_spawns: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    map_atk_spawns: Dict[str, List[Tuple[float, float]]] = defaultdict(list)

    rounds_by_game: Dict[str, Dict[int, dict]] = defaultdict(dict)
    player_info: Dict[str, Dict[str, dict]] = defaultdict(dict)
    active_gid: Optional[str] = None
    active_round_seq: int = 0
    rolled_back_ability_events: Set[str] = set()
    recent_casts: Dict[Tuple[str, str, str], Tuple[float, float, float, float, float, float]] = {}
    damage_calib_pairs: Dict[str, List[Tuple[float, float]]] = defaultdict(list)

    def _get_round(gid: str, rseq: int) -> dict:
        if rseq not in rounds_by_game[gid]:
            rounds_by_game[gid][rseq] = {
                "seq": rseq,
                "start_ts": 0.0,
                "freeze_end_ts": 0.0,
                "end_ts": 0.0,
                "winner_tid": "",
                "winner_side": "",
                "win_type": "",
                "team_sides": {},
                "team_scores": {},
                "team_loadout": {},
                "def_start_pos": {},
                "atk_start_pos": {},
                "weapon_start": {},     # w -> list of (tid, side, pid, pname, x, y)
                "weapon_events": [],    # (w, tid, side, pid, pname, sx, sy, vx, vy, ts, kind) kind: kill|tag|death|hold
                "plant_pos": None,
                "kills": [],
                "pos_samples": [],
            }
        return rounds_by_game[gid][rseq]

    with open(grid_path, "rb") as fh, dctx.stream_reader(fh) as reader:
        buf = b""
        while True:
            chunk = reader.read(1 << 20)
            if not chunk:
                break
            buf += chunk
            lines = buf.split(b"\n")
            buf = lines.pop()
            for line in lines:
                if not line:
                    continue
                batch = orjson.loads(line)
                batch_ts = parse_iso_ts(batch.get("occurredAt", ""))
                for ev in batch.get("events", []):
                    etype = ev.get("type", "")
                    if "!" in etype:
                        if etype == "player-!used-ability":
                            eid = str(ev.get("id", ""))
                            if eid:
                                rolled_back_ability_events.add(eid)
                        continue

                    if etype == "game-started-round":
                        actor = ev.get("actor") or {}
                        gid = str(actor.get("id") or "")
                        if gid not in valid_games_meta:
                            active_gid = None
                            continue
                        active_gid = gid
                        mname = valid_games_meta[gid]["map"]
                        mp = (actor.get("state") or {}).get("map") or {}
                        if mp.get("bounds"):
                            map_bounds[mname] = mp["bounds"]
                        segs = ((actor.get("stateDelta") or {}).get("segments")) or []
                        rseq = int(segs[0].get("sequenceNumber", active_round_seq + 1)) if segs else (active_round_seq + 1)
                        active_round_seq = rseq
                        rd = _get_round(gid, rseq)
                        rd["start_ts"] = batch_ts
                        ss = ev.get("seriesState") or {}
                        for g in ss.get("games") or []:
                            if str(g.get("id")) != gid:
                                continue
                            for tm in g.get("teams") or []:
                                tid = str(tm.get("id"))
                                side = str(tm.get("side") or "")
                                if side:
                                    rd["team_sides"][tid] = side
                                rd["team_scores"][tid] = int(tm.get("score") or 0)
                                for pl in tm.get("players") or []:
                                    pid = str(pl.get("id"))
                                    ch = (pl.get("character") or {}).get("name") or ""
                                    player_info[gid][pid] = {
                                        "name": pl.get("name") or pid,
                                        "teamId": tid,
                                        "agent": ch,
                                        "side": side,
                                    }

                    elif etype == "round-ended-freezetime":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        mname = valid_games_meta[gid]["map"]
                        rd = _get_round(gid, active_round_seq)
                        rd["freeze_end_ts"] = batch_ts
                        ss = ev.get("seriesState") or {}
                        for g in ss.get("games") or []:
                            if str(g.get("id")) != gid:
                                continue
                            for tm in g.get("teams") or []:
                                tid = str(tm.get("id"))
                                side = str(tm.get("side") or rd["team_sides"].get(tid, ""))
                                if side:
                                    rd["team_sides"][tid] = side
                                rd["team_loadout"][tid] = int(tm.get("loadoutValue") or 0)
                                for pl in tm.get("players") or []:
                                    pid = str(pl.get("id"))
                                    pname = pl.get("name") or player_info[gid].get(pid, {}).get("name", pid)
                                    ch = (pl.get("character") or {}).get("name") or player_info[gid].get(pid, {}).get("agent", "")
                                    player_info[gid][pid] = {
                                        "name": pname,
                                        "teamId": tid,
                                        "agent": ch,
                                        "side": side,
                                    }
                                    pos = pl.get("position")
                                    px, py = (float(pos["x"]), float(pos["y"])) if (pos and "x" in pos and "y" in pos) else (None, None)
                                    if px is not None and py is not None:
                                        map_xy_positions[mname].append((px, py))
                                        if side == "defender":
                                            map_def_spawns[mname].append((px, py))
                                            rd["def_start_pos"][pid] = (px, py, ch, pname, tid)
                                        elif side == "attacker":
                                            map_atk_spawns[mname].append((px, py))
                                            rd["atk_start_pos"][pid] = (px, py, ch, pname, tid)
                                        rd["pos_samples"].append((batch_ts, pid, tid, side, px, py))
                                    for it in (pl.get("inventory") or {}).get("items") or []:
                                        wid = str(it.get("id") or "").lower()
                                        if wid in TRACKED_WEAPONS:
                                            rd["weapon_start"].setdefault(wid, []).append(
                                                (tid, side, pid, pname, px if px is not None else 0.0, py if py is not None else 0.0)
                                            )

                    elif etype == "player-used-ability":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        mname = valid_games_meta[gid]["map"]
                        ev_id = str(ev.get("id") or "")
                        actor = ev.get("actor") or {}
                        pid = str(actor.get("id") or "")
                        st = actor.get("state") or {}
                        pos = (st.get("game") or {}).get("position")
                        ab = str((ev.get("target") or {}).get("id") or "")
                        tid = str(st.get("teamId") or player_info[gid].get(pid, {}).get("teamId", ""))
                        side = str(st.get("side") or player_info[gid].get(pid, {}).get("side", ""))
                        if pos and "x" in pos and "y" in pos:
                            px, py = float(pos["x"]), float(pos["y"])
                            map_xy_positions[mname].append((px, py))
                            _get_round(gid, active_round_seq)["pos_samples"].append((batch_ts, pid, tid, side, px, py))
                        srec = supp_by_event_id.get(ev_id)
                        if srec and get_ability_meta(ab).damage_calibratable:
                            recent_casts[(gid, pid, ab)] = (
                                batch_ts, srec["x"], srec["y"], srec["vx"], srec["vy"], srec["vz"]
                            )

                    elif etype == "player-damaged-player":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        mname = valid_games_meta[gid]["map"]
                        rd = _get_round(gid, active_round_seq)
                        actor = ev.get("actor") or {}
                        target = ev.get("target") or {}
                        pid = str(actor.get("id") or "")
                        ast = actor.get("state") or {}
                        tst = target.get("state") or {}
                        apos = (ast.get("game") or {}).get("position")
                        tpos = (tst.get("game") or {}).get("position")
                        tid = str(ast.get("teamId") or player_info[gid].get(pid, {}).get("teamId", ""))
                        side = str(ast.get("side") or player_info[gid].get(pid, {}).get("side", ""))
                        pname = ast.get("name") or player_info[gid].get(pid, {}).get("name", pid)

                        if apos and "x" in apos and "y" in apos:
                            map_xy_positions[mname].append((float(apos["x"]), float(apos["y"])))
                            rd["pos_samples"].append((batch_ts, pid, tid, side, float(apos["x"]), float(apos["y"])))
                        if tpos and "x" in tpos and "y" in tpos:
                            map_xy_positions[mname].append((float(tpos["x"]), float(tpos["y"])))

                        srcs = ((actor.get("stateDelta") or {}).get("round") or {}).get("damageDealtSources") or []
                        for src in srcs:
                            sname = str((src.get("source") or {}).get("name") or "").lower()
                            if sname in TRACKED_WEAPONS and apos and tpos:
                                rd["weapon_events"].append((
                                    sname, tid, side, pid, pname,
                                    float(apos["x"]), float(apos["y"]),
                                    float(tpos["x"]), float(tpos["y"]),
                                    batch_ts, "tag"
                                ))
                            elif sname in ABILITY_TAXONOMY and ABILITY_TAXONOMY[sname].damage_calibratable and tpos:
                                cast = recent_casts.get((gid, pid, sname))
                                if cast and 0.0 <= (batch_ts - cast[0]) <= 12.0:
                                    dist = math.hypot(float(tpos["x"]) - cast[1], float(tpos["y"]) - cast[2])
                                    dx, dy = float(tpos["x"]) - cast[1], float(tpos["y"]) - cast[2]
                                    if dx * cast[3] + dy * cast[4] > 0:
                                        damage_calib_pairs[sname].append((cast[5], dist))

                    elif etype == "player-killed-player":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        mname = valid_games_meta[gid]["map"]
                        rd = _get_round(gid, active_round_seq)
                        actor = ev.get("actor") or {}
                        target = ev.get("target") or {}
                        pid = str(actor.get("id") or "")
                        vpid = str(target.get("id") or "")
                        ast = actor.get("state") or {}
                        tst = target.get("state") or {}
                        apos = (ast.get("game") or {}).get("position")
                        tpos = (tst.get("game") or {}).get("position")
                        tid = str(ast.get("teamId") or player_info[gid].get(pid, {}).get("teamId", ""))
                        side = str(ast.get("side") or player_info[gid].get(pid, {}).get("side", ""))
                        pname = ast.get("name") or player_info[gid].get(pid, {}).get("name", pid)
                        wk = ((actor.get("stateDelta") or {}).get("round") or {}).get("weaponKills") or {}
                        wname = next(iter(wk.keys()), "").lower() if wk else ""

                        if apos and tpos and "x" in apos and "x" in tpos:
                            kx, ky = float(apos["x"]), float(apos["y"])
                            vx, vy = float(tpos["x"]), float(tpos["y"])
                            map_xy_positions[mname].append((kx, ky))
                            map_xy_positions[mname].append((vx, vy))
                            rd["pos_samples"].append((batch_ts, pid, tid, side, kx, ky))
                            rd["kills"].append((tid, side, pid, kx, ky, vpid, vx, vy, wname, batch_ts))
                            if wname in TRACKED_WEAPONS:
                                rd["weapon_events"].append((
                                    wname, tid, side, pid, pname, kx, ky, vx, vy, batch_ts, "kill"
                                ))
                            # Full-Presence Op/Odin: capture holder DEATH position (unfired or traded hold!)
                            for tw in TRACKED_WEAPONS:
                                for st_tid, st_side, st_pid, st_pname, _, _ in rd["weapon_start"].get(tw, []):
                                    if st_pid == vpid:
                                        rd["weapon_events"].append((
                                            tw, st_tid, st_side, st_pid, st_pname,
                                            vx, vy, kx, ky, batch_ts, "death"
                                        ))

                    elif etype == "player-completed-plantBomb":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        mname = valid_games_meta[gid]["map"]
                        st = (ev.get("actor") or {}).get("state") or {}
                        pos = (st.get("game") or {}).get("position")
                        if pos and "x" in pos and "y" in pos:
                            px, py = float(pos["x"]), float(pos["y"])
                            map_plants[mname].append((px, py))
                            map_xy_positions[mname].append((px, py))
                            _get_round(gid, active_round_seq)["plant_pos"] = (px, py, batch_ts)

                    elif etype == "team-won-round":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        rd = _get_round(gid, active_round_seq)
                        actor = ev.get("actor") or {}
                        wtid = str(actor.get("id") or "")
                        wside = str((actor.get("state") or {}).get("side") or rd["team_sides"].get(wtid, ""))
                        wtype = str(((actor.get("stateDelta") or {}).get("round") or {}).get("winType") or "")
                        rd["winner_tid"] = wtid
                        rd["winner_side"] = wside
                        rd["win_type"] = wtype
                        rd["end_ts"] = batch_ts

    # Downsample positions cleanly for IPC
    compact_xy: Dict[str, List[Tuple[float, float]]] = {}
    for mname, pts in map_xy_positions.items():
        step = max(1, len(pts) // 2500)
        compact_xy[mname] = pts[::step]
    compact_xyz: Dict[str, List[Tuple[float, float, float]]] = {}
    for mname, pts in map_xyz_samples.items():
        step = max(1, len(pts) // 2500)
        compact_xyz[mname] = pts[::step]

    # 3. Assign supplement casts to rounds + inject Full-Presence Op/Odin holder casts (3D view!)
    game_records = []
    for gid, rdict in rounds_by_game.items():
        gmeta = valid_games_meta[gid]
        mname = gmeta["map"]
        ordered_rounds = sorted(rdict.values(), key=lambda r: r["seq"])
        valid_rounds = [r for r in ordered_rounds if r["freeze_end_ts"] > 0 and r["winner_tid"]]
        if not valid_rounds:
            continue

        supp_list = supp_by_game.get(gid, [])
        round_casts: Dict[int, List[dict]] = defaultdict(list)
        if supp_list:
            r_idx = 0
            n_r = len(valid_rounds)
            supp_list.sort(key=lambda s: s["ts"])
            for s in supp_list:
                if s["eid"] and s["eid"] in rolled_back_ability_events:
                    continue
                ts = s["ts"]
                while r_idx + 1 < n_r and ts >= valid_rounds[r_idx + 1]["start_ts"] - 1.0:
                    r_idx += 1
                rd = valid_rounds[r_idx]
                if rd["end_ts"] > 0 and ts > rd["end_ts"] + 5.0:
                    continue
                t_sec = ts - rd["freeze_end_ts"]
                if t_sec < -45.0 or t_sec > 160.0:
                    continue
                pinfo = player_info[gid].get(s["pid"], {})
                tid = pinfo.get("teamId", "")
                if not tid:
                    continue
                side = rd["team_sides"].get(tid, pinfo.get("side", ""))
                if side not in ("defender", "attacker"):
                    continue
                round_casts[rd["seq"]].append({
                    "tid": tid,
                    "side": side,
                    "pid": s["pid"],
                    "pname": pinfo.get("name", s["pid"]),
                    "agent": pinfo.get("agent", ""),
                    "ab": s["ab"],
                    "x": round(s["x"], 1),
                    "y": round(s["y"], 1),
                    "z": round(s["z"], 1),
                    "vx": round(s["vx"], 4),
                    "vy": round(s["vy"], 4),
                    "vz": round(s["vz"], 4),
                    "t": round(t_sec, 1),
                    "in_grid": s["in_grid"],
                    "is_5hz": s["is_5hz"],
                })

        keep_replay = (gmeta["team1_id"] in replay_team_ids) or (gmeta["team2_id"] in replay_team_ids)
        slim_rounds = []
        for rd in valid_rounds:
            rseq = rd["seq"]
            f_ts = rd["freeze_end_ts"]
            casts_this_round = round_casts.get(rseq, [])

            # Normalize weapon_events timestamps + append Full-Presence Op/Odin passive hold positions!
            wevs = []
            for we in rd["weapon_events"]:
                t_sec = round(we[9] - f_ts, 1)
                wevs.append((we[0], we[1], we[2], we[3], we[4], round(we[5], 1), round(we[6], 1), round(we[7], 1), round(we[8], 1), t_sec, we[10]))

            # Add Full-Presence Op/Odin holder ability-cast positions (max 2 per holder per round for balance)
            for tw in TRACKED_WEAPONS:
                starters = rd["weapon_start"].get(tw, [])
                if not starters:
                    continue
                starter_map = {s[2]: s for s in starters}
                added_per_pid: Counter = Counter()
                for c in casts_this_round:
                    if c["pid"] in starter_map and 0.0 <= c["t"] <= 65.0 and added_per_pid[c["pid"]] < 2:
                        st_tid, st_side, st_pid, st_pname, _, _ = starter_map[c["pid"]]
                        # Project 14m aim sightline from holder's observed 3D view!
                        horiz = math.hypot(c["vx"], c["vy"])
                        if horiz > 1e-4:
                            ux, uy = c["vx"] / horiz, c["vy"] / horiz
                            tx = round(c["x"] + ux * 1400.0, 1)
                            ty = round(c["y"] + uy * 1400.0, 1)
                            wevs.append((tw, st_tid, st_side, st_pid, st_pname, c["x"], c["y"], tx, ty, c["t"], "hold"))
                            added_per_pid[c["pid"]] += 1

            # Compact 20s mini-replay payload for priority teams
            replay_payload = None
            if keep_replay and len(casts_this_round) >= 3 and len(rd["def_start_pos"]) >= 4:
                tracks: Dict[str, List[Tuple[float, float, float]]] = defaultdict(list)
                pmeta_replay: Dict[str, dict] = {}
                for pid, (px, py, ag, pn, tid) in rd["def_start_pos"].items():
                    tracks[pid].append((0.0, round(px, 1), round(py, 1)))
                    pmeta_replay[pid] = {"name": pn, "agent": ag, "tid": tid, "side": "defender"}
                for pid, (px, py, ag, pn, tid) in rd["atk_start_pos"].items():
                    tracks[pid].append((0.0, round(px, 1), round(py, 1)))
                    pmeta_replay[pid] = {"name": pn, "agent": ag, "tid": tid, "side": "attacker"}
                for ts, pid, tid, side, px, py in rd["pos_samples"]:
                    t_s = round(ts - f_ts, 1)
                    if 0.0 < t_s <= 26.0 and pid in tracks:
                        if not tracks[pid] or (t_s - tracks[pid][-1][0]) >= 0.8:
                            tracks[pid].append((t_s, round(px, 1), round(py, 1)))
                for c in casts_this_round:
                    if -15.0 <= c["t"] <= 26.0 and c["pid"] in tracks:
                        tracks[c["pid"]].append((max(0.0, c["t"]), c["x"], c["y"]))
                for pid in tracks:
                    tracks[pid].sort(key=lambda pt: pt[0])
                rkills = []
                for k in rd["kills"]:
                    kt = round(k[9] - f_ts, 1)
                    if 0.0 <= kt <= 28.0:
                        rkills.append({
                            "t": kt,
                            "killerTid": k[0],
                            "killerPid": k[2],
                            "kx": round(k[3], 1),
                            "ky": round(k[4], 1),
                            "victimPid": k[5],
                            "vx": round(k[6], 1),
                            "vy": round(k[7], 1),
                            "weapon": k[8],
                        })
                replay_payload = {
                    "players": pmeta_replay,
                    "tracks": {pid: pts[:24] for pid, pts in tracks.items()},
                    "kills": rkills,
                    "plant": (
                        {"x": round(rd["plant_pos"][0], 1), "y": round(rd["plant_pos"][1], 1), "t": round(rd["plant_pos"][2] - f_ts, 1)}
                        if rd["plant_pos"] else None
                    ),
                }

            slim_rounds.append({
                "seq": rseq,
                "winner_tid": rd["winner_tid"],
                "winner_side": rd["winner_side"],
                "win_type": rd["win_type"],
                "team_sides": rd["team_sides"],
                "team_scores": rd["team_scores"],
                "team_loadout": rd["team_loadout"],
                "def_start_pos": rd["def_start_pos"],
                "weapon_start": rd["weapon_start"],
                "weapon_events": wevs,
                "casts": casts_this_round,
                "plant_pos": (round(rd["plant_pos"][0], 1), round(rd["plant_pos"][1], 1)) if rd["plant_pos"] else None,
                "replay": replay_payload,
            })

        game_records.append({
            "series_id": series_id,
            "game_id": gid,
            "map": mname,
            "patch": gmeta["patch"],
            "event": gmeta["event"],
            "started_at": gmeta["started_at"],
            "team1_id": gmeta["team1_id"],
            "team1_name": gmeta["team1_name"],
            "team2_id": gmeta["team2_id"],
            "team2_name": gmeta["team2_name"],
            "winner_team_id": gmeta["winner_team_id"],
            "rounds": slim_rounds,
        })

    return {
        "series_id": series_id,
        "map_bounds": map_bounds,
        "map_xy": compact_xy,
        "map_xyz": compact_xyz,
        "map_plants": dict(map_plants),
        "map_def_spawns": dict(map_def_spawns),
        "map_atk_spawns": dict(map_atk_spawns),
        "damage_calib_pairs": dict(damage_calib_pairs),
        "games": game_records,
    }


def _cluster_points_2d(points: List[dict], radius_cm: float = 550.0, max_clusters: int = 10) -> List[dict]:
    if not points:
        return []
    clusters: List[dict] = []
    for pt in points:
        px, py = pt["px"], pt["py"]
        matched = None
        best_d = radius_cm
        for cl in clusters:
            d = math.hypot(px - cl["cx"], py - cl["cy"])
            if d < best_d:
                best_d = d
                matched = cl
        if matched is not None:
            n = matched["count"]
            matched["cx"] = (matched["cx"] * n + px) / (n + 1)
            matched["cy"] = (matched["cy"] * n + py) / (n + 1)
            matched["ox"] = (matched["ox"] * n + pt["ox"]) / (n + 1)
            matched["oy"] = (matched["oy"] * n + pt["oy"]) / (n + 1)
            matched["ux"] += pt["ux"]
            matched["uy"] += pt["uy"]
            matched["count"] += 1
            matched["rounds"].add(pt["roundKey"])
            if pt.get("isRecent"):
                matched["recentRounds"].add(pt["roundKey"])
            if pt["is5Hz"]:
                matched["n5hz"] += 1
            if pt["preRound"]:
                matched["nPre"] += 1
            if pt.get("replayId") and not matched.get("replayId"):
                matched["replayId"] = pt["replayId"]
            matched["players"][pt["player"]] += 1
            matched["hitTypes"][pt["hitType"]] += 1
            matched["buckets"][pt["bucket"]] += 1
        else:
            clusters.append({
                "cx": px,
                "cy": py,
                "ox": pt["ox"],
                "oy": pt["oy"],
                "ux": pt["ux"],
                "uy": pt["uy"],
                "count": 1,
                "rounds": {pt["roundKey"]},
                "recentRounds": {pt["roundKey"]} if pt.get("isRecent") else set(),
                "n5hz": 1 if pt["is5Hz"] else 0,
                "nPre": 1 if pt["preRound"] else 0,
                "replayId": pt.get("replayId"),
                "players": Counter({pt["player"]: 1}),
                "hitTypes": Counter({pt["hitType"]: 1}),
                "buckets": Counter({pt["bucket"]: 1}),
            })
    clusters.sort(key=lambda c: len(c["rounds"]), reverse=True)
    return clusters[:max_clusters]


def _normalize_5def_label(anchors: List[dict], prefix: str) -> str:
    if not anchors:
        return f"{prefix}: Balanced Default"
    a_c = sum(1 for a in anchors if a["zone"].startswith("A"))
    b_c = sum(1 for a in anchors if a["zone"].startswith("B"))
    c_c = sum(1 for a in anchors if a["zone"].startswith("C"))
    m_c = sum(1 for a in anchors if a["zone"] == "Mid")
    rem = len(anchors) - (a_c + b_c + c_c + m_c)
    if rem > 0:
        m_c += rem
    parts = []
    if a_c: parts.append(f"{a_c}A")
    if m_c: parts.append(f"{m_c}Mid")
    if b_c: parts.append(f"{b_c}B")
    if c_c: parts.append(f"{c_c}C")
    max_site = max(a_c, b_c, c_c)
    tag = "Heavy Stack" if max_site >= 3 else ("Mid Control" if m_c >= 2 else "Balanced Default")
    return f"{prefix}: {'-'.join(parts)} {tag}"


def _build_bayesian_tells(
    def_records: List[dict],
    lm: MapLandmarks,
) -> dict:
    """Compute exact empirical Bayesian posteriors P(Weak Site, Setup, Op Zone | 0-15s Early Utility)."""
    n_tot = len(def_records)
    site_names = sorted(lm.sites.keys())
    if n_tot < 8 or not site_names:
        return {"totalDefRounds": n_tot, "priors": {}, "tells": []}

    priors = {
        s: round(sum(1 for r in def_records if s in r["weakSites"]) / n_tot, 4)
        for s in site_names
    }
    setup_priors_cnt = Counter(r["setupId"] for r in def_records if r.get("setupId"))
    setup_priors = {k: round(v / n_tot, 4) for k, v in setup_priors_cnt.items()}

    # Count all (ability, zone) early tells in [-15s..+15s]
    tell_rounds: Dict[Tuple[str, str], List[dict]] = defaultdict(list)
    for r in def_records:
        for tkey in r["earlyTells"]:
            tell_rounds[tkey].append(r)

    min_n = max(8, int(n_tot * 0.08)) if n_tot >= 40 else (6 if n_tot >= 25 else 4)
    tells_out = []

    for (ab, z), sub in tell_rounds.items():
        cnt = len(sub)
        if cnt < min_n or cnt > n_tot * 0.85:
            continue
        meta = get_ability_meta(ab)

        # Evaluate posterior weak-site probabilities for each bomb site
        site_posts = {}
        best_site = None
        best_score = 0.0
        best_lift = 1.0
        best_delta = 0.0
        best_k = 0
        for s in site_names:
            k_hit = sum(1 for r in sub if s in r["weakSites"])
            post = k_hit / cnt
            prior = priors[s]
            lift = post / max(0.01, prior)
            delta = post - prior
            lo, hi = wilson_ci(k_hit, cnt)
            site_posts[s] = {
                "prior": round(prior, 4),
                "posterior": round(post, 4),
                "lift": round(lift, 2),
                "delta": round(delta, 4),
                "k": k_hit,
                "n": cnt,
                "ci": [lo, hi],
            }
            # Score by lift * information shift * log(n)
            if lift >= 1.18 and delta >= 0.11 and post >= 0.45:
                sc = lift * delta * math.log(cnt + 1.0)
                if sc > best_score:
                    best_score = sc
                    best_site = s
                    best_lift = lift
                    best_delta = delta
                    best_k = k_hit

        if best_site is None:
            continue

        # Posterior Setup Archetype distribution
        s_cnt = Counter(r["setupId"] for r in sub if r.get("setupId"))
        top_setup_id, top_setup_k = s_cnt.most_common(1)[0] if s_cnt else ("", 0)
        setup_shift = (
            {
                "setupId": top_setup_id,
                "prior": setup_priors.get(top_setup_id, 0.0),
                "posterior": round(top_setup_k / cnt, 4),
                "k": top_setup_k,
                "n": cnt,
            }
            if top_setup_id
            else None
        )

        # Posterior Operator zone when Op is active in these rounds
        op_sub = [r for r in sub if r["opZones"]]
        op_post = None
        if len(op_sub) >= 3:
            oz_cnt = Counter(z0 for r in op_sub for z0 in r["opZones"])
            top_oz, top_oz_k = oz_cnt.most_common(1)[0]
            op_post = {
                "zone": top_oz,
                "rate": round(top_oz_k / len(op_sub), 4),
                "k": top_oz_k,
                "n": len(op_sub),
            }

        # Defense win rate when this tell appears (and attacker exploit win rate)
        def_w = sum(1 for r in sub if r["won"])
        sample_rid = next((r["replayId"] for r in sub if r.get("replayId")), None)
        lo_b, hi_b = wilson_ci(best_k, cnt)

        tells_out.append({
            "id": f"tell-{ab}-{z.lower().replace(' ', '-')}",
            "ability": ab,
            "displayName": meta.display_name,
            "agent": meta.agent,
            "zone": z,
            "observedRounds": cnt,
            "totalDefRounds": n_tot,
            "targetWeakSite": best_site,
            "prior": round(priors[best_site], 4),
            "posterior": round(best_k / cnt, 4),
            "lift": round(best_lift, 2),
            "delta": round(best_delta, 4),
            "k": best_k,
            "n": cnt,
            "ci": [lo_b, hi_b],
            "sitePosteriors": site_posts,
            "setupShift": setup_shift,
            "opPosterior": op_post,
            "defWinRate": round(def_w / cnt, 4),
            "iglCall": (
                f"Spot {meta.agent} {meta.display_name} @ {z} (0–15s) → "
                f"{best_site} Site drops to ≤1 anchor in {round((best_k/cnt)*100)}% "
                f"({best_k}/{cnt} rds, {best_lift:.2f}× lift vs {round(priors[best_site]*100)}% baseline). "
                f"Call fast crunch/split {best_site}."
            ),
            "replayId": sample_rid,
            "_score": best_score,
        })

    tells_out.sort(key=lambda t: -t["_score"])
    # Deduplicate same ability+site to maximize tactical variety
    dedup = []
    seen = set()
    for t in tells_out:
        key = (t["ability"], t["targetWeakSite"])
        if key in seen:
            continue
        seen.add(key)
        t.pop("_score", None)
        dedup.append(t)
        if len(dedup) >= 10:
            break

    return {
        "totalDefRounds": n_tot,
        "priors": priors,
        "tells": dedup,
    }


def _build_defensive_setups(records: List[dict], def_rounds: int, lm: MapLandmarks) -> Tuple[List[dict], Dict[int, str]]:
    """Cluster defensive rounds into named 5-defender archetypes and return (setups, rec_idx->setupId)."""
    rec_setup_map: Dict[int, str] = {}
    if len(records) < 4 or def_rounds <= 0:
        return [], rec_setup_map
    feats = np.array([r["feat"] for r in records], dtype=np.float64)
    k = min(3, max(1, len(records) // 6))
    if k == 1 or np.allclose(feats, feats[0]):
        labels = np.zeros(len(records), dtype=int)
    else:
        km = KMeans(n_clusters=k, n_init=10, random_state=42)
        labels = km.fit_predict(feats)

    greek = ["Alpha", "Beta", "Gamma", "Delta"]
    grouped: Dict[int, List[Tuple[int, dict]]] = defaultdict(list)
    for ridx, (rec, lbl) in enumerate(zip(records, labels)):
        grouped[int(lbl)].append((ridx, rec))

    ordered_groups = sorted(grouped.values(), key=lambda g: -len(g))
    setups = []
    seen_desc = set()

    for idx, grp_pairs in enumerate(ordered_groups):
        grp = [r for _, r in grp_pairs]
        n = len(grp)
        if n < 2:
            continue
        setup_id = f"setup-{idx+1}"
        for ridx, _ in grp_pairs:
            rec_setup_map[ridx] = setup_id

        wins = sum(1 for r in grp if r["won"])
        recent_n = sum(1 for r in grp if r.get("isRecent"))

        all_p = [(p[0], p[1], p[2], p[4]) for r in grp for p in r["players"]]
        anchors = []
        if len(all_p) >= 5:
            p_arr = np.array([[p[0], p[1]] for p in all_p], dtype=np.float64)
            pkm = KMeans(n_clusters=5, n_init=8, random_state=42).fit(p_arr)
            used_agents = set()
            for ci in range(5):
                members = [all_p[i] for i in range(len(all_p)) if pkm.labels_[i] == ci]
                if not members:
                    continue
                ag_ranked = [a for a, _ in Counter(m[2] for m in members if m[2]).most_common(4)]
                chosen_ag = next((a for a in ag_ranked if a.lower() not in used_agents), "Flex")
                if chosen_ag != "Flex":
                    used_agents.add(chosen_ag.lower())
                cx, cy = float(pkm.cluster_centers_[ci][0]), float(pkm.cluster_centers_[ci][1])
                anchors.append({
                    "x": round(cx, 1),
                    "y": round(cy, 1),
                    "zone": lm.label_point(cx, cy),
                    "topAgent": chosen_ag,
                })

        sig_util_counter: Counter = Counter()
        sig_util_coords: Dict[Tuple[str, str], List[Tuple[float, float]]] = defaultdict(list)
        for r in grp:
            seen_round = set()
            for sc in r["sentinelCasts"]:
                key = (sc["ab"], sc["zone"])
                sig_util_coords[key].append((sc["px"], sc["py"]))
                if key not in seen_round:
                    seen_round.add(key)
                    sig_util_counter[key] += 1
        sig_utils = []
        for (ab, z), cnt in sig_util_counter.most_common(4):
            coords = sig_util_coords[(ab, z)]
            sig_utils.append({
                "ability": ab,
                "displayName": get_ability_meta(ab).display_name,
                "zone": z,
                "roundsUsed": cnt,
                "rate": round(cnt / n, 3),
                "px": round(float(np.mean([c[0] for c in coords])), 1),
                "py": round(float(np.mean([c[1] for c in coords])), 1),
            })

        base_lbl = _normalize_5def_label(anchors, f"Setup {greek[idx]}")
        desc_part = base_lbl.split(": ", 1)[1]
        if desc_part in seen_desc:
            disambig = f"{sig_utils[0]['zone']} {sig_utils[0]['displayName']}" if sig_utils else (anchors[0]["zone"] if anchors else "Variant")
            label = f"{base_lbl} ({disambig})"
        else:
            label = base_lbl
        seen_desc.add(desc_part)

        zone_totals: Counter = Counter()
        for r in grp:
            for z, cnt in r["zones"].items():
                zone_totals[z] += cnt

        plant_outcomes: Dict[str, List[bool]] = defaultdict(list)
        for r in grp:
            if r["plantZone"]:
                plant_outcomes[r["plantZone"]].append(not r["won"])
        best_counter_site, best_atk_wr, best_atk_n = None, -1.0, 0
        for pz, atk_wins_list in plant_outcomes.items():
            if len(atk_wins_list) >= 2:
                wr = sum(atk_wins_list) / len(atk_wins_list)
                if wr > best_atk_wr:
                    best_atk_wr, best_counter_site, best_atk_n = wr, pz, len(atk_wins_list)

        site_load = {
            f"{s} Site": sum(v for k, v in zone_totals.items() if k.startswith(s)) / n
            for s in lm.sites.keys()
        }
        weak_site = min(site_load.items(), key=lambda kv: kv[1])[0] if site_load else "Mid"

        if best_counter_site:
            counter_text = (
                f"Exploit {best_counter_site}: attackers won {round(best_atk_wr*100)}% "
                f"({int(round(best_atk_wr*best_atk_n))}/{best_atk_n} plants) against this setup. "
                f"Lightest anchor load is {weak_site} ({site_load.get(weak_site, 0):.1f} def/rd)."
            )
        else:
            counter_text = (
                f"Pressure {weak_site} ({site_load.get(weak_site, 0):.1f} def/rd avg) "
                f"and clear {sig_utils[0]['displayName']} at {sig_utils[0]['zone']} before committing."
                if sig_utils else
                f"Hit lightly anchored {weak_site} ({site_load.get(weak_site, 0):.1f} def/rd avg) with fast split."
            )

        sample_rid = next((r["replayId"] for r in grp if r.get("replayId")), None)
        setups.append({
            "id": setup_id,
            "label": label,
            "rounds": n,
            "recentRounds": recent_n,
            "totalDefRounds": def_rounds,
            "frequency": round(n / def_rounds, 4),
            "freqCI": list(wilson_ci(n, def_rounds)),
            "defWinRate": round(wins / n, 4),
            "defWinCI": list(wilson_ci(wins, n)),
            "anchors": anchors,
            "signatureUtility": sig_utils,
            "counterStrat": counter_text,
            "replayId": sample_rid,
        })
    return setups, rec_setup_map


def _build_team_map_section(
    tid: str,
    tname: str,
    mname: str,
    mgames: List[dict],
    grid: WalkableMapGrid,
    lm: MapLandmarks,
    calibrator: DamageCalibrator,
    calib_report: Dict[str, dict],
) -> dict:
    # Determine recent patch window (latest 2 distinct patches played by this team on this map)
    all_patches_sorted = sorted({g["patch"] for g in mgames}, key=patch_sort_key)
    recent_patches = set(all_patches_sorted[-2:]) if len(all_patches_sorted) >= 2 else set(all_patches_sorted)

    def_rounds = def_wins = atk_rounds = atk_wins = 0
    recent_def_rounds = recent_atk_rounds = 0
    events_set: Set[str] = set()
    agents_counter: Counter = Counter()

    util_points: Dict[Tuple[str, str], List[dict]] = defaultdict(list)
    def_setup_records: List[dict] = []
    attack_plants: Dict[str, dict] = {s: {"plants": 0, "wins": 0, "xs": [], "ys": []} for s in lm.sites.keys()}

    weapon_stats: Dict[Tuple[str, str], dict] = {}
    for side in ("defender", "attacker"):
        for w in TRACKED_WEAPONS:
            weapon_stats[(side, w)] = {
                "buyRounds": 0,
                "buyWins": 0,
                "recentBuyRounds": 0,
                "noBuyRounds": 0,
                "noBuyWins": 0,
                "observedBuyRounds": 0,
                "killDmgObservedRounds": 0,
                "kindCounts": Counter(),
                "holders": defaultdict(lambda: {"rounds": 0, "kills": 0, "deaths": 0, "holds": 0, "early": 0, "mid": 0, "late": 0}),
                "transfers": [],
                "sightlines": [],
                "zoneTiming": defaultdict(lambda: {"0-20s": 0, "20-40s": 0, "40s+": 0, "total": 0}),
            }

    replays_pool: Dict[str, dict] = {}
    placeable_hit_audit: Counter = Counter()

    for g in mgames:
        events_set.add(g["event"])
        is_recent = g["patch"] in recent_patches
        opp_name = g["team2_name"] if g["team1_id"] == tid else g["team1_name"]
        gid = g["game_id"]

        for rd in g["rounds"]:
            side = rd["team_sides"].get(tid)
            if side not in ("defender", "attacker"):
                continue
            won = rd["winner_tid"] == tid
            rkey = f"{gid}:{rd['seq']}"
            if side == "defender":
                def_rounds += 1
                if won: def_wins += 1
                if is_recent: recent_def_rounds += 1
            else:
                atk_rounds += 1
                if won: atk_wins += 1
                if is_recent: recent_atk_rounds += 1
                if rd["plant_pos"]:
                    ns = lm.nearest_site(rd["plant_pos"][0], rd["plant_pos"][1])
                    if ns and ns in attack_plants:
                        attack_plants[ns]["plants"] += 1
                        if won: attack_plants[ns]["wins"] += 1
                        attack_plants[ns]["xs"].append(rd["plant_pos"][0])
                        attack_plants[ns]["ys"].append(rd["plant_pos"][1])

            # Register replay candidate
            rid: Optional[str] = None
            if rd.get("replay") is not None:
                rid = f"{g['series_id']}_r{rd['seq']}_{gid[:6]}"
                rcasts = []
                for c in rd["casts"]:
                    if c["t"] <= 26.0:
                        meta = get_ability_meta(c["ab"])
                        px, py = c["x"], c["y"]
                        if meta.category == "placeable":
                            pr = grid.project_placeable(
                                c["x"], c["y"], c["z"], c["vx"], c["vy"], c["vz"],
                                meta.max_range_cm,
                                is_thrown_placeable=meta.is_thrown_placeable,
                                is_ground_placeable=meta.is_ground_placeable,
                            )
                            px, py = pr.proj_x, pr.proj_y
                        elif meta.damage_calibratable and calib_report.get(c["ab"], {}).get("gatePassed"):
                            pred = calibrator.predict_impact(c["ab"], c["x"], c["y"], c["vx"], c["vy"], c["vz"])
                            if pred:
                                px, py = pred[0], pred[1]
                        rcasts.append({
                            "t": max(0.0, c["t"]),
                            "tid": c["tid"],
                            "side": c["side"],
                            "ab": c["ab"],
                            "cat": meta.category,
                            "ox": c["x"],
                            "oy": c["y"],
                            "px": px,
                            "py": py,
                            "vx": c["vx"],
                            "vy": c["vy"],
                        })
                replays_pool[rid] = {
                    "replayId": rid,
                    "seriesId": g["series_id"],
                    "opponent": opp_name,
                    "event": g["event"],
                    "patch": g["patch"],
                    "roundNum": rd["seq"],
                    "teamSide": side,
                    "won": won,
                    "winType": rd["win_type"],
                    "score": f"{rd['team_scores'].get(tid, 0)}-{rd['team_scores'].get(g['team2_id'] if g['team1_id'] == tid else g['team1_id'], 0)}",
                    "casts": rcasts[:26],
                    **rd["replay"],
                }

            # Process utility casts with 2.5D Elevation Grid + Shift-Left Physics Gate
            round_sentinel_casts = []
            round_early_tells: Set[Tuple[str, str]] = set()
            for c in rd["casts"]:
                if c["tid"] != tid:
                    continue
                ab = c["ab"]
                meta = get_ability_meta(ab)
                if c["agent"]:
                    agents_counter[c["agent"]] += 1
                bucket = classify_time_bucket(c["t"])

                horiz = math.hypot(c["vx"], c["vy"])
                ux = (c["vx"] / horiz) if horiz > 1e-4 else 0.0
                uy = (c["vy"] / horiz) if horiz > 1e-4 else 0.0

                if meta.category == "placeable":
                    pr = grid.project_placeable(
                        c["x"], c["y"], c["z"], c["vx"], c["vy"], c["vz"],
                        meta.max_range_cm,
                        is_thrown_placeable=meta.is_thrown_placeable,
                        is_ground_placeable=meta.is_ground_placeable,
                    )
                    px, py = pr.proj_x, pr.proj_y
                    hit_type = pr.hit_type
                    placeable_hit_audit[hit_type] += 1
                elif meta.damage_calibratable and calib_report.get(ab, {}).get("gatePassed"):
                    pred = calibrator.predict_impact(ab, c["x"], c["y"], c["vx"], c["vy"], c["vz"])
                    if pred:
                        px, py = pred[0], pred[1]
                        hit_type = "damage_calibrated"
                    else:
                        px, py = c["x"], c["y"]
                        hit_type = "aim_corridor"
                else:
                    px, py = c["x"], c["y"]
                    hit_type = "aim_corridor"

                util_points[(side, ab)].append({
                    "ox": c["x"],
                    "oy": c["y"],
                    "px": px,
                    "py": py,
                    "ux": ux,
                    "uy": uy,
                    "hitType": hit_type,
                    "bucket": bucket,
                    "is5Hz": c["is_5hz"],
                    "preRound": (c["t"] < 0.0) or (not c["in_grid"]),
                    "isRecent": is_recent,
                    "player": c["pname"],
                    "agent": c["agent"],
                    "roundKey": rkey,
                    "replayId": rid,
                })

                if side == "defender":
                    if -15.0 <= c["t"] <= 15.0:
                        round_early_tells.add((ab, lm.label_point(c["x"], c["y"])))
                    if meta.is_sentinel_setup and c["t"] <= 20.0:
                        round_sentinel_casts.append({
                            "ab": ab,
                            "px": px,
                            "py": py,
                            "ox": c["x"],
                            "oy": c["y"],
                            "zone": lm.label_point(px, py),
                        })

            # Process Full-Presence Operator / Odin / Outlaw stats
            round_op_zones: Set[str] = set()
            for w in TRACKED_WEAPONS:
                ws = weapon_stats[(side, w)]
                starters = [s for s in rd["weapon_start"].get(w, []) if s[0] == tid]
                starter_pids = {s[2] for s in starters}
                if starters:
                    ws["buyRounds"] += 1
                    if won: ws["buyWins"] += 1
                    if is_recent: ws["recentBuyRounds"] += 1
                    for _, _, spid, sname, _, _ in starters:
                        ws["holders"][sname]["rounds"] += 1
                else:
                    ws["noBuyRounds"] += 1
                    if won: ws["noBuyWins"] += 1

                seen_transfer_pids = set()
                had_any_obs = False
                had_kd_obs = False
                for we in rd["weapon_events"]:
                    ew, etid, eside, epid, epname, sx, sy, vx, vy, t_sec, kind = we
                    if ew != w or etid != tid:
                        continue
                    had_any_obs = True
                    if kind in ("kill", "tag"):
                        had_kd_obs = True
                    ws["kindCounts"][kind] += 1
                    tb = classify_time_bucket(t_sec)
                    if tb == "pre":
                        tb = "0-20s"
                    zone = lm.label_point(sx, sy)
                    if w == "operator" and side == "defender":
                        round_op_zones.add(zone)
                    ws["zoneTiming"][zone][tb] += 1
                    ws["zoneTiming"][zone]["total"] += 1
                    if tb == "0-20s":
                        ws["holders"][epname]["early"] += 1
                    elif tb == "20-40s":
                        ws["holders"][epname]["mid"] += 1
                    else:
                        ws["holders"][epname]["late"] += 1
                    if kind == "kill":
                        ws["holders"][epname]["kills"] += 1
                    elif kind == "death":
                        ws["holders"][epname]["deaths"] += 1
                    elif kind == "hold":
                        ws["holders"][epname]["holds"] += 1
                    if len(ws["sightlines"]) < 120:
                        ws["sightlines"].append({
                            "sx": sx,
                            "sy": sy,
                            "vx": vx,
                            "vy": vy,
                            "t": t_sec,
                            "bucket": tb,
                            "player": epname,
                            "zone": zone,
                            "isKill": kind == "kill",
                            "kind": kind,  # kill | tag | death | hold
                            "isRecent": is_recent,
                            "replayId": rid,
                        })
                    if kind in ("kill", "tag") and epid not in starter_pids and epid not in seen_transfer_pids:
                        seen_transfer_pids.add(epid)
                        origin_name = starters[0][3] if starters else "Enemy Drop"
                        ws["transfers"].append({
                            "from": origin_name,
                            "to": epname,
                            "t": t_sec,
                            "zone": zone,
                            "roundNum": rd["seq"],
                            "replayId": rid,
                        })
                if starters:
                    if had_any_obs:
                        ws["observedBuyRounds"] += 1
                    if had_kd_obs:
                        ws["killDmgObservedRounds"] += 1

            # Defense setup + Bayesian Tell record
            if side == "defender" and len(rd["def_start_pos"]) >= 4:
                def_pts = []
                z_counts = Counter()
                site_cnt = Counter()
                for pid, (dx, dy, ag, pn, ptid) in rd["def_start_pos"].items():
                    if ptid != tid:
                        continue
                    z = lm.label_point(dx, dy)
                    z_counts[z] += 1
                    sr = lm.site_of_point(dx, dy)
                    if sr and sr in lm.sites:
                        site_cnt[sr] += 1
                    def_pts.append((dx, dy, ag, pn, z))
                if len(def_pts) >= 4:
                    n_d = len(def_pts)
                    fa = site_cnt["A"] / n_d
                    fb = site_cnt["B"] / n_d
                    fc = site_cnt["C"] / n_d
                    fm = sum(1 for _, _, _, _, z in def_pts if z.startswith("Mid")) / n_d
                    weak_sites = {s for s in lm.sites.keys() if site_cnt[s] <= 1}
                    plant_zone = lm.label_point(rd["plant_pos"][0], rd["plant_pos"][1]) if rd["plant_pos"] else None
                    def_setup_records.append({
                        "feat": [fa, fb, fc, fm],
                        "zones": z_counts,
                        "weakSites": weak_sites,
                        "earlyTells": round_early_tells,
                        "opZones": round_op_zones,
                        "players": def_pts,
                        "sentinelCasts": round_sentinel_casts,
                        "won": won,
                        "isRecent": is_recent,
                        "plantZone": plant_zone,
                        "replayId": rid,
                    })

    # Finalize utility layers (with Recent Patch rate & Drift Delta!)
    utility_layers: Dict[str, List[dict]] = {"defender": [], "attacker": []}
    for (side, ab), pts in util_points.items():
        if len(pts) < 2:
            continue
        meta = get_ability_meta(ab)
        denom = def_rounds if side == "defender" else atk_rounds
        rec_denom = recent_def_rounds if side == "defender" else recent_atk_rounds
        if denom <= 0:
            continue
        radius = 520.0 if meta.category == "placeable" else 700.0
        clusters = _cluster_points_2d(pts, radius_cm=radius, max_clusters=8 if meta.category == "placeable" else 6)
        formatted = []
        for cl in clusters:
            k_rounds = len(cl["rounds"])
            if k_rounds < 2 and len(pts) >= 5:
                continue
            ci_lo, ci_hi = wilson_ci(k_rounds, denom)
            u_norm = math.hypot(cl["ux"], cl["uy"])
            ux = round(cl["ux"] / u_norm, 3) if u_norm > 1e-4 else 0.0
            uy = round(cl["uy"] / u_norm, 3) if u_norm > 1e-4 else 0.0
            rec_k = len(cl["recentRounds"])
            rec_rate = round(rec_k / rec_denom, 4) if rec_denom > 0 else round(k_rounds / denom, 4)
            old_denom = denom - rec_denom
            old_rate = ((k_rounds - rec_k) / old_denom) if old_denom > 0 else rec_rate
            formatted.append({
                "cx": round(cl["cx"], 1),
                "cy": round(cl["cy"], 1),
                "ox": round(cl["ox"], 1),
                "oy": round(cl["oy"], 1),
                "ux": ux,
                "uy": uy,
                "zone": lm.label_point(cl["cx"], cl["cy"]),
                "castCount": cl["count"],
                "roundsUsed": k_rounds,
                "totalRounds": denom,
                "rate": round(k_rounds / denom, 4),
                "recentRounds": rec_k,
                "recentTotal": rec_denom,
                "recentRate": rec_rate,
                "driftDelta": round(rec_rate - old_rate, 4),
                "ci": [ci_lo, ci_hi],
                "hitType": cl["hitTypes"].most_common(1)[0][0],
                "topPlayer": cl["players"].most_common(1)[0][0],
                "share5Hz": round(cl["n5hz"] / cl["count"], 2),
                "preRoundShare": round(cl["nPre"] / cl["count"], 2),
                "buckets": dict(cl["buckets"]),
                "replayId": cl.get("replayId"),
            })
        if formatted:
            passed_mae = calib_report[ab]["holdoutMaeMeters"] if calib_report.get(ab, {}).get("gatePassed") else None
            utility_layers[side].append({
                "ability": ab,
                "displayName": meta.display_name,
                "agent": meta.agent,
                "role": meta.role,
                "category": meta.category,
                "totalCasts": len(pts),
                "damageCalibratedMaeM": passed_mae,
                "clusters": formatted,
            })

    for side in ("defender", "attacker"):
        utility_layers[side].sort(key=lambda u: (0 if u["category"] == "placeable" else 1, -u["totalCasts"]))
        # Keep all placeables + top 14 non-placeable abilities for crisp bundle size
        kept, non_pl = [], 0
        for u in utility_layers[side]:
            if u["category"] == "placeable":
                kept.append(u)
            elif non_pl < 14:
                kept.append(u)
                non_pl += 1
        utility_layers[side] = kept

    # Finalize Defensive Setups, Bayesian Tells & Multi-Signal Empirical Bayes Joint Model
    defensive_setups, rec_setup_map = _build_defensive_setups(def_setup_records, def_rounds, lm)
    for ridx, rec in enumerate(def_setup_records):
        rec["setupId"] = rec_setup_map.get(ridx, "")
    bayesian_tells = _build_bayesian_tells(def_setup_records, lm)
    joint_bayes = fit_empirical_bayes_joint_model(
        def_setup_records, sorted(lm.sites.keys()), alpha=4.0, max_signals=16, damp=0.30
    )

    # Finalize Full-Presence Weapon Profiles
    weapon_profiles: Dict[str, Dict[str, dict]] = {"defender": {}, "attacker": {}}
    for (side, w), ws in weapon_stats.items():
        denom = def_rounds if side == "defender" else atk_rounds
        rec_denom = recent_def_rounds if side == "defender" else recent_atk_rounds
        if denom <= 0 or (ws["buyRounds"] == 0 and not ws["sightlines"]):
            continue
        buy_ci = wilson_ci(ws["buyRounds"], denom)
        wr_with = round(ws["buyWins"] / ws["buyRounds"], 4) if ws["buyRounds"] else 0.0
        wr_without = round(ws["noBuyWins"] / ws["noBuyRounds"], 4) if ws["noBuyRounds"] else 0.0
        holders_list = []
        for pname, h in ws["holders"].items():
            tot_ev = h["early"] + h["mid"] + h["late"]
            holders_list.append({
                "player": pname,
                "buyRounds": h["rounds"],
                "kills": h["kills"],
                "deaths": h["deaths"],
                "holds": h["holds"],
                "earlyEvents": h["early"],
                "midEvents": h["mid"],
                "lateEvents": h["late"],
                "aggressiveEarlyPct": round(h["early"] / tot_ev, 3) if tot_ev > 0 else 0.0,
            })
        real_h = [h for h in holders_list if not h["player"].startswith("Player ")]
        if real_h:
            holders_list = real_h
        holders_list.sort(key=lambda x: (-x["buyRounds"], -x["kills"]))

        zt_list = [
            {"zone": z, **counts}
            for z, counts in sorted(ws["zoneTiming"].items(), key=lambda kv: -kv[1]["total"])
        ][:8]

        weapon_profiles[side][w] = {
            "weapon": w,
            "buyRounds": ws["buyRounds"],
            "recentBuyRounds": ws["recentBuyRounds"],
            "recentTotalRounds": rec_denom,
            "totalRounds": denom,
            "buyRate": round(ws["buyRounds"] / denom, 4),
            "recentBuyRate": round(ws["recentBuyRounds"] / rec_denom, 4) if rec_denom else 0.0,
            "buyCI": list(buy_ci),
            "fullPresenceCoverage": round(ws["observedBuyRounds"] / ws["buyRounds"], 3) if ws["buyRounds"] else 0.0,
            "killOnlyCoverage": round(ws["killDmgObservedRounds"] / ws["buyRounds"], 3) if ws["buyRounds"] else 0.0,
            "kindCounts": dict(ws["kindCounts"]),
            "winRateWith": wr_with,
            "winRateWithout": wr_without,
            "winRateDelta": round(wr_with - wr_without, 4),
            "holders": holders_list[:6],
            "transferCount": len(ws["transfers"]),
            "transfers": ws["transfers"][:10],
            "zoneTiming": zt_list,
            "sightlines": ws["sightlines"],
        }

    # Finalize Attack Plant Profile (for Live Head-to-Head Matchup Simulator)
    total_atk_plants = sum(v["plants"] for v in attack_plants.values())
    attack_profile = {
        "totalPlants": total_atk_plants,
        "plantRate": round(total_atk_plants / atk_rounds, 4) if atk_rounds else 0.0,
        "sites": {
            s: {
                "plants": v["plants"],
                "share": round(v["plants"] / total_atk_plants, 4) if total_atk_plants else 0.0,
                "winRate": round(v["wins"] / v["plants"], 4) if v["plants"] else 0.0,
                "winCI": list(wilson_ci(v["wins"], v["plants"])),
                "cx": round(float(np.median(v["xs"])), 1) if v["xs"] else round(lm.sites[s][0], 1),
                "cy": round(float(np.median(v["ys"])), 1) if v["ys"] else round(lm.sites[s][1], 1),
            }
            for s, v in attack_plants.items()
        },
    }

    # Build Coach Callouts (including top Bayesian Tell!)
    callouts = _generate_coach_callouts(
        tname, mname, def_rounds, atk_rounds, utility_layers, defensive_setups, weapon_profiles, bayesian_tells
    )

    # Keep top 5 highest-value replays per team-map and clean dangling refs
    keep_rids: List[str] = []
    def _add_rid(r: Optional[str]) -> None:
        if r and r in replays_pool and r not in keep_rids and len(keep_rids) < 5:
            keep_rids.append(r)

    for t in bayesian_tells["tells"][:2]:
        _add_rid(t.get("replayId"))
    for c in callouts:
        _add_rid(c.get("replayId"))
    for s in defensive_setups:
        _add_rid(s.get("replayId"))
    for side in ("defender", "attacker"):
        for w, wp in weapon_profiles[side].items():
            for sl in wp["sightlines"][:2]:
                _add_rid(sl.get("replayId"))
        for u in utility_layers[side][:4]:
            for cl in u["clusters"][:1]:
                _add_rid(cl.get("replayId"))

    keep_set = set(keep_rids)
    fallback_rid = keep_rids[0] if keep_rids else None
    for c in callouts:
        if c.get("replayId") not in keep_set:
            c["replayId"] = fallback_rid
    for s in defensive_setups:
        if s.get("replayId") not in keep_set:
            s["replayId"] = fallback_rid
    for t in bayesian_tells["tells"]:
        if t.get("replayId") not in keep_set:
            t["replayId"] = fallback_rid
    for sig in joint_bayes.get("signals", []):
        if sig.get("replayId") not in keep_set:
            sig["replayId"] = fallback_rid
    for side in ("defender", "attacker"):
        for u in utility_layers[side]:
            for cl in u["clusters"]:
                if cl.get("replayId") not in keep_set:
                    cl["replayId"] = None
        for w, wp in weapon_profiles[side].items():
            for sl in wp["sightlines"]:
                if sl.get("replayId") not in keep_set:
                    sl["replayId"] = None

    return {
        "map": mname,
        "games": len(mgames),
        "defRounds": def_rounds,
        "recentDefRounds": recent_def_rounds,
        "defWinRate": round(def_wins / def_rounds, 4) if def_rounds else 0.0,
        "defWinCI": list(wilson_ci(def_wins, def_rounds)),
        "atkRounds": atk_rounds,
        "recentAtkRounds": recent_atk_rounds,
        "atkWinRate": round(atk_wins / atk_rounds, 4) if atk_rounds else 0.0,
        "atkWinCI": list(wilson_ci(atk_wins, atk_rounds)),
        "patches": all_patches_sorted,
        "recentPatches": sorted(recent_patches, key=patch_sort_key),
        "events": sorted(events_set),
        "topAgents": [a for a, _ in agents_counter.most_common(8)],
        "placeableHitAudit": dict(placeable_hit_audit),
        "utility": utility_layers,
        "defensiveSetups": defensive_setups,
        "bayesianTells": bayesian_tells,
        "jointBayes": joint_bayes,
        "weapons": weapon_profiles,
        "attackProfile": attack_profile,
        "callouts": callouts,
        "replays": {rid: replays_pool[rid] for rid in keep_rids},
    }


def _generate_coach_callouts(
    tname: str,
    mname: str,
    def_rounds: int,
    atk_rounds: int,
    utility_layers: Dict[str, List[dict]],
    defensive_setups: List[dict],
    weapon_profiles: Dict[str, Dict[str, dict]],
    bayesian_tells: dict,
) -> List[dict]:
    callouts: List[dict] = []

    # 1. Top Bayesian Early-Tell Information Leak (Highest-leverage IGL call!)
    if bayesian_tells.get("tells"):
        top_t = bayesian_tells["tells"][0]
        callouts.append({
            "id": top_t["id"],
            "tag": "BAYESIAN EARLY TELL",
            "severity": "high",
            "headline": f"Spot {top_t['agent']} {top_t['displayName']} @ {top_t['zone']} → {top_t['targetWeakSite']} Site Solo ({round(top_t['posterior']*100)}%)",
            "evidence": (
                f"{top_t['k']}/{top_t['n']} rds · Posterior {round(top_t['posterior']*100)}% vs "
                f"{round(top_t['prior']*100)}% baseline ({top_t['lift']:.2f}× lift · CI {round(top_t['ci'][0]*100)}–{round(top_t['ci'][1]*100)}%)"
            ),
            "counter": top_t["iglCall"],
            "replayId": top_t.get("replayId"),
            "focus": {"layer": "setups", "side": "defender"},
        })

    # 2. Top Defense Placeable Sentinel signature (with Patch Drift callout!)
    for u in utility_layers["defender"]:
        if u["category"] == "placeable" and u["clusters"]:
            top = u["clusters"][0]
            if top["roundsUsed"] >= 3 and top["rate"] >= 0.15:
                drift_txt = (
                    f" · Recent drift {top['driftDelta']*100:+.0f}%"
                    if abs(top.get("driftDelta", 0.0)) >= 0.06
                    else ""
                )
                callouts.append({
                    "id": f"placeable-{u['ability']}",
                    "tag": "SENTINEL PLACEABLE",
                    "severity": "high" if top["rate"] >= 0.35 else "medium",
                    "headline": f"{u['agent']} {u['displayName']} anchored at {top['zone']} ({round(top['rate']*100)}%)",
                    "evidence": f"{top['roundsUsed']}/{top['totalRounds']} def rds · 95% CI [{round(top['ci'][0]*100)}%–{round(top['ci'][1]*100)}%] · Pre-round {round(top['preRoundShare']*100)}%{drift_txt}",
                    "counter": f"Bring shock/molly/drone to clear {top['zone']} {u['displayName']} before execute, or fake {top['zone']} to pull anchor.",
                    "replayId": top.get("replayId"),
                    "focus": {"layer": "placeable", "ability": u["ability"], "side": "defender"},
                })
                break

    # 3. Primary Defensive Setup Archetype
    if defensive_setups:
        top_s = defensive_setups[0]
        callouts.append({
            "id": top_s["id"],
            "tag": "DEFENSIVE ARCHETYPE",
            "severity": "high",
            "headline": f"Primary look: {top_s['label']} ({round(top_s['frequency']*100)}%)",
            "evidence": f"{top_s['rounds']}/{top_s['totalDefRounds']} def rds · Def WR {round(top_s['defWinRate']*100)}% (CI {round(top_s['defWinCI'][0]*100)}%–{round(top_s['defWinCI'][1]*100)}%)",
            "counter": top_s["counterStrat"],
            "replayId": top_s.get("replayId"),
            "focus": {"layer": "setups", "setupId": top_s["id"], "side": "defender"},
        })

    # 4. Full-Presence 4D Operator Profile
    op_def = weapon_profiles["defender"].get("operator")
    if op_def and op_def["buyRounds"] >= 2:
        primary = op_def["holders"][0] if op_def["holders"] else None
        top_z = op_def["zoneTiming"][0] if op_def["zoneTiming"] else None
        early_pct = round(primary["aggressiveEarlyPct"] * 100) if primary else 0
        style = "Aggressive Early Peek (0–20s)" if early_pct >= 50 else "Disciplined Mid/Late Hold (20s+)"
        z_txt = f" around {top_z['zone']} ({top_z['0-20s']} early / {top_z['20-40s']} mid / {top_z['40s+']} late)" if top_z else ""
        cov_txt = f" · Full-Presence {round(op_def['fullPresenceCoverage']*100)}% cov"
        callouts.append({
            "id": "operator-def",
            "tag": "4D OPERATOR PROFILE",
            "severity": "high" if op_def["buyRate"] >= 0.15 else "medium",
            "headline": f"Defense Operator: {primary['player'] if primary else tname} — {style}",
            "evidence": (
                f"Bought {op_def['buyRounds']}/{op_def['totalRounds']} def rds ({round(op_def['buyRate']*100)}%) · "
                f"WR {round(op_def['winRateWith']*100)}% w/ Op vs {round(op_def['winRateWithout']*100)}% w/o{cov_txt}"
            ),
            "counter": (
                f"Op engages/holds {early_pct}% in 0–20s{z_txt}. "
                + ("Throw early recon/flash 0–10s to force reposition off first-contact angle." if early_pct >= 50 else "Deny late-round sightlines with smoke walls; punish slow rotation.")
            ),
            "replayId": op_def["sightlines"][0].get("replayId") if op_def["sightlines"] else None,
            "focus": {"layer": "operator", "weapon": "operator", "side": "defender"},
        })

    # 5. Odin Anchor if present
    odin_def = weapon_profiles["defender"].get("odin")
    if odin_def and odin_def["buyRounds"] >= 2:
        primary = odin_def["holders"][0] if odin_def["holders"] else None
        callouts.append({
            "id": "odin-def",
            "tag": "ODIN WALLBANG PROFILE",
            "severity": "medium",
            "headline": f"Odin Anchor: {primary['player'] if primary else tname} ({odin_def['buyRounds']}/{odin_def['totalRounds']} rds)",
            "evidence": f"Defense Odin WR {round(odin_def['winRateWith']*100)}% vs {round(odin_def['winRateWithout']*100)}% baseline",
            "counter": "Avoid dry-walking spam walls; displace Odin anchor with molly/nade or double-swing off flash.",
            "replayId": odin_def["sightlines"][0].get("replayId") if odin_def["sightlines"] else None,
            "focus": {"layer": "operator", "weapon": "odin", "side": "defender"},
        })

    return callouts[:6]


def run_etl(
    data_dir: Path,
    out_dir: Path,
    limit: Optional[int] = None,
    max_teams: int = 42,
    cache_file: Optional[Path] = None,
) -> None:
    t0 = time.perf_counter()
    print(f"[VectorScout v3 ETL] Source: {data_dir}")
    print(f"[VectorScout v3 ETL] Output: {out_dir}")

    series_event_map: Dict[str, str] = {}
    with open(data_dir / "val" / "series.csv", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            series_event_map[str(row["series_id"])] = row.get("event", "")

    valid_games_by_series: Dict[str, Dict[str, dict]] = defaultdict(dict)
    team_names: Dict[str, str] = {}
    team_series_counts: Counter = Counter()

    with open(data_dir / "meta" / "games.csv", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row["title"] != "val" or row["session_valid"] != "True" or row["finished"] != "True":
                continue
            sid = str(row["series_id"])
            gid = str(row["game_id"])
            ginfo = {
                "series_id": sid,
                "game_id": gid,
                "map": str(row["map"]).lower(),
                "patch": str(row["patch"]),
                "started_at": str(row["started_at"]),
                "event": series_event_map.get(sid, "VCT / GC"),
                "team1_id": str(row["team1_id"]),
                "team1_name": str(row["team1_name"]),
                "team2_id": str(row["team2_id"]),
                "team2_name": str(row["team2_name"]),
                "winner_team_id": str(row["winner_team_id"]),
            }
            valid_games_by_series[sid][gid] = ginfo
            team_names[ginfo["team1_id"]] = ginfo["team1_name"]
            team_names[ginfo["team2_id"]] = ginfo["team2_name"]

    with open(data_dir / "meta" / "teams.csv", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row["title"] != "val":
                continue
            tid = str(row["team_id"])
            team_names[tid] = row["name"]
            team_series_counts[tid] = int(row["series_count"] or 0)

    selected_teams: List[str] = []
    for tid in PRIORITY_TEAM_IDS:
        if tid in team_names:
            selected_teams.append(tid)
    for tid, _ in team_series_counts.most_common():
        if tid not in selected_teams and tid in team_names:
            selected_teams.append(tid)
        if len(selected_teams) >= max_teams:
            break
    selected_team_set = set(selected_teams)

    all_sids = sorted(valid_games_by_series.keys())
    if limit is not None:
        prio_sids = [
            sid for sid in all_sids
            if any(g["team1_id"] in {"79", "3429", "96", "1079"} or g["team2_id"] in {"79", "3429", "96", "1079"}
                   for g in valid_games_by_series[sid].values())
        ]
        all_sids = (prio_sids + [s for s in all_sids if s not in set(prio_sids)])[:limit]

    if cache_file and cache_file.exists():
        print(f"[Pass 1] Loading cached Pass-1 telemetry from {cache_file}...")
        with open(cache_file, "rb") as cf:
            cached = pickle.load(cf)
        global_bounds = cached["global_bounds"]
        global_xy = cached["global_xy"]
        global_xyz = cached["global_xyz"]
        global_plants = cached["global_plants"]
        global_def_spawns = cached["global_def_spawns"]
        global_atk_spawns = cached["global_atk_spawns"]
        global_damage_pairs = cached["global_damage_pairs"]
        all_games = cached["all_games"]
        print(f"  loaded {len(all_games)} games from cache in {time.perf_counter() - t0:.1f}s")
    else:
        tasks = []
        for sid in all_sids:
            gp = str(data_dir / "val" / f"events_{sid}_grid.jsonl.zst")
            sp = str(data_dir / "val-ability-supplements" / f"{sid}.jsonl.zst")
            tasks.append((sid, gp, sp if os.path.exists(sp) else "", valid_games_by_series[sid], selected_team_set))

        workers = max(1, min(12, (os.cpu_count() or 4) - 2))
        print(f"[Pass 1] Streaming {len(tasks)} valid VAL series across {workers} workers...")

        global_bounds = {}
        global_xy = defaultdict(list)
        global_xyz = defaultdict(list)
        global_plants = defaultdict(list)
        global_def_spawns = defaultdict(list)
        global_atk_spawns = defaultdict(list)
        global_damage_pairs = defaultdict(list)
        all_games = []

        done_count = 0
        with ProcessPoolExecutor(max_workers=workers) as ex:
            futs = [ex.submit(_process_single_series, t) for t in tasks]
            for fut in as_completed(futs):
                res = fut.result()
                done_count += 1
                if done_count % 100 == 0 or done_count == len(tasks):
                    print(f"  parsed {done_count}/{len(tasks)} series ({time.perf_counter() - t0:.1f}s)")
                if not res:
                    continue
                for m, b in res["map_bounds"].items():
                    global_bounds[m] = b
                for m, pts in res["map_xy"].items():
                    global_xy[m].extend(pts)
                for m, pts in res["map_xyz"].items():
                    global_xyz[m].extend(pts)
                for m, pts in res["map_plants"].items():
                    global_plants[m].extend(pts)
                for m, pts in res["map_def_spawns"].items():
                    global_def_spawns[m].extend(pts)
                for m, pts in res["map_atk_spawns"].items():
                    global_atk_spawns[m].extend(pts)
                for ab, pairs in res["damage_calib_pairs"].items():
                    global_damage_pairs[ab].extend(pairs)
                all_games.extend(res["games"])

        if cache_file:
            cache_file.parent.mkdir(parents=True, exist_ok=True)
            with open(cache_file, "wb") as cf:
                pickle.dump({
                    "global_bounds": global_bounds,
                    "global_xy": dict(global_xy),
                    "global_xyz": dict(global_xyz),
                    "global_plants": dict(global_plants),
                    "global_def_spawns": dict(global_def_spawns),
                    "global_atk_spawns": dict(global_atk_spawns),
                    "global_damage_pairs": dict(global_damage_pairs),
                    "all_games": all_games,
                }, cf, protocol=pickle.HIGHEST_PROTOCOL)
            print(f"  saved Pass-1 cache -> {cache_file}")

    print(f"[Pass 2] Reconstructing 2.5D Elevation-Aware Grids (160x160) & landmarks for {len(global_xy)} maps...")
    map_grids: Dict[str, WalkableMapGrid] = {}
    map_landmarks: Dict[str, MapLandmarks] = {}
    maps_out = out_dir / "maps"
    maps_out.mkdir(parents=True, exist_ok=True)

    for mname in sorted(set(global_xy.keys()) | set(global_xyz.keys())):
        xy_pts = global_xy.get(mname, [])
        xyz_pts = global_xyz.get(mname, [])
        total_pts = len(xy_pts) + len(xyz_pts)
        if total_pts < 100:
            continue
        if mname in global_bounds:
            b = global_bounds[mname]
            min_x, max_x = float(b["min"]["x"]), float(b["max"]["x"])
            min_y, max_y = float(b["min"]["y"]), float(b["max"]["y"])
        else:
            ref = np.array(xy_pts if xy_pts else [(p[0], p[1]) for p in xyz_pts], dtype=np.float64)
            min_x, max_x = float(np.percentile(ref[:, 0], 0.5)), float(np.percentile(ref[:, 0], 99.5))
            min_y, max_y = float(np.percentile(ref[:, 1], 0.5)), float(np.percentile(ref[:, 1], 99.5))

        grid = WalkableMapGrid(mname, min_x, max_x, min_y, max_y, grid_size=160)
        if xy_pts:
            xy_arr = np.array(xy_pts, dtype=np.float64)
            grid.add_points(xy_arr[:, 0], xy_arr[:, 1], None)
        if xyz_pts:
            xyz_arr = np.array(xyz_pts, dtype=np.float64)
            grid.add_points(xyz_arr[:, 0], xyz_arr[:, 1], xyz_arr[:, 2])
        grid.finalize(min_visits=3 if total_pts > 25000 else 1)
        map_grids[mname] = grid

        n_sites = 3 if mname in THREE_SITE_MAPS else 2
        lm = discover_map_landmarks(
            global_plants.get(mname, []),
            global_def_spawns.get(mname, []),
            global_atk_spawns.get(mname, []),
            n_sites=n_sites,
            map_name=mname,
        )
        map_landmarks[mname] = lm
        payload = {
            "map": mname,
            "displayName": mname.title(),
            "positionSamples": total_pts,
            "elevationSamples": len(xyz_pts),
            "plantSamples": len(global_plants.get(mname, [])),
            **grid.to_compact_payload(),
            "landmarks": lm.to_dict(),
        }
        (maps_out / f"{mname}.json").write_bytes(orjson.dumps(payload))

    print("[Pass 2b] Running Shift-Left Physics Gate (min_gain >= +0.30m on 80/20 holdout)...")
    calibrator = DamageCalibrator(min_gain_m=0.30)
    physics_notes = {k: v.physics_note for k, v in ABILITY_TAXONOMY.items() if v.physics_note}
    calib_report = calibrator.fit(global_damage_pairs, physics_notes=physics_notes)
    n_pass = sum(1 for v in calib_report.values() if v["gatePassed"])
    n_rej = sum(1 for v in calib_report.values() if not v["gatePassed"])
    print(f"  Physics Gate verdict: {n_pass} PASSED / {n_rej} REJECTED (downgraded cleanly to Aim Corridor)")
    for ab, info in sorted(calib_report.items()):
        tag = "PASS" if info["gatePassed"] else "REJ "
        print(f"    [{tag}] {ab:<16} gain={info['gainMeters']:+.2f}m (MAE {info['holdoutMaeMeters']:.2f} vs base {info['baselineMaeMeters']:.2f})")

    print("[Pass 2c] Running Strict Chronological 70/30 Walk-Forward Backtest on UNSEEN future matches...")
    walkforward_report = run_chronological_walkforward_backtest(
        all_games, map_grids, map_landmarks, selected_team_set
    )
    wf_ws = walkforward_report["weakSitePrediction"]
    wf_pl = walkforward_report["placeableHotzonePrecisionAt3"]
    wf_op = walkforward_report["operatorZoneTop2Prediction"]
    print(
        f"  Walk-Forward ({walkforward_report['unseenFutureGames']} unseen games / {walkforward_report['unseenFutureDefRounds']} unseen def rds):"
    )
    print(
        f"    Weak-Site Joint Bayes: Brier {wf_ws['empiricalBayesBrier']:.4f} vs Prior {wf_ws['naivePriorBrier']:.4f} "
        f"(BSS {wf_ws['brierSkillScorePct']:+.2f}%) vs Raw MLE {wf_ws['rawMleBrier']:.4f} | "
        f"Top-1 Acc {wf_ws['top1ModelAccuracy']*100:.1f}% vs {wf_ws['top1PriorAccuracy']*100:.1f}% | ECE={wf_ws['expectedCalibrationError']:.4f}"
    )
    print(
        f"    Placeable Precision@3 (4.5m): {wf_pl['precisionAt3']*100:.1f}% ({wf_pl['liftVsRandom']}x vs random) | "
        f"Op Top-2 Zone Hit: {wf_op['top2HitRate']*100:.1f}% ({wf_op['liftVsUniform']}x vs uniform)"
    )
    bench_dir = Path(__file__).resolve().parent.parent / "benchmarks"
    bench_dir.mkdir(parents=True, exist_ok=True)
    (bench_dir / "walkforward_report.json").write_bytes(orjson.dumps(walkforward_report, option=orjson.OPT_INDENT_2))

    print(f"[Pass 3] Building v3 dossiers (Official Callouts + Joint Bayes + Full-Presence Op + Matchup + Drift) for {len(selected_team_set)} teams...")
    teams_out = out_dir / "teams"
    teams_out.mkdir(parents=True, exist_ok=True)

    games_by_team: Dict[str, List[dict]] = defaultdict(list)
    total_rounds_corpus = total_casts_corpus = 0
    patches_corpus: Counter = Counter()
    events_corpus: Counter = Counter()

    for g in all_games:
        patches_corpus[g["patch"]] += 1
        events_corpus[g["event"]] += 1
        total_rounds_corpus += len(g["rounds"])
        for r in g["rounds"]:
            total_casts_corpus += len(r["casts"])
        if g["team1_id"] in selected_team_set:
            games_by_team[g["team1_id"]].append(g)
        if g["team2_id"] in selected_team_set:
            games_by_team[g["team2_id"]].append(g)

    team_index_entries = []
    global_placeable_audit = Counter()

    for tid in selected_teams:
        tgames = games_by_team.get(tid, [])
        if not tgames:
            continue
        tname = team_names.get(tid, tid)
        is_c9 = tid in ("79", "3429")
        is_gc = any("Game Changers" in g["event"] for g in tgames)
        by_map: Dict[str, List[dict]] = defaultdict(list)
        ev_c, pat_c = Counter(), Counter()
        t_rounds = t_wins = 0
        for g in tgames:
            by_map[g["map"]].append(g)
            ev_c[g["event"]] += 1
            pat_c[g["patch"]] += 1
            t_rounds += len(g["rounds"])
            if g["winner_team_id"] == tid:
                t_wins += 1

        maps_payload = {}
        for mname, mgames in sorted(by_map.items()):
            if mname not in map_grids or mname not in map_landmarks:
                continue
            sec = _build_team_map_section(
                tid, tname, mname, mgames, map_grids[mname], map_landmarks[mname], calibrator, calib_report
            )
            for k, v in sec["placeableHitAudit"].items():
                global_placeable_audit[k] += v
            maps_payload[mname] = sec

        dossier = {
            "teamId": tid,
            "name": tname,
            "summary": {
                "games": len(tgames),
                "gameWins": t_wins,
                "rounds": t_rounds,
                "events": [e for e, _ in ev_c.most_common()],
                "patches": sorted(pat_c.keys(), key=patch_sort_key),
            },
            "maps": maps_payload,
        }
        (teams_out / f"{tid}.json").write_bytes(orjson.dumps(dossier))
        team_index_entries.append({
            "teamId": tid,
            "name": tname,
            "isCloud9": is_c9,
            "circuit": "Game Changers" if is_gc else "VCT Tier 1",
            "games": len(tgames),
            "rounds": t_rounds,
            "maps": sorted(maps_payload.keys()),
            "events": [e for e, _ in ev_c.most_common(4)],
            "patches": sorted(pat_c.keys(), key=patch_sort_key)[-6:],
        })

    team_index_entries.sort(
        key=lambda x: (0 if x["isCloud9"] else (1 if x["circuit"] == "VCT Tier 1" else 2), -x["games"], x["name"])
    )

    tot_pl = sum(global_placeable_audit.values())
    print(
        f"  Global 2.5D Placeable Projection Audit (n={tot_pl}): {dict(global_placeable_audit)} | "
        f"range_cap={global_placeable_audit['range_cap']/max(1,tot_pl)*100:.1f}%"
    )

    index_payload = {
        "version": "3.0",
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "corpus": {
            "seriesCount": len(all_sids),
            "gamesCount": len(all_games),
            "roundsCount": total_rounds_corpus,
            "utilityCastsCount": total_casts_corpus,
            "mapsCount": len(map_grids),
            "teamsInCatalog": len(team_index_entries),
            "placeableHitAudit": dict(global_placeable_audit),
            "physicsGateSummary": {"passed": n_pass, "rejected": n_rej, "minGainMeters": 0.30},
            "topPatches": [p for p, _ in patches_corpus.most_common(12)],
            "topEvents": [e for e, _ in events_corpus.most_common(12)],
        },
        "walkforward": walkforward_report,
        "damageCalibration": calib_report,
        "maps": sorted(map_grids.keys()),
        "teams": team_index_entries,
        "abilityTaxonomy": {
            k: {
                "displayName": v.display_name,
                "agent": v.agent,
                "role": v.role,
                "category": v.category,
                "maxRangeMeters": round(v.max_range_cm / 100.0, 1),
                "damageCalibratable": v.damage_calibratable,
                "isThrownPlaceable": v.is_thrown_placeable,
            }
            for k, v in ABILITY_TAXONOMY.items()
        },
    }
    (out_dir / "index.json").write_bytes(orjson.dumps(index_payload))
    print(f"[VectorScout v2 ETL] DONE in {time.perf_counter() - t0:.1f}s -> {out_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="VectorScout v2 GRID VALORANT ETL")
    parser.add_argument("--data-dir", type=Path, default=Path(os.environ.get("STL_DATA_DIR", r"D:\grid-starter-data")))
    parser.add_argument("--out-dir", type=Path, default=Path(__file__).resolve().parent.parent / "web" / "public" / "data")
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--max-teams", type=int, default=42)
    parser.add_argument("--cache-file", type=Path, default=None, help="Optional scratch Pass-1 cache pickle outside repo")
    args = parser.parse_args()
    run_etl(args.data_dir, args.out_dir, limit=args.limit, max_teams=args.max_teams, cache_file=args.cache_file)


if __name__ == "__main__":
    main()
