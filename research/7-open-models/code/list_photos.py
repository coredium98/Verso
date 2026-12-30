"""The list of the photos of the two exams and of the training faces, without any picture."""

import csv
import json
import os

from place import WORK

HOME = WORK + "study7/"
COLUMNS = (
    "role",
    "part",
    "person",
    "kind",
    "event",
    "photo",
    "taken_at",
    "commons_title",
    "licence",
)
read = lambda folder: [
    json.load(open(folder + f)) for f in sorted(os.listdir(folder)) if f.endswith(".json")
]
with open(os.path.dirname(os.path.abspath(__file__)) + "/../photos.csv", "w", newline="") as f:
    w = csv.writer(f, lineterminator="\n")
    w.writerow(COLUMNS)
    for d in read(HOME + "people/"):
        groups = [("event", e) for e in d["events"]] + [("alone", [p]) for p in d["alone"]]
        for m, (kind, photos) in enumerate(groups):
            for k, p in enumerate(photos):
                w.writerow(
                    ("events", "exam", d["id"], kind, m, k, p["at"], p["title"], p["licence"])
                )
    for d in read(HOME + "faces/people/"):
        for k, p in enumerate(d["photos"]):
            w.writerow(
                ("faces", d["part"], d["id"], d["kind"], "", k, p["year"], p["title"], p["licence"])
            )
