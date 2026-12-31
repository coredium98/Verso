"""The last choices on training, before the freeze (entry 11 of the amendments).

python3 last.py <siglip|vision> <weight of the old photos> <print|words|both> [another way to make the groups: 1, 2...]

Everyone whose age is known is estimated by a model that never saw the person."""

import sys

import numpy as np

from age import *
from learn import BANDS, HOME, flat, groups

# No face at all, and an adult beside the boy of 17. Seen by eye before any estimate existed.
NOT_THE_CHILD = [11, 25]
# The same photo is also listed for somebody of validation or of the exam.
ALSO_ELSEWHERE = dict(old=[49, 50, 81], children=[6])


def load(model):
    a, o, c, f = (
        np.load(f"{HOME}cut/{n}.npz")
        for n in ("adults", "training-train", "children-train", "fairface")
    )
    if model == "siglip":
        parts = [np.load(f"{HOME}fairface/siglip-{k}.npz") for k in range(3)]
        far = np.concatenate([p["x"] for p in parts])[
            np.argsort(np.concatenate([p["row"] for p in parts]))
        ]
        own = np.concatenate([z["siglip_near"] for z in (a, o, c)])
    else:
        far = flat(HOME + "cut/fairface.vision", len(f["row"]))
        near = flat(HOME + "cut/adults.vision", 2 * len(a["age"]))[::2]
        own = np.concatenate(
            [near]
            + [
                flat(f"{HOME}cut/{n}.vision", len(z["year"]))
                for n, z in (("training-train", o), ("children-train", c))
            ]
        )
    about = dict(
        age=np.r_[a["age"], o["year"] - o["birth"], c["year"] - c["birth"]],
        year=np.r_[a["year"], o["year"], c["year"]],
        who=np.r_[a["who"], o["who"], c["who"]],
        gray=np.r_[a["gray"], o["gray"], c["gray"]],
        source=np.r_[["adults"] * len(a["age"]), ["old"] * len(o["year"]), ["children"] * len(c["year"])],
    )  # fmt: skip
    ok = (about["source"] != "old") | (about["age"] >= 18)
    ok[len(a["age"]) + np.array(ALSO_ELSEWHERE["old"])] = False
    ok[len(a["age"]) + len(o["year"]) + np.array(NOT_THE_CHILD + ALSO_ELSEWHERE["children"])] = (
        False
    )
    return (
        {k: v[ok] for k, v in about.items()},
        own[ok].astype(np.float64),
        far.astype(np.float64),
        FAIRFACE[f["age"]],
    )


def with_words(own, far, what):
    """The likeness to each word, on the same scale as the print but counting five times more."""
    if what == "print":
        return own, far
    w = np.load(HOME + "words.npy").astype(np.float64)
    a, b = own @ w.T, far @ w.T
    m, s = b.mean(0), b.std(0)
    a, b = (a - m) / s, (b - m) / s
    if what == "words":
        return a, b
    k = 5 * far.std()
    return np.c_[own, a * k], np.c_[far, b * k]


def run(about, own, far, ranges, old, strength=0.01, heavy=40, seed=0):
    age, fold, out = about["age"], groups(about["who"], seed), np.zeros((len(own), 101))
    weight = np.where(about["source"] == "old", heavy * old, heavy).astype(float)
    for k in range(5):
        t = fold != k
        m = Age(strength).fit(np.concatenate([own[t], far]), np.concatenate([labels(np.maximum(age[t] - 1, 0), age[t]), labels(*ranges.T)]), np.r_[weight[t], np.ones(len(far))])  # fmt: skip
        out[~t] = m.likelihood(own[~t])
    return out


def judge(about, p):
    age, who, year = (about[k] for k in ("age", "who", "year"))
    e, s = middle(p) + 0.5 - age, surprise(p, age)
    inside = [(age >= l) & (age < h) for l, h in BANDS]
    i, j = np.triu_indices(len(age), 1)
    k = (who[i] == who[j]) & (np.abs(age[i] - age[j]) >= 10)
    slope = 10 + 10 * (e[j[k]] - e[i[k]]) / (age[j[k]] - age[i[k]])
    med = (
        lambda m: f"{np.median(e[m]):+.1f} (n={int(m.sum())}, error {np.median(np.abs(e[m])):.1f})"
    )
    same = (age >= 25) & (age < 40)
    return "\n     ".join([
        f"adults: surprise {np.mean([s[b].mean() for b in inside]):.3f}, error {np.mean([np.median(np.abs(e[b])) for b in inside]):.1f}, by range " + " ".join(f"{np.median(e[b]):+.1f}" for b in inside) + f", 10 years {np.median(slope):.1f}",
        f"under 40, before 1990 {med((age >= 18) & (age < 40) & (year < 1990))}, after 2010 {med((age >= 18) & (age < 40) & (year >= 2010))}",
        f"25 to 39, before 1990 {med(same & (year < 1990))}, after 1990 {med(same & (year >= 1990))}",
        f"50 and older, before 1990 {med((age >= 50) & (year < 1990))}, after 1990 {med((age >= 50) & (year >= 1990))}",
        f"13 to 17 {med((age >= 13) & (age < 18))}, under 13 {med(age < 13)}, surprise under 18 {s[age < 18].mean():.3f}",
    ])  # fmt: skip


if __name__ == "__main__":
    model, old, what = sys.argv[1], float(sys.argv[2]), sys.argv[3]
    about, own, far, ranges = load(model)
    own, far = with_words(own, far, what)
    seed = int(sys.argv[4]) if len(sys.argv) > 4 else 0
    p = run(about, own, far, ranges, old, seed=seed)
    np.save(f"{HOME}last-{model}-{sys.argv[2]}-{what}{f'-{seed}' if seed else ''}.npy", p)
    print(" ".join(sys.argv[1:]), "\n    ", judge(about, p), flush=True)
