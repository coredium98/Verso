"""Windows read the colors of the clothes at the wrong place. What does it change for the groups of an event?

They only count in a folder where most photos have a date: 60 % here. 10 photographers of the training of study 6."""

import datetime
import glob
import os
import pickle
import random
import subprocess

from core import *


def groups(core, index_name, collections):
    cases = [dict(index=f"{WORK}study6/index/{c['place']}/{index_name}/verso-index.sqlite", album=f"{WORK}study6/index/{c['place']}/Album", photos=c["photos"]) for c in collections]  # fmt: skip
    a, b = STUDY9 + f"clothes-{core}.json", STUDY9 + f"clothes-{core}-out.json"
    json.dump(cases, open(a, "w"))
    built = [f for f in glob.glob(f"{WORK}cores/{TARGETS[core]}/release/deps/groups_dated-*") if "." not in os.path.basename(f)]  # fmt: skip
    subprocess.run([max(built, key=os.path.getmtime)], env={**os.environ, "CASES": a, "OUT": b}, check=True, capture_output=True)  # fmt: skip
    return json.load(open(b))


collections = []
for l in pickle.load(open(WORK + "study2/g81.pkl", "rb")):
    part, number = l["files"][0].split("/")[-3:-1]
    if not os.path.exists(f"{WORK}study6/index/{part}-{number}/W-next"):
        continue
    names = sorted(glob.glob(f"{WORK}study2/photos/{part}/{number}/*.jpg"))
    place = {os.path.basename(f): f"{k + 1:05d}.jpg" for k, f in enumerate(names)}
    for draw in range(3):
        at = sorted(range(len(l["day"])), key=lambda i: (l["day"][i], l["files"][i]))
        dated = set(random.Random(f"{number}|{draw}").sample(at, round(0.6 * len(at))))
        day = lambda i: f"{datetime.date.fromordinal(int(l['day'][i])):%Y:%m:%d} 10:00:00"
        photos = [dict(file=place[os.path.basename(l["files"][i])], date=day(i) if i in dated else None) for i in at]  # fmt: skip
        collections.append(dict(place=f"{part}-{number}", photos=photos, day=[l["day"][i] for i in at], dated=[i in dated for i in at]))  # fmt: skip
for core, name in (("v137", "W-v137"), ("next", "W-next")):
    found = right = wrong = 0
    for c, of in zip(collections, groups(core, name, collections)):
        pairs = {(a, b) for g in of for a in g for b in g if a < b and not (c["dated"][a] and c["dated"][b])}  # fmt: skip
        n = len(c["day"])
        true = {(a, b) for a in range(n) for b in range(a + 1, n) if c["day"][a] == c["day"][b] and not (c["dated"][a] and c["dated"][b])}  # fmt: skip
        found, right, wrong = (
            found + len(true),
            right + len(pairs & true),
            wrong + len(pairs - true),
        )
    print(f"{core}: {right} of {found} links found ({100 * right / found:.1f} %), {wrong} wrong ({100 * wrong / max(1, right + wrong):.1f} %)")  # fmt: skip
