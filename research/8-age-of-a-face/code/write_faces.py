"""Writes the faces as small pictures, for Apple Vision, and reads the known people again with the same cut.

python3 write_faces.py fairface | adults"""

import glob
import io
import json
import os
import sys

import numpy as np
import pyarrow.parquet as pq

from faces_of import NEAR, WIDE, cut
from models import WORK, Finder, Image, Pictures, unit

HOME = WORK + "study8/"


def fairface():
    os.makedirs(HOME + "cut/fairface", exist_ok=True)
    rng, rows, listed = np.random.default_rng(8), [], []
    names = ("train-00000-of-00002-d405faba4f4b9b85", "train-00001-of-00002-dd3cb68164727418", "validation-00000-of-00001-951dbd63c8724ee1")  # fmt: skip
    for name in names:
        ages = pq.read_table(f"{HOME}fairface/{name}.parquet", columns=["age"])["age"].to_numpy()
        rows += [(name, k, a) for k, a in enumerate(ages)]
    wanted = set()
    for a in range(9):  # The same choice as read_fairface.py.
        k = [i for i, r in enumerate(rows) if r[2] == a]
        wanted |= {int(i) for i in rng.permutation(k)[:2200]}
    pictures = {
        n: pq.read_table(f"{HOME}fairface/{n}.parquet", columns=["image"])["image"] for n in names
    }
    for i in sorted(wanted):
        path = f"{HOME}cut/fairface/{i:06d}.jpg"
        listed.append(path)
        if not os.path.exists(path):
            open(path, "wb").write(pictures[rows[i][0]][rows[i][1]].as_py()["bytes"])
    open(HOME + "cut/fairface.list", "w").write("\n".join(listed))
    np.savez(
        HOME + "cut/fairface.npz", row=sorted(wanted), age=[rows[i][2] for i in sorted(wanted)]
    )
    print("fairface", len(listed))


def adults():
    """The faces kept by study 7, where both finders agree on one face."""
    from faces import gather

    os.makedirs(HOME + "cut/adults", exist_ok=True)
    birth = {}
    for f in glob.glob(WORK + "study7/faces/people/*.json"):
        d = json.load(open(f))
        birth[f"{d['part']}{d['id']}"] = d["birth"]
    finder, reader, near, wide, listed, about = Finder(), Pictures(), [], [], [], []
    for part in ("train", "exam"):
        for p, print_ in zip(
            *(lambda k, v, _: (k, np.c_[v["Mac today"], v["Candidate"]]))(*gather(part))
        ):
            picture = Image.open(p["path"]).convert("RGB")
            box = max(finder.find(picture)[0], key=lambda b: b[2] * b[3])
            for scale, out, end in ((NEAR, near, "near"), (WIDE, wide, "wide")):
                face = cut(picture, box, scale)
                out.append(reader.read([Pictures.prepare(face)])[0][0])
                path = f"{HOME}cut/adults/{len(about):05d}-{end}.jpg"
                face.save(path, quality=92)
                listed.append(path)
            who = f"{part}{p['who']}"
            about.append((who, p["year"] - birth[who], p["year"], bool(p["gray"]), print_))
    open(HOME + "cut/adults.list", "w").write("\n".join(sorted(listed)))
    np.savez(HOME + "cut/adults.npz", who=[a[0] for a in about], age=[a[1] for a in about], year=[a[2] for a in about],
             gray=[a[3] for a in about], arcface=np.array([a[4][:512] for a in about]), auraface=np.array([a[4][512:] for a in about]),
             siglip_near=unit(np.array(near)), siglip_wide=unit(np.array(wide)))  # fmt: skip
    print("adults", len(about))


{"fairface": fairface, "adults": adults}[sys.argv[1]]()
