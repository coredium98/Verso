"""First trial, on the 87 adults of study 7: does a print know the age? Nothing is downloaded.

People are kept apart in 5 groups. A straight line from the print to the age, nothing else."""

import os
import sys

import numpy as np
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold

from faces import HOME, gather
from models import Finder, Image, Pictures, unit, shared

HERE = os.environ["VERSO_STUDY"] + "/study8/"
WIDE = 2.2


def around(picture, box, scale):
    """A square around the face, with the hair when `scale` is large."""
    x, y, side = box[0] + box[2] / 2, box[1] + box[3] / 2, max(box[2:4]) * scale / 2
    return picture.crop([int(v) for v in (x - side, y - side, x + side, y + side)])


def load():
    where = HERE + "first.npz"
    if not os.path.exists(where):
        kept, V = [], {}
        for part in ("train", "exam"):
            k, v, _ = gather(part)
            for p in k:
                p["who"] = f"{part}{p['who']}"
            kept += k
            for name, x in v.items():
                V.setdefault(name, []).append(x)
        V = {name: np.concatenate(x) for name, x in V.items()}
        finder, reader = Finder(), Pictures()
        near, wide = [], []
        for p in kept:
            picture = Image.open(p["path"]).convert("RGB")
            boxes, _, _ = finder.find(picture)
            box = max(boxes, key=lambda b: b[2] * b[3])
            crops = [Pictures.prepare(around(picture, box, s)) for s in (1.2, WIDE)]
            whole, _ = reader.read(crops)
            near.append(whole[0])
            wide.append(whole[1])
        import json, glob

        birth = {}
        for f in glob.glob(HOME + "people/*.json"):
            d = json.load(open(f))
            birth[f"{d['part']}{d['id']}"] = d["birth"]
        np.savez(where, who=[p["who"] for p in kept], gray=[p["gray"] for p in kept],
                 year=[p["year"] for p in kept], age=[p["year"] - birth[p["who"]] for p in kept],
                 arcface=V["Mac today"], vision=V["Mac without ArcFace"], auraface=V["Candidate"],
                 siglip_near=unit(np.array(near)), siglip_wide=unit(np.array(wide)))  # fmt: skip
    return np.load(where)


def guess(x, age, who, alphas=(0.01, 0.1, 1, 10)):
    """The strength is chosen inside each group of training people."""
    out = np.zeros(len(age))
    for a, b in GroupKFold(5).split(x, age, who):
        m, s = x[a].mean(0), x[a].std() + 1e-9
        inner = list(GroupKFold(4).split(a, age[a], who[a]))
        z = (x - m) / s
        cost = [
            np.mean(
                [
                    np.abs(
                        Ridge(al * 100).fit(z[a][i], age[a][i]).predict(z[a][j]) - age[a][j]
                    ).mean()
                    for i, j in inner
                ]
            )
            for al in alphas
        ]
        out[b] = Ridge(alphas[int(np.argmin(cost))] * 100).fit(z[a], age[a]).predict(z[b])
    return out


if __name__ == "__main__":
    d = load()
    age, who = d["age"].astype(float), d["who"]
    print(len(age), "faces,", len(set(who)), "people, ages", int(age.min()), "to", int(age.max()))
    print(
        "bands",
        {
            f"{a}-{b-1}": int(((age >= a) & (age < b)).sum())
            for a, b in ((18, 25), (25, 35), (35, 50), (50, 65), (65, 100))
        },
    )
    rows = {k: d[k] for k in ("arcface", "auraface", "vision", "siglip_near", "siglip_wide")}
    rows["Mac: vision + arcface"] = np.c_[
        d["vision"] / d["vision"].std(), d["arcface"] / d["arcface"].std()
    ]
    rows["Windows: siglip_wide + auraface"] = np.c_[
        d["siglip_wide"] / d["siglip_wide"].std(), d["auraface"] / d["auraface"].std()
    ]
    rows["always the usual age"] = np.zeros((len(age), 1))
    rng = np.random.default_rng(0)
    names = np.unique(who)
    for name, x in rows.items():
        e = np.abs(guess(x, age, who) - age)
        per = [e[who == n] for n in names]
        draws = [
            np.median(np.concatenate([per[i] for i in rng.integers(0, len(per), len(per))]))
            for _ in range(1000)
        ]
        lo, hi = np.percentile(draws, [2.5, 97.5])
        bands = " ".join(
            f"{np.median(e[(age >= a) & (age < b)]):4.1f}"
            for a, b in ((18, 25), (25, 35), (35, 50), (50, 65), (65, 100))
        )
        print(
            f"{name:34s} median {np.median(e):4.1f} ({lo:.1f} to {hi:.1f})  mean {e.mean():4.1f}  80 % within {np.percentile(e, 80):4.1f}  | by age {bands}"
        )
    who2 = rng.permutation(names)
    shuffled = rng.permutation(age)
    print(
        "shuffled ages",
        round(float(np.median(np.abs(guess(rows["siglip_wide"], shuffled, who) - shuffled))), 1),
    )
