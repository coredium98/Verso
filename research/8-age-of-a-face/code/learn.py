"""One way to learn the age, judged on the adults of training and on their changed copies.

python3 learn.py <siglip|vision> <near|wide> <strength> <sources, such as adults+fairface+aged> [weight of the adults]

FairFace only has the cut close to the face, so with `wide` it teaches the same ages from a closer cut."""

import sys

import numpy as np

from age import *
from models import WORK, unit

HOME = WORK + "study8/"
BANDS = ((18, 25), (25, 35), (35, 50), (50, 65), (65, 100))


def flat(path, count):
    return unit(np.fromfile(path, np.float32).reshape(count, -1))


class Prints:
    def __init__(self, model):
        self.a = dict(np.load(HOME + "cut/adults.npz"))
        n, f = len(self.a["age"]), np.load(HOME + "cut/fairface.npz")
        self.ranges = FAIRFACE[f["age"]]
        listed = open(HOME + "cut/changed.list").read().split("\n")
        kinds = list(
            dict.fromkeys(l.split("/")[-1].rsplit("-", 1)[0].replace("-", "_") for l in listed)
        )
        if model == "siglip":
            parts = [np.load(f"{HOME}fairface/siglip-{k}.npz") for k in range(3)]
            order = np.argsort(np.concatenate([p["row"] for p in parts]))
            self.far = {"fairface": np.concatenate([p["x"] for p in parts])[order]}
            parts = [np.load(f"{HOME}fairface/aged-{k}.npz") for k in range(3)]
            order = np.argsort(np.concatenate([p["at"] for p in parts]))
            self.far["aged"] = np.concatenate([p["x"] for p in parts])[order]
            self.own = {c: self.a[f"siglip_{c}"] for c in ("near", "wide")}
            self.changed = dict(np.load(HOME + "cut/changed.npz"))
        else:
            m = len(f["row"])
            self.far = {
                "fairface": flat(HOME + "cut/fairface.vision", m),
                "aged": flat(HOME + "cut/fairface-aged.vision", m),
            }
            both = flat(HOME + "cut/adults.vision", 2 * n)
            self.own = {"near": both[::2], "wide": both[1::2]}
            x = flat(HOME + "cut/changed.vision", len(listed)).reshape(len(kinds), n, -1)
            self.changed = dict(zip(kinds, x))


def groups(who, seed=0):
    names = np.random.default_rng(seed).permutation(np.unique(who))
    place = {n: k % 5 for k, n in enumerate(names)}
    return np.array([place[w] for w in who])


def run(P, cut, strength, sources, heavy=1.0):
    age, fold = P.a["age"], groups(P.a["who"])
    changed = {k[5:]: v for k, v in P.changed.items() if k.startswith(cut)}
    out = {k: np.zeros((len(age), 101)) for k in ("", *changed)}
    far = [P.far[s] for s in ("fairface", "aged") if s in sources]
    allowed = [labels(*P.ranges.T)] * len(far)
    for k in range(5):
        t = fold != k
        X, L, W = list(far), list(allowed), [np.ones(len(x)) for x in far]
        if "adults" in sources:
            X, L, W = (
                X + [P.own[cut][t]],
                L + [labels(age[t] - 1, age[t])],
                W + [np.full(t.sum(), heavy)],
            )
        m = Age(strength).fit(
            np.concatenate(X).astype(np.float64), np.concatenate(L), np.concatenate(W)
        )
        for name in out:
            x = P.own[cut] if name == "" else changed[name]
            out[name][~t] = m.likelihood(x[~t])
    return out


def judge(P, out):
    age, who, year = (P.a[k] for k in ("age", "who", "year"))
    g = {k: middle(p) + 0.5 for k, p in out.items()}
    s, e = surprise(out[""], age), g[""] - age
    inside = [(age >= l) & (age < h) for l, h in BANDS]
    i, j = np.triu_indices(len(age), 1)
    k = (who[i] == who[j]) & (np.abs(age[i] - age[j]) >= 10)
    slope = (g[""][j[k]] - g[""][i[k]]) / (age[j[k]] - age[i[k]]) * 10
    r = shortest(out[""])
    right = (age >= r[:, 0]) & (age - 1 <= r[:, 1])
    text = (
        f"even surprise {np.mean([s[b].mean() for b in inside]):.3f}  error {np.mean([np.median(np.abs(e[b])) for b in inside]):4.1f} ("
        + " ".join(f"{np.median(e[b]):+.0f}" for b in inside)
        + ")"
    )
    text += f" | right {100*np.mean([right[b].mean() for b in inside]):.0f} %, length {np.mean([np.median((r[:, 1] - r[:, 0] + 1)[b]) for b in inside]):.0f}"
    text += f" | 10 years: {np.median(slope):.1f}, order {100*(slope > 0).mean():.0f} %"
    text += f" | under 40, before 1990 {np.median(e[(age < 40) & (year < 1990)]):+.1f}, after 2010 {np.median(e[(age < 40) & (year >= 2010)]):+.1f}"
    text += " | " + ", ".join(
        f"{n} {np.median(np.abs(g[n] - g[''])):.1f}"
        + (
            f" (error {np.mean([np.median(np.abs((g[n] - age)[b])) for b in inside]):.1f})"
            if n == "hidden"
            else ""
        )
        for n in out
        if n
    )
    return text


if __name__ == "__main__":
    model, cut, strength, sources = sys.argv[1:5]
    heavy = float(sys.argv[5]) if len(sys.argv) > 5 else 1.0
    P = Prints(model)
    print(
        " ".join(sys.argv[1:]),
        "\n   ",
        judge(P, run(P, cut, float(strength), sources.split("+"), heavy)),
        flush=True,
    )
