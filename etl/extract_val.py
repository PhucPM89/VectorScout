"""VectorScout Streaming Multi-Process ETL over the full GRID VALORANT corpus.

Reads directly from STL_DATA_DIR (default: ../grid-starter-data) without copying
or committing any raw GRID files. Emits compact, license-compliant aggregated
scouting dossiers + 20-second verification mini-replays into web/public/data/.

Usage:
    python -m etl.extract_val
    python -m etl.extract_val --limit 40   # fast smoke run
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import math
import os
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import numpy as np
import orjson
import zstandard as zstd
from sklearn.cluster import KMeans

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
    """Fast ISO-8601 UTC timestamp parser returning epoch seconds."""
    if not ts:
        return 0.0
    if ts.endswith("Z"):
        ts = ts[:-1] + "+00:00"
    return dt.datetime.fromisoformat(ts).timestamp()


def select_supplement_pose(rec: dict) -> Tuple[Optional[dict], bool]:
    """Apply val-ability-supplements quality rules strictly per dataset README.

    Returns (pose_dict_with_position_view, is_5hz).
    - quality in ('ok', 'missing_after'): use `interpolated` if available.
    - quality == 'gap_exceeded': DO NOT use interpolated; pick closer of frame_before/frame_after.
    - Detect 5 Hz vs 1 Hz from inter-frame delta (<= 450 ms => 5 Hz).
    """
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

    # gap_exceeded or missing interpolated -> pick closer of frame_before / frame_after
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
    """Worker: stream-parse one GRID VAL series + its ability supplement."""
    series_id, grid_path, supp_path, valid_games_meta, replay_team_ids = task
    if not os.path.exists(grid_path):
        return None

    dctx = zstd.ZstdDecompressor()

    # 1. Load supplement records indexed by game_id (fast, ~1-2k records/series)
    supp_by_game: Dict[str, List[dict]] = defaultdict(list)
    supp_by_event_id: Dict[str, dict] = {}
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
            compact = {
                "gid": gid,
                "eid": str(rec.get("grid_event_id") or ""),
                "in_grid": bool(rec.get("in_grid", True)),
                "ts": parse_iso_ts(rec.get("occurred_at", "")),
                "pid": str(rec.get("player_id", "")),
                "ab": str(rec.get("ability", "")),
                "x": float(pos["x"]),
                "y": float(pos["y"]),
                "z": float(pos.get("z", 0.0)),
                "vx": float(view["x"]),
                "vy": float(view["y"]),
                "vz": float(view.get("z", 0.0)),
                "is_5hz": is_5hz,
                "q": rec.get("quality", "ok"),
            }
            supp_by_game[gid].append(compact)
            if compact["eid"]:
                supp_by_event_id[compact["eid"]] = compact

    # 2. Stream GRID main events line-by-line
    # Track per-game state, handling multi-session resets cleanly via active valid game_ids
    map_bounds: Dict[str, dict] = {}
    map_positions: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    map_plants: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    map_def_spawns: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    map_atk_spawns: Dict[str, List[Tuple[float, float]]] = defaultdict(list)

    # Per-game round timeline storage
    # rounds[gid][round_seq] = dict
    rounds_by_game: Dict[str, Dict[int, dict]] = defaultdict(dict)
    player_info: Dict[str, Dict[str, dict]] = defaultdict(dict)  # gid -> pid -> {name, teamId, agent}
    active_gid: Optional[str] = None
    active_round_seq: int = 0
    rolled_back_ability_events: Set[str] = set()

    # Track recent ability casts per (gid, pid, ability) to match damage events for DamageCalibrator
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
                "team_sides": {},       # tid -> 'defender' | 'attacker'
                "team_scores": {},      # tid -> score before round
                "team_loadout": {},     # tid -> avg/total loadout at freeze_end
                "def_start_pos": {},    # pid -> (x, y, agent, name)
                "atk_start_pos": {},    # pid -> (x, y, agent, name)
                "weapon_start": {},     # weapon -> list of (tid, side, pid, name, x, y)
                "weapon_end": {},       # weapon -> list of (tid, side, pid, name)
                "weapon_events": [],    # (weapon, tid, side, pid, name, sx, sy, vx, vy, ts, is_kill)
                "plant_pos": None,      # (x, y, ts)
                "kills": [],            # (killer_tid, killer_side, killer_pid, kx, ky, victim_pid, vx, vy, weapon, ts)
                "pos_samples": [],      # (ts, pid, tid, side, x, y) for mini-replays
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
                    # Handle rollback events cleanly
                    if "!" in etype:
                        if etype == "player-!used-ability":
                            # Mark target rollback if referenced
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
                        gmeta = valid_games_meta[gid]
                        mname = gmeta["map"]
                        st = actor.get("state") or {}
                        mp = st.get("map") or {}
                        if mp.get("bounds"):
                            map_bounds[mname] = mp["bounds"]
                        segs = ((actor.get("stateDelta") or {}).get("segments")) or []
                        rseq = int(segs[0].get("sequenceNumber", active_round_seq + 1)) if segs else (active_round_seq + 1)
                        active_round_seq = rseq
                        rd = _get_round(gid, rseq)
                        rd["start_ts"] = batch_ts
                        # Populate rosters/sides from seriesState if present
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
                        gmeta = valid_games_meta[gid]
                        mname = gmeta["map"]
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
                                        map_positions[mname].append((px, py))
                                        if side == "defender":
                                            map_def_spawns[mname].append((px, py))
                                            rd["def_start_pos"][pid] = (px, py, ch, pname, tid)
                                        elif side == "attacker":
                                            map_atk_spawns[mname].append((px, py))
                                            rd["atk_start_pos"][pid] = (px, py, ch, pname, tid)
                                        rd["pos_samples"].append((batch_ts, pid, tid, side, px, py))
                                    # Inventory check for Operator / Odin / Outlaw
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
                        gmeta = valid_games_meta[gid]
                        mname = gmeta["map"]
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
                            map_positions[mname].append((px, py))
                            rd = _get_round(gid, active_round_seq)
                            rd["pos_samples"].append((batch_ts, pid, tid, side, px, py))
                        # Save recent cast with supplement view for damage calibration
                        srec = supp_by_event_id.get(ev_id)
                        if srec and get_ability_meta(ab).damage_calibratable:
                            recent_casts[(gid, pid, ab)] = (
                                batch_ts, srec["x"], srec["y"], srec["vx"], srec["vy"], srec["vz"]
                            )

                    elif etype == "player-damaged-player":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        gmeta = valid_games_meta[gid]
                        mname = gmeta["map"]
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
                            map_positions[mname].append((float(apos["x"]), float(apos["y"])))
                            rd["pos_samples"].append((batch_ts, pid, tid, side, float(apos["x"]), float(apos["y"])))
                        if tpos and "x" in tpos and "y" in tpos:
                            map_positions[mname].append((float(tpos["x"]), float(tpos["y"])))

                        srcs = ((actor.get("stateDelta") or {}).get("round") or {}).get("damageDealtSources") or []
                        for src in srcs:
                            sname = str((src.get("source") or {}).get("name") or "").lower()
                            if sname in TRACKED_WEAPONS and apos and tpos:
                                rd["weapon_events"].append((
                                    sname, tid, side, pid, pname,
                                    float(apos["x"]), float(apos["y"]),
                                    float(tpos["x"]), float(tpos["y"]),
                                    batch_ts, False
                                ))
                            elif sname in ABILITY_TAXONOMY and ABILITY_TAXONOMY[sname].damage_calibratable and tpos:
                                cast = recent_casts.get((gid, pid, sname))
                                if cast and 0.0 <= (batch_ts - cast[0]) <= 12.0:
                                    dist = math.hypot(float(tpos["x"]) - cast[1], float(tpos["y"]) - cast[2])
                                    # Verify target is roughly in front of cast aim hemisphere
                                    dx, dy = float(tpos["x"]) - cast[1], float(tpos["y"]) - cast[2]
                                    if dx * cast[3] + dy * cast[4] > 0:
                                        damage_calib_pairs[sname].append((cast[5], dist))

                    elif etype == "player-killed-player":
                        if not active_gid or active_gid not in valid_games_meta:
                            continue
                        gid = active_gid
                        gmeta = valid_games_meta[gid]
                        mname = gmeta["map"]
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
                            map_positions[mname].append((kx, ky))
                            map_positions[mname].append((vx, vy))
                            rd["pos_samples"].append((batch_ts, pid, tid, side, kx, ky))
                            rd["kills"].append((tid, side, pid, kx, ky, vpid, vx, vy, wname, batch_ts))
                            if wname in TRACKED_WEAPONS:
                                rd["weapon_events"].append((
                                    wname, tid, side, pid, pname, kx, ky, vx, vy, batch_ts, True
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
                            map_positions[mname].append((px, py))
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
                        # Capture end-of-round surviving Operator/Odin holders from seriesState if present
                        ss = ev.get("seriesState") or {}
                        for g in ss.get("games") or []:
                            if str(g.get("id")) != gid:
                                continue
                            for tm in g.get("teams") or []:
                                tid = str(tm.get("id"))
                                side = str(tm.get("side") or rd["team_sides"].get(tid, ""))
                                for pl in tm.get("players") or []:
                                    pid = str(pl.get("id"))
                                    pname = pl.get("name") or player_info[gid].get(pid, {}).get("name", pid)
                                    for it in (pl.get("inventory") or {}).get("items") or []:
                                        wid = str(it.get("id") or "").lower()
                                        if wid in TRACKED_WEAPONS:
                                            rd["weapon_end"].setdefault(wid, []).append((tid, side, pid, pname))

    # 3. Assign supplement casts to exact rounds (using timestamp intervals) & build compact output
    # Downsample map_positions per series so IPC stays tiny (keep up to 2500 pts/map/series)
    compact_positions: Dict[str, List[Tuple[float, float]]] = {}
    for mname, pts in map_positions.items():
        if len(pts) > 2500:
            step = max(1, len(pts) // 2500)
            compact_positions[mname] = pts[::step]
        else:
            compact_positions[mname] = pts

    game_records = []
    for gid, rdict in rounds_by_game.items():
        gmeta = valid_games_meta[gid]
        mname = gmeta["map"]
        # Sort rounds by sequenceNumber
        ordered_rounds = sorted(rdict.values(), key=lambda r: r["seq"])
        valid_rounds = [r for r in ordered_rounds if r["freeze_end_ts"] > 0 and r["winner_tid"]]
        if not valid_rounds:
            continue

        # Map supplement casts into rounds by timestamp
        supp_list = supp_by_game.get(gid, [])
        # Also add supplement positions into map_positions
        for s in supp_list:
            compact_positions.setdefault(mname, []).append((s["x"], s["y"]))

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

        # Keep mini-replay data ONLY if one of the two teams is in replay_team_ids
        keep_replay = (gmeta["team1_id"] in replay_team_ids) or (gmeta["team2_id"] in replay_team_ids)

        slim_rounds = []
        for rd in valid_rounds:
            rseq = rd["seq"]
            f_ts = rd["freeze_end_ts"]
            # Normalize weapon_events timestamps relative to freeze_end_ts
            wevs = []
            for we in rd["weapon_events"]:
                t_sec = round(we[9] - f_ts, 1)
                wevs.append((we[0], we[1], we[2], we[3], we[4], round(we[5], 1), round(we[6], 1), round(we[7], 1), round(we[8], 1), t_sec, we[10]))

            # Build compact 20s mini-replay payload only for selected priority rounds (rich rounds with casts + kills)
            replay_payload = None
            casts_this_round = round_casts.get(rseq, [])
            if keep_replay and len(casts_this_round) >= 3 and len(rd["def_start_pos"]) >= 4:
                # Track positions up to t = 25s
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
                        t_clamped = max(0.0, c["t"])
                        tracks[c["pid"]].append((t_clamped, c["x"], c["y"]))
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
                "weapon_end": rd["weapon_end"],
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
        "map_positions": compact_positions,
        "map_plants": dict(map_plants),
        "map_def_spawns": dict(map_def_spawns),
        "map_atk_spawns": dict(map_atk_spawns),
        "damage_calib_pairs": dict(damage_calib_pairs),
        "games": game_records,
    }


def _cluster_points_2d(
    points: List[dict],
    radius_cm: float = 550.0,
    max_clusters: int = 18,
) -> List[dict]:
    """Greedy deterministic spatial clustering of utility placements or cast origins."""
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
                "n5hz": 1 if pt["is5Hz"] else 0,
                "nPre": 1 if pt["preRound"] else 0,
                "replayId": pt.get("replayId"),
                "players": Counter({pt["player"]: 1}),
                "hitTypes": Counter({pt["hitType"]: 1}),
                "buckets": Counter({pt["bucket"]: 1}),
            })
    clusters.sort(key=lambda c: len(c["rounds"]), reverse=True)
    return clusters[:max_clusters]


def _describe_setup_from_zones(zone_counts: Counter) -> str:
    """Create readable coach archetype name like '2A · 1Mid · 2B Standard'."""
    a_c = sum(v for k, v in zone_counts.items() if k.startswith("A"))
    b_c = sum(v for k, v in zone_counts.items() if k.startswith("B"))
    c_c = sum(v for k, v in zone_counts.items() if k.startswith("C"))
    m_c = sum(v for k, v in zone_counts.items() if k == "Mid")
    parts = []
    if a_c:
        parts.append(f"{a_c}A")
    if m_c:
        parts.append(f"{m_c}Mid")
    if b_c:
        parts.append(f"{b_c}B")
    if c_c:
        parts.append(f"{c_c}C")
    if not parts:
        return "Flexible Default"
    # Add tactical tag
    max_site = max(a_c, b_c, c_c)
    if max_site >= 3:
        tag = "Heavy Stack"
    elif m_c >= 2:
        tag = "Mid Control"
    else:
        tag = "Balanced Default"
    return f"{'-'.join(parts)} {tag}"


def run_etl(data_dir: Path, out_dir: Path, limit: Optional[int] = None, max_teams: int = 42) -> None:
    t0 = time.perf_counter()
    print(f"[VectorScout ETL] Source: {data_dir}")
    print(f"[VectorScout ETL] Output: {out_dir}")

    # Load metadata CSVs
    series_event_map: Dict[str, str] = {}
    val_series_csv = data_dir / "val" / "series.csv"
    with open(val_series_csv, encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            series_event_map[str(row["series_id"])] = row.get("event", "")

    valid_games_by_series: Dict[str, Dict[str, dict]] = defaultdict(dict)
    team_names: Dict[str, str] = {}
    team_series_counts: Counter = Counter()
    team_events: Dict[str, Set[str]] = defaultdict(set)

    with open(data_dir / "meta" / "games.csv", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row["title"] != "val":
                continue
            if row["session_valid"] != "True" or row["finished"] != "True":
                continue
            sid = str(row["series_id"])
            gid = str(row["game_id"])
            ev_name = series_event_map.get(sid, "VCT / GC")
            ginfo = {
                "series_id": sid,
                "game_id": gid,
                "map": str(row["map"]).lower(),
                "patch": str(row["patch"]),
                "started_at": str(row["started_at"]),
                "event": ev_name,
                "team1_id": str(row["team1_id"]),
                "team1_name": str(row["team1_name"]),
                "team2_id": str(row["team2_id"]),
                "team2_name": str(row["team2_name"]),
                "winner_team_id": str(row["winner_team_id"]),
            }
            valid_games_by_series[sid][gid] = ginfo
            team_names[ginfo["team1_id"]] = ginfo["team1_name"]
            team_names[ginfo["team2_id"]] = ginfo["team2_name"]
            team_events[ginfo["team1_id"]].add(ev_name)
            team_events[ginfo["team2_id"]].add(ev_name)

    with open(data_dir / "meta" / "teams.csv", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            if row["title"] != "val":
                continue
            tid = str(row["team_id"])
            team_names[tid] = row["name"]
            team_series_counts[tid] = int(row["series_count"] or 0)

    # Select target teams for rich web dossiers (always include PRIORITY_TEAM_IDS + highest series count)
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

    # Build worker tasks
    all_sids = sorted(valid_games_by_series.keys())
    if limit is not None:
        # Prioritize Cloud9 & priority teams during smoke tests
        prio_sids = [
            sid for sid in all_sids
            if any(
                g["team1_id"] in {"79", "3429", "96", "1079"} or g["team2_id"] in {"79", "3429", "96", "1079"}
                for g in valid_games_by_series[sid].values()
            )
        ]
        other_sids = [sid for sid in all_sids if sid not in set(prio_sids)]
        all_sids = (prio_sids + other_sids)[:limit]

    tasks = []
    for sid in all_sids:
        gp = str(data_dir / "val" / f"events_{sid}_grid.jsonl.zst")
        sp = str(data_dir / "val-ability-supplements" / f"{sid}.jsonl.zst")
        if not os.path.exists(sp):
            sp = ""
        tasks.append((sid, gp, sp, valid_games_by_series[sid], selected_team_set))

    workers = max(1, min(12, (os.cpu_count() or 4) - 2))
    print(f"[Pass 1] Streaming {len(tasks)} valid VAL series across {workers} workers...")

    global_bounds: Dict[str, dict] = {}
    global_positions: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    global_plants: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    global_def_spawns: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    global_atk_spawns: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    global_damage_pairs: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
    all_games: List[dict] = []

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
            for m, pts in res["map_positions"].items():
                global_positions[m].extend(pts)
            for m, pts in res["map_plants"].items():
                global_plants[m].extend(pts)
            for m, pts in res["map_def_spawns"].items():
                global_def_spawns[m].extend(pts)
            for m, pts in res["map_atk_spawns"].items():
                global_atk_spawns[m].extend(pts)
            for ab, pairs in res["damage_calib_pairs"].items():
                global_damage_pairs[ab].extend(pairs)
            all_games.extend(res["games"])

    print(f"[Pass 2] Reconstructing empirical walkable grids & landmarks for {len(global_positions)} maps...")
    map_grids: Dict[str, WalkableMapGrid] = {}
    map_landmarks: Dict[str, MapLandmarks] = {}
    maps_out = out_dir / "maps"
    maps_out.mkdir(parents=True, exist_ok=True)

    for mname, pts in sorted(global_positions.items()):
        if len(pts) < 100:
            continue
        arr = np.array(pts, dtype=np.float64)
        if mname in global_bounds:
            b = global_bounds[mname]
            min_x, max_x = float(b["min"]["x"]), float(b["max"]["x"])
            min_y, max_y = float(b["min"]["y"]), float(b["max"]["y"])
        else:
            min_x, max_x = float(np.percentile(arr[:, 0], 0.5)), float(np.percentile(arr[:, 0], 99.5))
            min_y, max_y = float(np.percentile(arr[:, 1], 0.5)), float(np.percentile(arr[:, 1], 99.5))
        grid = WalkableMapGrid(mname, min_x, max_x, min_y, max_y, grid_size=128)
        grid.add_points(arr[:, 0], arr[:, 1])
        grid.finalize(min_visits=3 if len(pts) > 15000 else 1)
        map_grids[mname] = grid

        n_sites = 3 if mname in THREE_SITE_MAPS else 2
        lm = discover_map_landmarks(
            global_plants.get(mname, []),
            global_def_spawns.get(mname, []),
            global_atk_spawns.get(mname, []),
            n_sites=n_sites,
        )
        map_landmarks[mname] = lm
        payload = {
            "map": mname,
            "displayName": mname.title(),
            "positionSamples": len(pts),
            "plantSamples": len(global_plants.get(mname, [])),
            **grid.to_compact_payload(),
            "landmarks": lm.to_dict(),
        }
        (maps_out / f"{mname}.json").write_bytes(orjson.dumps(payload))

    print("[Pass 2b] Fitting DamageCalibrator with 80/20 holdout MAE...")
    calibrator = DamageCalibrator()
    calib_report = calibrator.fit(global_damage_pairs)
    for ab, info in sorted(calib_report.items()):
        print(f"  {ab:<14} n={info['trainSamples']+info['holdoutSamples']:>5} | holdout MAE={info['holdoutMaeMeters']:.2f}m (baseline {info['baselineMaeMeters']:.2f}m)")

    # Pass 3: Aggregate per-team tactical scouting dossiers
    print(f"[Pass 3] Building tactical dossiers for {len(selected_team_set)} teams across {len(all_games)} games...")
    teams_out = out_dir / "teams"
    teams_out.mkdir(parents=True, exist_ok=True)

    # Index games by team
    games_by_team: Dict[str, List[dict]] = defaultdict(list)
    total_rounds_corpus = 0
    total_casts_corpus = 0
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
    for tid in selected_teams:
        tgames = games_by_team.get(tid, [])
        if not tgames:
            continue
        tname = team_names.get(tid, tid)
        is_c9 = tid in ("79", "3429")
        is_gc = any("Game Changers" in g["event"] for g in tgames)
        dossier = _build_team_dossier(
            tid, tname, tgames, map_grids, map_landmarks, calibrator, calib_report
        )
        (teams_out / f"{tid}.json").write_bytes(orjson.dumps(dossier))
        team_index_entries.append({
            "teamId": tid,
            "name": tname,
            "isCloud9": is_c9,
            "circuit": "Game Changers" if is_gc else "VCT Tier 1",
            "games": dossier["summary"]["games"],
            "rounds": dossier["summary"]["rounds"],
            "maps": sorted(dossier["maps"].keys()),
            "events": dossier["summary"]["events"][:4],
            "patches": dossier["summary"]["patches"][:6],
        })

    # Sort index: Cloud9 & Cloud9 GC pinned at top, then VCT Tier 1, then Game Changers by games
    team_index_entries.sort(
        key=lambda x: (0 if x["isCloud9"] else (1 if x["circuit"] == "VCT Tier 1" else 2), -x["games"], x["name"])
    )

    index_payload = {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "corpus": {
            "seriesCount": len(all_sids),
            "gamesCount": len(all_games),
            "roundsCount": total_rounds_corpus,
            "utilityCastsCount": total_casts_corpus,
            "mapsCount": len(map_grids),
            "teamsInCatalog": len(team_index_entries),
            "topPatches": [p for p, _ in patches_corpus.most_common(12)],
            "topEvents": [e for e, _ in events_corpus.most_common(12)],
        },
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
            }
            for k, v in ABILITY_TAXONOMY.items()
        },
    }
    (out_dir / "index.json").write_bytes(orjson.dumps(index_payload))
    print(f"[VectorScout ETL] DONE in {time.perf_counter() - t0:.1f}s -> {out_dir}")


def _build_team_dossier(
    tid: str,
    tname: str,
    tgames: List[dict],
    map_grids: Dict[str, WalkableMapGrid],
    map_landmarks: Dict[str, MapLandmarks],
    calibrator: DamageCalibrator,
    calib_report: Dict[str, dict],
) -> dict:
    """Build complete per-map tactical scouting dossier for one team."""
    by_map: Dict[str, List[dict]] = defaultdict(list)
    events_counter: Counter = Counter()
    patches_counter: Counter = Counter()
    total_rounds = 0
    total_wins = 0

    for g in tgames:
        by_map[g["map"]].append(g)
        events_counter[g["event"]] += 1
        patches_counter[g["patch"]] += 1
        total_rounds += len(g["rounds"])
        if g["winner_team_id"] == tid:
            total_wins += 1

    maps_payload: Dict[str, dict] = {}
    for mname, mgames in sorted(by_map.items()):
        if mname not in map_grids or mname not in map_landmarks:
            continue
        maps_payload[mname] = _build_team_map_section(
            tid, tname, mname, mgames, map_grids[mname], map_landmarks[mname], calibrator, calib_report
        )

    return {
        "teamId": tid,
        "name": tname,
        "summary": {
            "games": len(tgames),
            "gameWins": total_wins,
            "rounds": total_rounds,
            "events": [e for e, _ in events_counter.most_common()],
            "patches": [p for p, _ in patches_counter.most_common()],
        },
        "maps": maps_payload,
    }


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
    def_rounds = 0
    def_wins = 0
    atk_rounds = 0
    atk_wins = 0
    patches_set: Set[str] = set()
    events_set: Set[str] = set()
    agents_counter: Counter = Counter()

    # Utility raw points grouped by (side, ability)
    util_points: Dict[Tuple[str, str], List[dict]] = defaultdict(list)
    # Setup clustering records for defense rounds
    def_setup_records: List[dict] = []
    # Weapon tracking (operator, odin, outlaw)
    weapon_stats: Dict[Tuple[str, str], dict] = {}
    for side in ("defender", "attacker"):
        for w in TRACKED_WEAPONS:
            weapon_stats[(side, w)] = {
                "buyRounds": 0,
                "buyWins": 0,
                "noBuyRounds": 0,
                "noBuyWins": 0,
                "holders": defaultdict(lambda: {"rounds": 0, "kills": 0, "early": 0, "mid": 0, "late": 0}),
                "transfers": [],
                "sightlines": [],
                "zoneTiming": defaultdict(lambda: {"0-20s": 0, "20-40s": 0, "40s+": 0, "total": 0}),
            }

    replays_pool: Dict[str, dict] = {}

    for g in mgames:
        patches_set.add(g["patch"])
        events_set.add(g["event"])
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
                if won:
                    def_wins += 1
            else:
                atk_rounds += 1
                if won:
                    atk_wins += 1

            # Register mini-replay candidate if available
            rid: Optional[str] = None
            if rd.get("replay") is not None:
                rid = f"{g['series_id']}_r{rd['seq']}_{gid[:6]}"
                # Build compact cast markers for replay (only t <= 26s)
                rcasts = []
                for c in rd["casts"]:
                    if c["t"] <= 26.0:
                        meta = get_ability_meta(c["ab"])
                        px, py = c["x"], c["y"]
                        if meta.category == "placeable":
                            pr = grid.project_placeable(c["x"], c["y"], c["z"], c["vx"], c["vy"], c["vz"], meta.max_range_cm)
                            px, py = pr.proj_x, pr.proj_y
                        elif meta.damage_calibratable:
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
                    "casts": rcasts[:28],
                    **rd["replay"],
                }

            # Process team utility casts
            round_sentinel_casts = []
            for c in rd["casts"]:
                if c["tid"] != tid:
                    continue
                ab = c["ab"]
                meta = get_ability_meta(ab)
                if c["agent"]:
                    agents_counter[c["agent"]] += 1
                bucket = classify_time_bucket(c["t"])

                # Determine physically honest projected point & methodology
                horiz = math.hypot(c["vx"], c["vy"])
                ux = (c["vx"] / horiz) if horiz > 1e-4 else 0.0
                uy = (c["vy"] / horiz) if horiz > 1e-4 else 0.0

                if meta.category == "placeable":
                    pr = grid.project_placeable(c["x"], c["y"], c["z"], c["vx"], c["vy"], c["vz"], meta.max_range_cm)
                    px, py = pr.proj_x, pr.proj_y
                    hit_type = pr.hit_type
                elif meta.damage_calibratable and ab in calib_report:
                    pred = calibrator.predict_impact(ab, c["x"], c["y"], c["vx"], c["vy"], c["vz"])
                    if pred:
                        px, py = pred[0], pred[1]
                        hit_type = "damage_calibrated"
                    else:
                        px, py = c["x"], c["y"]
                        hit_type = "aim_corridor"
                else:
                    # Honest cast origin + aim vector (no fabricated landing!)
                    px, py = c["x"], c["y"]
                    hit_type = "aim_corridor"

                pt = {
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
                    "player": c["pname"],
                    "agent": c["agent"],
                    "roundKey": rkey,
                    "replayId": rid,
                }
                util_points[(side, ab)].append(pt)
                if side == "defender" and meta.is_sentinel_setup and c["t"] <= 20.0:
                    round_sentinel_casts.append({
                        "ab": ab,
                        "px": px,
                        "py": py,
                        "ox": c["x"],
                        "oy": c["y"],
                        "zone": lm.label_point(px, py),
                    })

            # Defense setup vector for clustering
            if side == "defender" and len(rd["def_start_pos"]) >= 4:
                def_pts = []
                z_counts = Counter()
                for pid, (dx, dy, ag, pn, ptid) in rd["def_start_pos"].items():
                    if ptid != tid:
                        continue
                    z = lm.label_point(dx, dy)
                    z_counts[z] += 1
                    def_pts.append((dx, dy, ag, pn, z))
                if len(def_pts) >= 4:
                    # Feature vector: fraction of defenders in A-family, B-family, C-family, Mid + mean (x,y)
                    n_d = len(def_pts)
                    fa = sum(1 for _, _, _, _, z in def_pts if z.startswith("A")) / n_d
                    fb = sum(1 for _, _, _, _, z in def_pts if z.startswith("B")) / n_d
                    fc = sum(1 for _, _, _, _, z in def_pts if z.startswith("C")) / n_d
                    fm = sum(1 for _, _, _, _, z in def_pts if z == "Mid") / n_d
                    plant_zone = lm.label_point(rd["plant_pos"][0], rd["plant_pos"][1]) if rd["plant_pos"] else None
                    def_setup_records.append({
                        "feat": [fa, fb, fc, fm],
                        "zones": z_counts,
                        "players": def_pts,
                        "sentinelCasts": round_sentinel_casts,
                        "won": won,
                        "plantZone": plant_zone,
                        "replayId": rid,
                    })

            # Process Operator / Odin / Outlaw profiles
            for w in TRACKED_WEAPONS:
                ws = weapon_stats[(side, w)]
                starters = [s for s in rd["weapon_start"].get(w, []) if s[0] == tid]
                starter_pids = {s[2] for s in starters}
                if starters:
                    ws["buyRounds"] += 1
                    if won:
                        ws["buyWins"] += 1
                    for _, _, spid, sname, _, _ in starters:
                        ws["holders"][sname]["rounds"] += 1
                else:
                    ws["noBuyRounds"] += 1
                    if won:
                        ws["noBuyWins"] += 1

                # Live shots / kills + mid-round transfers
                seen_transfer_pids = set()
                for we in rd["weapon_events"]:
                    ew, etid, eside, epid, epname, sx, sy, vx, vy, t_sec, is_kill = we
                    if ew != w or etid != tid:
                        continue
                    tb = classify_time_bucket(t_sec)
                    if tb == "pre":
                        tb = "0-20s"
                    zone = lm.label_point(sx, sy)
                    ws["zoneTiming"][zone][tb] += 1
                    ws["zoneTiming"][zone]["total"] += 1
                    if tb == "0-20s":
                        ws["holders"][epname]["early"] += 1
                    elif tb == "20-40s":
                        ws["holders"][epname]["mid"] += 1
                    else:
                        ws["holders"][epname]["late"] += 1
                    if is_kill:
                        ws["holders"][epname]["kills"] += 1
                    if len(ws["sightlines"]) < 140:
                        ws["sightlines"].append({
                            "sx": sx,
                            "sy": sy,
                            "vx": vx,
                            "vy": vy,
                            "t": t_sec,
                            "bucket": tb,
                            "player": epname,
                            "zone": zone,
                            "isKill": is_kill,
                            "replayId": rid,
                        })
                    # Transfer detection: player used Op/Odin without starting freezetime with it
                    if epid not in starter_pids and epid not in seen_transfer_pids:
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

    # Finalize utility clusters
    utility_layers: Dict[str, List[dict]] = {"defender": [], "attacker": []}
    for (side, ab), pts in util_points.items():
        if len(pts) < 2:
            continue
        meta = get_ability_meta(ab)
        denom = def_rounds if side == "defender" else atk_rounds
        if denom <= 0:
            continue
        radius = 520.0 if meta.category == "placeable" else 700.0
        clusters = _cluster_points_2d(pts, radius_cm=radius, max_clusters=10)
        formatted = []
        for cl in clusters:
            k_rounds = len(cl["rounds"])
            if k_rounds < 2 and len(pts) >= 5:
                continue
            ci_lo, ci_hi = wilson_ci(k_rounds, denom)
            u_norm = math.hypot(cl["ux"], cl["uy"])
            ux = round(cl["ux"] / u_norm, 3) if u_norm > 1e-4 else 0.0
            uy = round(cl["uy"] / u_norm, 3) if u_norm > 1e-4 else 0.0
            top_player = cl["players"].most_common(1)[0][0]
            top_hit = cl["hitTypes"].most_common(1)[0][0]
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
                "ci": [ci_lo, ci_hi],
                "hitType": top_hit,
                "topPlayer": top_player,
                "share5Hz": round(cl["n5hz"] / cl["count"], 2),
                "preRoundShare": round(cl["nPre"] / cl["count"], 2),
                "buckets": dict(cl["buckets"]),
                "replayId": cl.get("replayId"),
            })
        if formatted:
            utility_layers[side].append({
                "ability": ab,
                "displayName": meta.display_name,
                "agent": meta.agent,
                "role": meta.role,
                "category": meta.category,
                "totalCasts": len(pts),
                "damageCalibratedMaeM": calib_report[ab]["holdoutMaeMeters"] if ab in calib_report else None,
                "clusters": formatted,
            })
    for side in ("defender", "attacker"):
        utility_layers[side].sort(key=lambda u: (0 if u["category"] == "placeable" else 1, -u["totalCasts"]))

    # Finalize Defensive Setup Archetypes via KMeans
    defensive_setups = _build_defensive_setups(def_setup_records, def_rounds, lm)

    # Finalize Weapon Profiles (Operator / Odin / Outlaw)
    weapon_profiles: Dict[str, Dict[str, dict]] = {"defender": {}, "attacker": {}}
    for (side, w), ws in weapon_stats.items():
        denom = def_rounds if side == "defender" else atk_rounds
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
                "earlyEvents": h["early"],
                "midEvents": h["mid"],
                "lateEvents": h["late"],
                "aggressiveEarlyPct": round(h["early"] / tot_ev, 3) if tot_ev > 0 else 0.0,
            })
        holders_list.sort(key=lambda x: (-x["buyRounds"], -x["kills"]))

        # Zone timing sorted by total
        zt_list = [
            {"zone": z, **counts}
            for z, counts in sorted(ws["zoneTiming"].items(), key=lambda kv: -kv[1]["total"])
        ][:8]

        weapon_profiles[side][w] = {
            "weapon": w,
            "buyRounds": ws["buyRounds"],
            "totalRounds": denom,
            "buyRate": round(ws["buyRounds"] / denom, 4),
            "buyCI": list(buy_ci),
            "winRateWith": wr_with,
            "winRateWithout": wr_without,
            "winRateDelta": round(wr_with - wr_without, 4),
            "holders": holders_list[:6],
            "transferCount": len(ws["transfers"]),
            "transfers": ws["transfers"][:12],
            "zoneTiming": zt_list,
            "sightlines": ws["sightlines"],
        }

    # Build Coach Callouts & Counter-Strat Recommendations
    callouts = _generate_coach_callouts(tname, mname, def_rounds, atk_rounds, utility_layers, defensive_setups, weapon_profiles)

    # Keep only replays referenced by clusters/setups/weapons/callouts (max 10 per team-map for compact bundle)
    referenced_rids: List[str] = []
    def _add_rid(r: Optional[str]) -> None:
        if r and r in replays_pool and r not in referenced_rids and len(referenced_rids) < 10:
            referenced_rids.append(r)

    for s in defensive_setups:
        _add_rid(s.get("replayId"))
    for c in callouts:
        _add_rid(c.get("replayId"))
    for side in ("defender", "attacker"):
        for u in utility_layers[side][:6]:
            for cl in u["clusters"][:2]:
                _add_rid(cl.get("replayId"))
        for w, wp in weapon_profiles[side].items():
            for sl in wp["sightlines"][:3]:
                _add_rid(sl.get("replayId"))

    kept_replays = {rid: replays_pool[rid] for rid in referenced_rids}

    return {
        "map": mname,
        "games": len(mgames),
        "defRounds": def_rounds,
        "defWinRate": round(def_wins / def_rounds, 4) if def_rounds else 0.0,
        "defWinCI": list(wilson_ci(def_wins, def_rounds)),
        "atkRounds": atk_rounds,
        "atkWinRate": round(atk_wins / atk_rounds, 4) if atk_rounds else 0.0,
        "atkWinCI": list(wilson_ci(atk_wins, atk_rounds)),
        "patches": sorted(patches_set),
        "events": sorted(events_set),
        "topAgents": [a for a, _ in agents_counter.most_common(8)],
        "utility": utility_layers,
        "defensiveSetups": defensive_setups,
        "weapons": weapon_profiles,
        "callouts": callouts,
        "replays": kept_replays,
    }


def _build_defensive_setups(records: List[dict], def_rounds: int, lm: MapLandmarks) -> List[dict]:
    if len(records) < 4 or def_rounds <= 0:
        return []
    feats = np.array([r["feat"] for r in records], dtype=np.float64)
    k = min(3, max(1, len(records) // 6))
    if k == 1 or np.allclose(feats, feats[0]):
        labels = np.zeros(len(records), dtype=int)
    else:
        km = KMeans(n_clusters=k, n_init=10, random_state=42)
        labels = km.fit_predict(feats)

    setups = []
    greek = ["Alpha", "Beta", "Gamma", "Delta"]
    grouped: Dict[int, List[dict]] = defaultdict(list)
    for rec, lbl in zip(records, labels):
        grouped[int(lbl)].append(rec)

    ordered_groups = sorted(grouped.values(), key=lambda g: -len(g))
    for idx, grp in enumerate(ordered_groups):
        n = len(grp)
        if n < 2:
            continue
        wins = sum(1 for r in grp if r["won"])
        # Median zone counts across rounds in this archetype (normalized cleanly to 5 defenders)
        zone_totals: Counter = Counter()
        for r in grp:
            for z, cnt in r["zones"].items():
                zone_totals[z] += cnt
        # Bucket into A, Mid, B, C raw averages and allocate exactly 5 defenders via largest-remainder
        bucket_avgs = {
            "A": sum(v for k, v in zone_totals.items() if k.startswith("A")) / n,
            "Mid": sum(v for k, v in zone_totals.items() if k == "Mid") / n,
            "B": sum(v for k, v in zone_totals.items() if k.startswith("B")) / n,
            "C": sum(v for k, v in zone_totals.items() if k.startswith("C")) / n,
        }
        total_avg = sum(bucket_avgs.values())
        if total_avg > 0:
            scaled = {k: (v / total_avg) * 5.0 for k, v in bucket_avgs.items()}
            floored = {k: int(math.floor(v)) for k, v in scaled.items()}
            rem = 5 - sum(floored.values())
            for k, _ in sorted(scaled.items(), key=lambda kv: -(kv[1] - floored[kv[0]]))[:rem]:
                floored[k] += 1
            avg_zone_counts = Counter({k: v for k, v in floored.items() if v > 0})
        else:
            avg_zone_counts = Counter()
        desc = _describe_setup_from_zones(avg_zone_counts)

        # Compute 5 representative defender anchor points via KMeans(5) on player start positions
        all_p = [(p[0], p[1], p[2], p[4]) for r in grp for p in r["players"]]
        anchors = []
        if len(all_p) >= 5:
            p_arr = np.array([[p[0], p[1]] for p in all_p], dtype=np.float64)
            pkm = KMeans(n_clusters=5, n_init=8, random_state=42).fit(p_arr)
            for ci in range(5):
                members = [all_p[i] for i in range(len(all_p)) if pkm.labels_[i] == ci]
                if not members:
                    continue
                ag = Counter(m[2] for m in members if m[2]).most_common(1)
                cx, cy = float(pkm.cluster_centers_[ci][0]), float(pkm.cluster_centers_[ci][1])
                anchors.append({
                    "x": round(cx, 1),
                    "y": round(cy, 1),
                    "zone": lm.label_point(cx, cy),
                    "topAgent": ag[0][0] if ag else "Flex",
                })

        # Top signature sentinel utility cast during this archetype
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

        # Empirical counter-strat: find which bomb site plant zone gave attackers highest win rate against this setup!
        plant_outcomes: Dict[str, List[bool]] = defaultdict(list)
        for r in grp:
            if r["plantZone"]:
                plant_outcomes[r["plantZone"]].append(not r["won"])  # attacker win
        best_counter_site = None
        best_atk_wr = -1.0
        best_atk_n = 0
        for pz, atk_wins_list in plant_outcomes.items():
            if len(atk_wins_list) >= 2:
                wr = sum(atk_wins_list) / len(atk_wins_list)
                if wr > best_atk_wr:
                    best_atk_wr = wr
                    best_counter_site = pz
                    best_atk_n = len(atk_wins_list)

        # Fallback: identify lightly defended site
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
                f"Pressure {weak_site} ({site_load.get(weak_site, 0):.1f} defenders/rd avg) "
                f"and break {sig_utils[0]['displayName']} at {sig_utils[0]['zone']} before committing."
                if sig_utils else
                f"Hit lightly anchored {weak_site} ({site_load.get(weak_site, 0):.1f} defenders/rd avg) with fast split."
            )

        sample_rid = next((r["replayId"] for r in grp if r.get("replayId")), None)
        setups.append({
            "id": f"setup-{idx+1}",
            "label": f"Setup {greek[idx]}: {desc}",
            "rounds": n,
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
    return setups


def _generate_coach_callouts(
    tname: str,
    mname: str,
    def_rounds: int,
    atk_rounds: int,
    utility_layers: Dict[str, List[dict]],
    defensive_setups: List[dict],
    weapon_profiles: Dict[str, Dict[str, dict]],
) -> List[dict]:
    """Generate coach-grade tactical callouts with exact k/n evidence & Wilson 95% CIs."""
    callouts: List[dict] = []

    # 1. Top Defense Placeable Sentinel signature
    for u in utility_layers["defender"]:
        if u["category"] == "placeable" and u["clusters"]:
            top = u["clusters"][0]
            if top["roundsUsed"] >= 3 and top["rate"] >= 0.15:
                callouts.append({
                    "id": f"placeable-{u['ability']}",
                    "tag": "SENTINEL PLACEABLE",
                    "severity": "high" if top["rate"] >= 0.35 else "medium",
                    "headline": f"{u['agent']} {u['displayName']} anchored at {top['zone']} ({round(top['rate']*100)}%)",
                    "evidence": f"{top['roundsUsed']}/{top['totalRounds']} defense rounds · 95% CI [{round(top['ci'][0]*100)}%–{round(top['ci'][1]*100)}%] · Pre-round share {round(top['preRoundShare']*100)}%",
                    "counter": f"Bring shock/molly/drone to clear {top['zone']} {u['displayName']} before execute, or fake {top['zone']} to pull anchor.",
                    "replayId": top.get("replayId"),
                    "focus": {"layer": "placeable", "ability": u["ability"], "side": "defender"},
                })
                if len(callouts) >= 2:
                    break

    # 2. Primary Defensive Setup Archetype
    if defensive_setups:
        top_s = defensive_setups[0]
        callouts.append({
            "id": top_s["id"],
            "tag": "DEFENSIVE ARCHETYPE",
            "severity": "high",
            "headline": f"Primary look: {top_s['label']} ({round(top_s['frequency']*100)}%)",
            "evidence": f"{top_s['rounds']}/{top_s['totalDefRounds']} defense rounds · Def Win Rate {round(top_s['defWinRate']*100)}% (CI {round(top_s['defWinCI'][0]*100)}%–{round(top_s['defWinCI'][1]*100)}%)",
            "counter": top_s["counterStrat"],
            "replayId": top_s.get("replayId"),
            "focus": {"layer": "setups", "setupId": top_s["id"], "side": "defender"},
        })

    # 3. 4D Operator Timing & Economy Profile
    op_def = weapon_profiles["defender"].get("operator")
    if op_def and op_def["buyRounds"] >= 2:
        primary = op_def["holders"][0] if op_def["holders"] else None
        top_z = op_def["zoneTiming"][0] if op_def["zoneTiming"] else None
        early_pct = round(primary["aggressiveEarlyPct"] * 100) if primary else 0
        style = "Aggressive Early Peek (0–20s)" if early_pct >= 50 else "Disciplined Mid/Late Hold (20s+)"
        z_txt = f" primarily around {top_z['zone']} ({top_z['0-20s']} early / {top_z['20-40s']} mid / {top_z['40s+']} late)" if top_z else ""
        callouts.append({
            "id": "operator-def",
            "tag": "4D OPERATOR PROFILE",
            "severity": "high" if op_def["buyRate"] >= 0.15 else "medium",
            "headline": f"Defense Operator: {primary['player'] if primary else tname} — {style}",
            "evidence": (
                f"Bought in {op_def['buyRounds']}/{op_def['totalRounds']} def rounds ({round(op_def['buyRate']*100)}%) · "
                f"Win Rate {round(op_def['winRateWith']*100)}% with Op vs {round(op_def['winRateWithout']*100)}% without · "
                f"{op_def['transferCount']} mid-round transfers"
            ),
            "counter": (
                f"Op engages {early_pct}% in 0–20s{z_txt}. "
                + ("Throw early recon/flash 0–10s to force reposition off first-contact angle." if early_pct >= 50 else "Deny late-round sightlines with smoke walls; punish slow rotation.")
            ),
            "replayId": op_def["sightlines"][0].get("replayId") if op_def["sightlines"] else None,
            "focus": {"layer": "operator", "weapon": "operator", "side": "defender"},
        })

    # 4. Odin / Heavy Spam Profile if present
    odin_def = weapon_profiles["defender"].get("odin")
    if odin_def and odin_def["buyRounds"] >= 2:
        primary = odin_def["holders"][0] if odin_def["holders"] else None
        callouts.append({
            "id": "odin-def",
            "tag": "ODIN WALLBANG PROFILE",
            "severity": "medium",
            "headline": f"Odin Anchor Detected: {primary['player'] if primary else tname} ({odin_def['buyRounds']}/{odin_def['totalRounds']} rds)",
            "evidence": f"Defense Odin win rate {round(odin_def['winRateWith']*100)}% vs {round(odin_def['winRateWithout']*100)}% baseline",
            "counter": "Avoid dry-walking spam walls; displace Odin anchor with molly/nade or double-swing off flash.",
            "replayId": odin_def["sightlines"][0].get("replayId") if odin_def["sightlines"] else None,
            "focus": {"layer": "operator", "weapon": "odin", "side": "defender"},
        })

    # 5. Attack Signature Recon / Damage-Calibrated Utility
    for u in utility_layers["attacker"]:
        if u["category"] in ("recon", "molly_damage") and u["clusters"]:
            top = u["clusters"][0]
            if top["roundsUsed"] >= 3:
                mae_txt = f" · Holdout MAE {u['damageCalibratedMaeM']}m" if u.get("damageCalibratedMaeM") else " · Observed cast origin + aim vector"
                callouts.append({
                    "id": f"atk-{u['ability']}",
                    "tag": "ATTACK UTILITY TENDENCY",
                    "severity": "medium",
                    "headline": f"Attack {u['agent']} {u['displayName']} targets {top['zone']} ({round(top['rate']*100)}%)",
                    "evidence": f"{top['roundsUsed']}/{top['totalRounds']} attack rounds{mae_txt}",
                    "counter": f"Pre-aim breakable {u['displayName']} or play anti-flash off-angle away from {top['zone']} default lineups.",
                    "replayId": top.get("replayId"),
                    "focus": {"layer": "utility", "ability": u["ability"], "side": "attacker"},
                })
                break

    return callouts[:6]


def main() -> None:
    parser = argparse.ArgumentParser(description="VectorScout GRID VALORANT ETL")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(os.environ.get("STL_DATA_DIR", r"D:\grid-starter-data")),
        help="Path to cloned stl-hackathon-2026-grid-starter repository",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "web" / "public" / "data",
        help="Output directory for aggregated JSON files",
    )
    parser.add_argument("--limit", type=int, default=None, help="Optional series limit for quick smoke test")
    parser.add_argument("--max-teams", type=int, default=42, help="Number of teams to emit full dossiers for")
    args = parser.parse_args()
    run_etl(args.data_dir, args.out_dir, limit=args.limit, max_teams=args.max_teams)


if __name__ == "__main__":
    main()
