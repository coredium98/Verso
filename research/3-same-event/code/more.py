"""Do more photographers of people, or more photos of each, change anything? Scored on people, each one left out."""

from folks import *


def init(x):
    global L
    L = x


def few(l, share, seed):
    n = len(l["label"])
    k = np.sort(np.random.default_rng(seed).permutation(n)[: round(share * n)])
    o = dict(l)
    for a in ("label", "day", "whole", "back", "dino"):
        o[a] = l[a][k]
    for a in ("truth", "hard", "return"):
        o[a] = l[a][np.ix_(k, k)]
    o["X"] = l["X"][np.ix_(k, k)]
    return o


def job(a):
    name, n, rest, v, share, i = a
    r = np.random.default_rng(1000 + i)
    ppl = [j for j in range(len(L)) if L[j]["name"].startswith("people") and j != i]
    tr = [L[j] for j in r.permutation(ppl)[:n]] + (
        [L[j] for j in range(len(L)) if not L[j]["name"].startswith("people")] if rest else []
    )
    if share < 1:
        tr = [few(l, share, q) for q, l in enumerate(tr)]
    W = {k: within(p, GET["apple"], 0.3) for k, p in (("a", tr[::2]), ("b", tr[1::2]), ("all", tr))}
    D = [
        dict(l, X=make(l, W["b" if q % 2 == 0 else "a"], c, v))
        for q, l in enumerate(tr)
        for c in CONDS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("logistic", D, k, 1, 0.01)
    return (
        name,
        i,
        {c: prob(m, dict(L[i], X=make(L[i], W["all"], c, v)), k) for c in ("mixed", "order")},
    )


if __name__ == "__main__":
    L = pickle.load(open("g71.pkl", "rb"))
    who = [i for i, l in enumerate(L) if l["name"].startswith("people")]
    F = (("faces",), False)
    O = ((), False)
    T = [
        ("59 others, no people", 0, 1, O, 1),
        ("59 others + 6 of people", 6, 1, O, 1),
        ("59 others + 11 of people", 11, 1, O, 1),
        ("only 4 of people", 4, 0, O, 1),
        ("only 8 of people", 8, 0, O, 1),
        ("only 11 of people", 11, 0, O, 1),
        ("59 + 11, half of the photos", 11, 1, O, 0.5),
        ("59 + 11, quarter of the photos", 11, 1, O, 0.25),
        ("only 4 of people, faces", 4, 0, F, 1),
        ("only 8 of people, faces", 8, 0, F, 1),
        ("only 11 of people, faces", 11, 0, F, 1),
    ]
    R = {t[0]: {} for t in T}
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for name, i, p in ex.map(job, [(*t, i) for t in T for i in who]):
            R[name][i] = p
    s = [L[i] for i in who]
    ref = {c: ap(s, [R["59 others + 11 of people"][i][c] for i in who]) for c in ("mixed", "order")}
    for t in T:
        o = []
        for c in ("mixed", "order"):
            p = [R[t[0]][i][c] for i in who]
            a = ap(s, p)
            d = a - ref[c]
            b = best(curve(s, p), 10)
            o.append(
                f"{c} {a.mean():.3f} {d.mean():+.3f} ({interval(d)[0]:+.3f} to {interval(d)[1]:+.3f}) groups {b[1] if b else 0:.0f}"
            )
        print(f"{t[0]:32s}", " | ".join(o), flush=True)
