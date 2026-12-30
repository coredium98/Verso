"""Rebuilds the lists that the scripts read, from the photos.csv of each study.

python3 research/shared/lists.py    (with VERSO_STUDY set)
"""

import csv
import hashlib
import json
import os
import urllib.parse

from place import WORK

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def address(title, width):
    """Address of the reduced image. Wikimedia Commons builds it from the title."""
    name = title.removeprefix("File:").replace(" ", "_")
    key = hashlib.md5(name.encode()).hexdigest()
    quoted = urllib.parse.quote(name, safe=":*;")
    return (
        "https://thumb.wikimedia.org/wikipedia/commons/thumb/"
        f"{key[0]}/{key[:2]}/{quoted}/{width}px-{quoted}"
    )


def collections(study, folder_of):
    people = {}
    with open(f"{HERE}/{study}/photos.csv", newline="") as source:
        for row in csv.DictReader(source):
            key = row["part"], row["photographer"]
            person = people.setdefault(
                key, dict(id=int(row["photographer"]), part=row["part"], events=[], alone=[])
            )
            photo = dict(
                at=row["taken_at"],
                title=row["commons_title"],
                licence=row["licence"],
                url=address(row["commons_title"], 1280),
                gps=None,
            )
            if row["kind"] == "alone":
                person["alone"].append(photo)
            elif row["photo"] == "0":
                person["events"].append([photo])
            else:
                person["events"][-1].append(photo)
    for person in people.values():
        folder = WORK + folder_of(person["part"])
        os.makedirs(folder, exist_ok=True)
        with open(f"{folder}/{person['id']:02d}.json", "w") as target:
            json.dump(person, target)
    print(study, len(people), "photographers")


if __name__ == "__main__":
    collections("1-same-event-refused", lambda part: "study/people")
    collections(
        "3-same-event", lambda part: "study2/people_extra" if part == "people" else "study2/people"
    )
