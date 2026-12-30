"""One photo at a time: training and validation first, the test people last."""

from place import WORK
import json, subprocess, os, time, sys, glob

os.chdir(WORK + "faces")
import downloader as D

bad = 0
seen = set()
while True:
    end = os.path.exists("people.done")
    todo = [json.load(open(f)) for f in sorted(glob.glob("people/*.json")) if f not in seen]
    todo.sort(key=lambda d: (d["part"] == "test", d["id"]))
    if not todo and end:
        break
    if not todo or (todo[0]["part"] == "test" and not end):
        time.sleep(10)
        continue
    d = todo[0]
    folder = f"photos/{d['part']}/{d['id']:02d}"
    os.makedirs(folder, exist_ok=True)
    left = [(p["url"], f"{folder}/{p['year']}.jpg") for p in d["photos"] if "thumb." in p["url"]]
    bad += D.all_of(left)
    seen.add(f"people/{d['id']:02d}.json")
    print(d["part"], d["id"], "total", D.got, "missing", bad, flush=True)
print("FINISHED", D.got, "missing", bad, flush=True)
