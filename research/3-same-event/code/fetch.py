"""Downloads the photos, one at a time.

python3 fetch.py                       training only
python3 fetch.py validation test       the parts that stay closed until the model is frozen
"""

import glob
import json
import os
import sys

import downloader
from place import WORK

HERE = WORK + "study2/"


def lists(part):
    if part == "dev":
        return sorted(glob.glob(WORK + "study/people/*.json"))
    folder = "people_extra" if part == "people" else "people"
    files = sorted(glob.glob(f"{HERE}{folder}/*.json"))
    return [f for f in files if json.load(open(f))["part"] == part]


for part in sys.argv[1:] or ("dev", "train", "people"):
    for f in lists(part):
        person = json.load(open(f))
        folder = f"{HERE}photos/{part}/{person['id']:02d}"
        os.makedirs(folder, exist_ok=True)
        groups = person["events"] + [[p] for p in person["alone"]]
        photos = [
            (p["url"], f"{folder}/{m:02d}_{k:02d}.jpg")
            for m, group in enumerate(groups)
            for k, p in enumerate(group)
        ]
        missing = downloader.all_of(photos)
        open(folder + ".done", "w").close()
        print(part, f"{person['id']:02d}", len(photos), "photos, missing", missing, flush=True)
