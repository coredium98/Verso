"""The photos of the exam: downloads them, then puts them where Verso reads them, one folder for each person.

python3 photos.py download      python3 photos.py libraries"""

import json
import os
import shutil
import sys

import downloader
from place import WORK

HOME = WORK + "study9/"


def other_studies():
    """Titles of the photos that taught something, or that an earlier exam opened."""
    out = set()
    for name in ("people-frozen", "training", "children"):
        out |= {
            p["title"] for l in open(f"{WORK}study8/{name}.jsonl") for p in json.loads(l)["photos"]
        }
    for part in ("training", "validation", "exam"):
        out |= {p["title"] for p in json.load(open(f"{WORK}study8/core/{part}.json")).values()}
    return out


def photos():
    """A photo listed for two people, or seen in another study, is left out."""
    people = [json.loads(l) for l in open(HOME + "people.jsonl")]
    times, before = {}, other_studies()
    for d in people:
        for p in d["photos"]:
            times[p["title"]] = times.get(p["title"], 0) + 1
    out, dropped = [], 0
    for n, d in enumerate(people):
        for k, p in enumerate(d["photos"]):
            if times[p["title"]] > 1 or p["title"] in before:
                dropped += 1
                continue
            out.append(dict(p, path=f"{HOME}photos/{n:03d}_{k:02d}.jpg", id=n, birth=d["birth"]))
    print(
        len(people),
        "people,",
        len(out),
        "photos,",
        dropped,
        "left out: listed twice or already seen",
        flush=True,
    )
    return out


if __name__ == "__main__":
    if not os.path.exists(HOME + "FROZEN"):
        sys.exit("The exam stays closed until everything is frozen.")
    if sys.argv[1] == "download":
        os.makedirs(HOME + "photos", exist_ok=True)
        print("FINISHED, missing", downloader.all_of([(p["url"], p["path"]) for p in photos()]))
    else:
        listed = {}
        os.makedirs(HOME + "exam/people", exist_ok=True)
        for p in photos():
            if not os.path.exists(p["path"]):
                continue
            json.dump(
                dict(id=p["id"], birth=p["birth"]), open(f"{HOME}exam/people/{p['id']}.json", "w")
            )
            place = f"{HOME}exam/photos/{p['id']:04d}/{p['year']}_{len(listed):05d}.jpg"
            os.makedirs(os.path.dirname(place), exist_ok=True)
            shutil.copyfile(p["path"], place)
            listed[place] = {k: p[k] for k in ("id", "birth", "year", "title")}
        json.dump(listed, open(HOME + "exam/listed.json", "w"))
        print("FINISHED", len({p["id"] for p in listed.values()}), "people", len(listed), "photos")
