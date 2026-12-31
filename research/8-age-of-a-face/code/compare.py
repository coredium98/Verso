"""Which print knows the age best, on the adults of training. Same faces, same cut, same calculation.

The people are kept apart in 5 groups. FairFace is always on the side of training.

python3 compare.py <print> [strength]     so that several can run together"""

import sys

import numpy as np
from sklearn.model_selection import GroupKFold

from age import *
from models import WORK, unit

HOME = WORK + "study8/"


def vision(name, count):
    x = np.fromfile(f"{HOME}cut/{name}.vision", np.float32)
    return x.reshape(count, -1)


def load():
    """Prints of FairFace and of the adults, by name. None when FairFace was not read with it."""
    f, a = np.load(HOME + "cut/fairface.npz"), dict(np.load(HOME + "cut/adults.npz"))
    parts = [np.load(f"{HOME}fairface/siglip-{k}.npz") for k in range(3)]
    order = np.argsort(np.concatenate([p["row"] for p in parts]))
    siglip = np.concatenate([p["x"] for p in parts])[order]
    assert (np.concatenate([p["row"] for p in parts])[order] == f["row"]).all()
    both = vision("adults", 2 * len(a["age"]))  # near, wide, near, wide...
    far = dict(siglip_near=siglip, vision_near=unit(vision("fairface", len(f["row"]))))
    own = dict(siglip_near=a["siglip_near"], siglip_wide=a["siglip_wide"], vision_near=unit(both[::2]), vision_wide=unit(both[1::2]),
               arcface=a["arcface"], auraface=a["auraface"])  # fmt: skip
    return f["age"], far, a, own


def folds(x, far, bands, a, strength, use_fairface=True, seed=0):
    """Likelihood of each age for the adults, each one read by a model that never saw the person."""
    age, who = a["age"], a["who"]
    names = np.random.default_rng(seed).permutation(np.unique(who))
    place = {n: k % 5 for k, n in enumerate(names)}
    fold = np.array([place[w] for w in who])
    out = np.zeros((len(age), 101))
    for k in range(5):
        t = fold != k
        X, L = x[t], labels(age[t] - 1, age[t])
        if use_fairface:
            X, L = np.concatenate([X, far]), np.concatenate([L, labels(*FAIRFACE[bands].T)])
        out[~t] = Age(strength).fit(X.astype(np.float64), L).likelihood(x[~t])
    return out


def report(name, p, a, best=None):
    age, e = a["age"], np.abs(middle(p) - a["age"] + 0.5)
    s = surprise(p, age)
    r = shortest(p)
    right = (age >= r[:, 0]) & (age - 1 <= r[:, 1])
    bands = " ".join(
        f"{np.median(e[(age >= lo) & (age < hi)]):4.1f}"
        for lo, hi in ((18, 25), (25, 35), (35, 50), (50, 65), (65, 100))
    )
    print(
        f"{name:40s} surprise {s.mean():.3f}  error {np.median(e):4.1f}  | {bands} | right {100*right.mean():3.0f} %, length {np.median(r[:, 1] - r[:, 0] + 1):.0f}",
        flush=True,
    )
    return s


if __name__ == "__main__":
    bands, far, a, own = load()
    name = sys.argv[1]
    for strength in map(float, sys.argv[2].split(",")):
        for use in (True, False) if name in far else (False,):
            p = folds(own[name], far.get(name), bands, a, strength, use)
            report(f"{name} {strength:g}{' + FairFace' if use else ''}", p, a)
            np.save(f"{HOME}fold-{name}-{strength:g}-{int(use)}.npy", p)
