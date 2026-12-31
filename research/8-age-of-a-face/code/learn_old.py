"""The same judgement as learn.py, once the old photos have joined training (entry 7 of the amendments).

python3 learn_old.py <siglip|vision> <strength> <sources, such as adults+old+fairface> [weight of the known people]

Everyone whose age is known is judged, always by a model that never saw the person."""

import sys

import numpy as np

from age import *
from learn import BANDS, HOME, flat, groups


def load(model):
    a, o, f = (np.load(f"{HOME}cut/{n}.npz") for n in ("adults", "training-train", "fairface"))
    if model == "siglip":
        parts = [np.load(f"{HOME}fairface/siglip-{k}.npz") for k in range(3)]
        far = np.concatenate([p["x"] for p in parts])[
            np.argsort(np.concatenate([p["row"] for p in parts]))
        ]
        own = np.concatenate([a["siglip_near"], o["siglip_near"]])
    else:
        far = flat(HOME + "cut/fairface.vision", len(f["row"]))
        near = flat(HOME + "cut/adults.vision", 2 * len(a["age"]))[::2]
        own = np.concatenate([near, flat(HOME + "cut/training-train.vision", len(o["year"]))])
    about = dict(age=np.r_[a["age"], o["year"] - o["birth"]], year=np.r_[a["year"], o["year"]], who=np.r_[a["who"], o["who"]],
                 source=np.r_[["adults"] * len(a["age"]), ["old"] * len(o["year"])])  # fmt: skip
    # Under 18, the face that comes back is sometimes an adult beside the child (entry 9).
    ok = about["age"] >= 18
    return {k: v[ok] for k, v in about.items()}, own[ok], far, FAIRFACE[f["age"]]


def run(about, own, far, ranges, strength, sources, heavy, seed=0):
    age, fold, out = about["age"], groups(about["who"], seed), np.zeros((len(own), 101))
    for k in range(5):
        t = (fold != k) & np.isin(about["source"], sources)
        X, L, W = [own[t]], [labels(age[t] - 1, age[t])], [np.full(t.sum(), heavy)]
        if "fairface" in sources:
            X, L, W = X + [far], L + [labels(*ranges.T)], W + [np.ones(len(far))]
        m = Age(strength).fit(
            np.concatenate(X).astype(np.float64), np.concatenate(L), np.concatenate(W)
        )
        out[fold == k] = m.likelihood(own[fold == k])
    return out


def judge(about, p):
    age, who, year = (about[k] for k in ("age", "who", "year"))
    g, s, r = middle(p) + 0.5, surprise(p, age), shortest(p)
    e, right = g - age, (age >= r[:, 0]) & (age - 1 <= r[:, 1])
    inside = [(age >= l) & (age < h) for l, h in BANDS]
    i, j = np.triu_indices(len(age), 1)
    k = (who[i] == who[j]) & (np.abs(age[i] - age[j]) >= 10)
    slope = (g[j[k]] - g[i[k]]) / (age[j[k]] - age[i[k]]) * 10
    even = lambda f: np.mean([f(b) for b in inside])
    young = age < 40
    return (f"surprise {even(lambda b: s[b].mean()):.3f}  error {even(lambda b: np.median(np.abs(e[b]))):.1f} ("
            + " ".join(f"{np.median(e[b]):+.0f}" for b in inside)
            + f") | right {100*even(lambda b: right[b].mean()):.0f} %, length {even(lambda b: np.median((r[:, 1] - r[:, 0] + 1)[b])):.0f}"
            + f" | 10 years: {np.median(slope):.1f}, order {100*(slope > 0).mean():.0f} %"
            + f" | under 40, before 1990 {np.median(e[young & (year < 1990)]):+.1f} (n={int((young & (year < 1990)).sum())}, error {np.median(np.abs(e[young & (year < 1990)])):.1f}), after 2010 {np.median(e[young & (year >= 2010)]):+.1f}")  # fmt: skip


if __name__ == "__main__":
    model, strength, sources = sys.argv[1], float(sys.argv[2]), sys.argv[3].split("+")
    heavy = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
    about, own, far, ranges = load(model)
    p = run(about, own, far, ranges, strength, sources, heavy)
    np.save(f"{HOME}old-{'-'.join(sys.argv[1:])}.npy", p)
    print(" ".join(sys.argv[1:]), "\n   ", judge(about, p), flush=True)
