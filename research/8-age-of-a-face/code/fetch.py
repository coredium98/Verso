"""Downloads the photos, one at a time. Those of the exam are not opened by anything before the end.

python3 fetch.py <people-frozen|training|children> [part]"""

import json
import os
import sys

import downloader
from place import WORK

HOME = WORK + "study8/"


def photos(name, part=None):
    """Photo by photo: path, person, year of birth, year of the photo."""
    out = []
    for n, d in enumerate(json.loads(l) for l in open(f"{HOME}{name}.jsonl")):
        if part in (None, d["part"]):
            for k, p in enumerate(d["photos"]):
                path = f"{HOME}photos/{name}/{d['part']}/{n:03d}_{k:02d}.jpg"
                out.append(dict(p, path=path, who=f"{name}{n}", birth=d["birth"], kind=d["kind"]))
    return out


if __name__ == "__main__":
    x = photos(*sys.argv[1:])
    for p in x:
        os.makedirs(os.path.dirname(p["path"]), exist_ok=True)
    print(
        "FINISHED",
        sys.argv[1:],
        len(x),
        "photos, missing",
        downloader.all_of([(p["url"], p["path"]) for p in x]),
    )
