import csv
import json
from collections import Counter
from pathlib import Path
import zstandard as zstd

DATA = Path(r"D:\grid-starter-data")

print("=== META CSV HEADERS ===")
for p in sorted((DATA / "meta").glob("*.csv")):
    with p.open(encoding="utf-8") as f:
        r = csv.reader(f)
        hdr = next(r)
        rows = [next(r, None) for _ in range(2)]
    print(f"{p.name}: {hdr} | sample={rows[0]}")

print("\n=== VAL SERIES CSV (Cloud9 sample) ===")
c9_series = []
with (DATA / "val" / "series.csv").open(encoding="utf-8") as f:
    r = csv.DictReader(f)
    print("val/series.csv cols:", r.fieldnames)
    for row in r:
        vals = " ".join(row.values())
        if "Cloud9" in vals:
            c9_series.append(row)
print(f"Cloud9 series count in val/series.csv: {len(c9_series)}")
for row in c9_series[:5]:
    print(" ", row)

# Pick first Cloud9 series with a supplement file
sid = None
for row in c9_series:
    cand = row.get("series_id") or row.get("id") or list(row.values())[0]
    if (DATA / "val" / f"events_{cand}_grid.jsonl.zst").exists() and (DATA / "val-ability-supplements" / f"{cand}.jsonl.zst").exists():
        sid = cand
        break
print(f"\n=== INSPECTING SERIES {sid} ===")

# Inspect supplement
sup_path = DATA / "val-ability-supplements" / f"{sid}.jsonl.zst"
dctx = zstd.ZstdDecompressor()
sup_samples = []
sup_abilities = Counter()
with sup_path.open("rb") as fh, dctx.stream_reader(fh) as reader:
    buf = b""
    while True:
        chunk = reader.read(1 << 18)
        if not chunk:
            break
        buf += chunk
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            if not line.strip():
                continue
            obj = json.loads(line)
            if len(sup_samples) < 4:
                sup_samples.append(obj)
            ab = obj.get("ability_id") or obj.get("ability") or obj.get("abilityName") or str(list(obj.keys()))
            sup_abilities[str(ab)] += 1
print(f"Supplement total records: {sum(sup_abilities.values())}")
print("Supplement top abilities:", sup_abilities.most_common(12))
print("Supplement sample[0]:", json.dumps(sup_samples[0], ensure_ascii=False))
if len(sup_samples) > 1:
    print("Supplement sample[1]:", json.dumps(sup_samples[1], ensure_ascii=False))

# Inspect main GRID event stream
ev_path = DATA / "val" / f"events_{sid}_grid.jsonl.zst"
ev_types = Counter()
sample_by_type = {}
wanted = {"player-used-ability", "player-killed-player", "player-damaged-player", "player-purchased-item", "player-dropped-item", "player-pickedUp-item", "game-started-round", "team-won-round", "series-started-game"}
with ev_path.open("rb") as fh, dctx.stream_reader(fh) as reader:
    buf = b""
    lines_seen = 0
    while True:
        chunk = reader.read(1 << 20)
        if not chunk:
            break
        buf += chunk
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            if not line.strip():
                continue
            lines_seen += 1
            batch = json.loads(line)
            for ev in batch.get("events", []):
                t = ev.get("type", "")
                ev_types[t] += 1
                if t in wanted and t not in sample_by_type:
                    # strip massive seriesState for readable print
                    slim = {k: v for k, v in ev.items() if k != "seriesState"}
                    ss = ev.get("seriesState") or {}
                    slim["_ss_keys"] = list(ss.keys())[:8]
                    if ss.get("games"):
                        g0 = ss["games"][-1]
                        slim["_game_keys"] = list(g0.keys())[:12]
                        slim["_map"] = g0.get("map")
                        slim["_clock"] = g0.get("clock")
                        if g0.get("teams") and g0["teams"][0].get("players"):
                            p0 = g0["teams"][0]["players"][0]
                            slim["_player_keys"] = list(p0.keys())
                            slim["_player_pos"] = p0.get("position")
                            slim["_player_inv"] = p0.get("inventory")
                    sample_by_type[t] = slim
print(f"\nMain GRID batches: {lines_seen} | Top 25 event types:")
for t, c in ev_types.most_common(25):
    print(f"  {t}: {c}")
for t in sorted(sample_by_type):
    print(f"\n--- SAMPLE {t} ---")
    print(json.dumps(sample_by_type[t], ensure_ascii=False)[:900])
