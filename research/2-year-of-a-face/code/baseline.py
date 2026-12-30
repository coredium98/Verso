"""Does the face help, or only the wider period? Same calculation, with and without looking at faces."""

import model
from model import *

base = period


def dates(c, th, w=None):
    """Only the years of the other photos of the person."""
    y = c["y"]
    sd = np.sqrt(np.exp(2 * th[0]) + (y.var() if len(y) > 1 else 0) * np.exp(th[1]))
    d = 1 / (1 + np.exp(-th[2]))
    ys = np.arange(c["lo"], 2027)
    p = np.exp(-0.5 * ((ys - y.mean()) / sd) ** 2)
    p /= max(p.sum(), 1e-9)
    return d / len(ys) + (1 - d) * p


def kernel(c, th, w=None):
    sig, d = np.exp(th[0]), 1 / (1 + np.exp(-th[1]))
    ys = np.arange(c["lo"], 2027)
    p = np.exp(-0.5 * ((ys[:, None] - c["y"]) / sig) ** 2).sum(1)
    p /= max(p.sum(), 1e-9)
    return d / len(ys) + (1 - d) * p


KINDS["dates"] = (dates, [2, 0, -3], None)
KINDS["dates kernel"] = (kernel, [2, -3], None)


def job4(a):
    kind, name, dated = a
    L = people("train", kind)
    C = setup(L, dated=dated)
    ids = [q["id"] for q in L["people"]]
    f = KINDS[name][0]
    HP = []
    for k in range(5):
        out = ids[k::5]
        th = fit(L, C, [i for i in ids if i not in out], name)
        HP += [(c, f(c, th)) for c in C if c["person"] in out]
    th = fit(L, C, ids, name)
    VC = setup(people("validation", kind), dated=dated)
    return kind, name, dated, HP, [(c, f(c, th)) for c in VC]


def diff(a, b):
    """Difference of score, person by person, with a 95 % interval."""
    g = lambda m: {
        i: np.mean([x["score"] for x in m if x["person"] == i]) for i in {x["person"] for x in m}
    }
    A, B = g(a), g(b)
    d = np.array([A[i] - B[i] for i in A])
    r = np.random.default_rng(0)
    q = np.percentile([r.choice(d, len(d)).mean() for _ in range(4000)], [2.5, 97.5])
    return f"{d.mean():+.1f} ({q[0]:+.1f} to {q[1]:+.1f}), better for {(d<0).sum()} of {len(d)}"


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor

    model.period = lambda p, lo: base(p, lo, 0.85, 40)
    keep = {}
    with ProcessPoolExecutor(5) as ex:
        for kind, name, dated, T, V in ex.map(
            job4,
            [
                (k, n, d)
                for k in ("mac", "win")
                for d in (10, 5, 0)
                for n in ("dates", "dates kernel", "votes", "gp")
            ],
        ):
            for part, HP in (("train cv", T), ("validation", V)):
                m = model.rate(*zip(*HP))
                keep[kind, name, dated, part] = m
                ll = np.mean(
                    [
                        (
                            -np.log(p[c["year"] - c["lo"]])
                            if 0 <= c["year"] - c["lo"] < len(p)
                            else 9.0
                        )
                        for c, p in HP
                    ]
                )
                show(f'{kind} {dated or "all":>3} {part:10s} {name:12s} {ll:.2f}', m)
    for kind in ("mac", "win"):
        for d in (10, 5, 0):
            for part in ("train cv", "validation"):
                print(
                    kind,
                    d or "all",
                    part,
                    "gp - dates:",
                    diff(keep[kind, "gp", d, part], keep[kind, "dates", d, part]),
                    "| gp - votes:",
                    diff(keep[kind, "gp", d, part], keep[kind, "votes", d, part]),
                )
