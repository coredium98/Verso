"""One photo at a time. Training and validation first, then the test photos."""

from place import WORK
import json, subprocess, os, time, sys, glob

os.chdir(WORK + "study")
import downloader as D

bad = 0
seen = set()
while True:
    end = os.path.exists("people.done")
    todo = [json.load(open(f)) for f in sorted(glob.glob("people/*.json")) if f not in seen]
    todo = [d for d in todo if d["part"] == "test"]
    todo.sort(key=lambda d: (d["part"] == "test", d["id"]))
    if not todo:
        if end:
            break
        time.sleep(10)
        continue
    d = todo[0]
    if d["part"] == "test" and not end:
        time.sleep(10)
        continue
    folder = f"photos/{d['part']}/{d['id']:02d}"
    os.makedirs(folder, exist_ok=True)
    left = [
        (p["url"], f"{folder}/{m:02d}_{k:02d}.jpg")
        for m, e in enumerate(d["events"] + [[p] for p in d["alone"]])
        for k, p in enumerate(e)
    ]
    bad += D.all_of(left)
    seen.add(f"people/{d['id']:02d}.json")
    print(d["part"], d["id"], "total", D.got, "missing", bad, flush=True)
print("FINISHED", D.got, "missing", bad, flush=True)
