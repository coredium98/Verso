"""Puts the photos of a part where Verso can read them, one folder for each person.

python3 libraries.py <training|validation|exam>      then libraries.sh reads them, Mac then Windows"""

import json
import os
import shutil
import sys

from fetch import HOME, photos

CORE = HOME + "core/"


def everyone(part):
    if part == "exam" and not os.path.exists(HOME + "FROZEN"):
        sys.exit("The exam stays closed until the model is frozen.")
    if part != "training":
        return photos("people-frozen", part)
    out = photos("training")
    seven = HOME + "../study7/faces/"
    for name in sorted(os.listdir(seven + "people")):
        d = json.load(open(seven + "people/" + name))
        for k, p in enumerate(d["photos"]):
            path = f"{seven}photos/{d['part']}/{d['id']:03d}_{k:02d}.jpg"
            out.append(
                dict(p, path=path, who=f"{d['part']}{d['id']}", birth=d["birth"], kind=d["kind"])
            )
    return out


if __name__ == "__main__":
    part = sys.argv[1]
    os.makedirs(CORE + "people", exist_ok=True)
    who, listed = {}, {}
    start = dict(training=0, validation=1000, exam=2000)[part]
    for p in everyone(part):
        if not os.path.exists(p["path"]):
            continue
        n = who.setdefault(p["who"], start + len(who))
        json.dump(dict(id=n, birth=p["birth"]), open(f"{CORE}people/{n}.json", "w"))
        place = f"{CORE}photos/{part}/{n:04d}/{p['year']}_{len(listed):05d}.jpg"
        os.makedirs(os.path.dirname(place), exist_ok=True)
        shutil.copyfile(p["path"], place)
        listed[place] = dict(
            who=p["who"], id=n, birth=p["birth"], year=p["year"], title=p["title"], kind=p["kind"]
        )
    json.dump(listed, open(f"{CORE}{part}.json", "w"))
    print("FINISHED", part, len(who), "people", len(listed), "photos")
