"""Finds the face of each known person, cuts it and reads it.

python3 read_known.py <people-frozen|training|children> <part>     then vision_print reads cut/<name>-<part>.list

The person is the face that comes back from one photo to another (entry 8 of the amendments). It
counts from a likeness of 0.15 when it is alone, and of 0.35 when there are others."""

import os
import sys

import numpy as np

from faces_of import cut
from fetch import HOME, photos
from models import Faces, Finder, Image, Pictures, straighten, unit

name, part = sys.argv[1:3]
if part == "exam" and not os.path.exists(HOME + "FROZEN"):
    sys.exit("The exam stays closed until the model is frozen.")
tag = f"{name}-{part}"
os.makedirs(f"{HOME}cut/{tag}", exist_ok=True)
finder, print_of, reader = Finder(), Faces(), Pictures()
seen, lost = {}, dict(missing=0, no_face=0, several=0, other=0)
for p in photos(name, part):
    if not os.path.exists(p["path"]):
        lost["missing"] += 1
        continue
    picture = Image.open(p["path"]).convert("RGB")
    boxes, points, _ = finder.find(picture)
    big = np.flatnonzero(boxes[:, 2:].min(1) >= 40) if len(boxes) else []
    if not len(big):
        lost["no_face"] += 1
        continue
    big = sorted(big, key=lambda k: -boxes[k, 2])[:12]
    prints = unit(print_of.read([straighten(picture, points[k]) for k in big]))
    seen.setdefault(p["who"], []).append(
        dict(p, prints=prints, faces=[cut(picture, boxes[k]) for k in big])
    )


def person_in(photos):
    """The face that comes back, as in study 2: its place in each photo, and its best likeness."""
    E = [p["prints"] for p in photos]
    n = len(E)
    if n < 2:
        return [(0, 1.0 if len(E[0]) == 1 else -1.0)] * n
    _, i, k = max(
        (np.mean([(E[j] @ e).max() for j in range(n) if j != i]), i, k)
        for i in range(n)
        for k, e in enumerate(E[i])
    )
    chosen = [int((E[j] @ E[i][k]).argmax()) for j in range(n)]
    chosen[i] = k
    for _ in range(5):
        G = np.stack([E[j][c] for j, c in enumerate(chosen)])
        new = [
            int(np.sort(E[j] @ np.delete(G, j, 0).T, 1)[:, -3:].mean(1).argmax()) for j in range(n)
        ]
        if new == chosen:
            break
        chosen = new
    G = np.stack([E[j][c] for j, c in enumerate(chosen)])
    alike = G @ G.T
    np.fill_diagonal(alike, -1)
    return [(c, float(alike[j].max())) for j, c in enumerate(chosen)]


kept, near = [], []
for own in seen.values():
    for p, (k, best) in zip(own, person_in(own)):
        # A child often has a single photo: the name on the page is trusted when the face is alone.
        if best < (0.15 if len(p["faces"]) == 1 else 0.35) and not (
            name == "children" and len(p["faces"]) == 1
        ):
            lost["several" if len(p["faces"]) > 1 else "other"] += 1
            continue
        x = np.asarray(p["faces"][k], np.float32)
        x = x - x.mean((0, 1))
        near.append(p["faces"][k])
        kept.append(
            dict(
                p,
                print=p["prints"][k],
                gray=float(np.abs(x - x.mean(-1, keepdims=True)).mean()) < 3,
            )
        )
F, good, who = (
    np.array([p["print"] for p in kept]),
    np.arange(len(kept)),
    np.array([p["who"] for p in kept]),
)
whole = np.concatenate(
    [
        reader.read([Pictures.prepare(near[i]) for i in good[k : k + 8]])[0]
        for k in range(0, len(good), 8)
    ]
)
listed = []
for n, i in enumerate(good):
    listed.append(f"{HOME}cut/{tag}/{n:05d}.jpg")
    near[i].save(listed[-1], quality=92)
open(f"{HOME}cut/{tag}.list", "w").write("\n".join(listed))
np.savez(f"{HOME}cut/{tag}.npz", siglip_near=unit(whole), face=F[good], **{k: [kept[i][k] for i in good] for k in ("who", "birth", "year", "gray", "kind", "title")})  # fmt: skip
print("FINISHED", tag, len(good), "faces of", len(set(who[good])), "people, left out", lost)
