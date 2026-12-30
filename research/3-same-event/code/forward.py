"""One clue at a time, kept only when the whole gets better. See AMENDMENTS.md."""

import sys
from alone import *
from itertools import combinations
from concurrent.futures import ProcessPoolExecutor

G = [g for g in GROUPS if g != "neighbors"]
cols = lambda gs: [n for g in gs for n in GROUPS[g]]


def interval(d):
    r = np.random.default_rng(0)
    return np.percentile(d[r.integers(0, len(d), (4000, len(d)))].mean(1), [2.5, 97.5])


def path(D, kind, say=print):
    memo = {}

    def s(gs):
        k = tuple(sorted(gs))
        if k not in memo:
            memo[k] = cv(kind, D, cols(k))
        return memo[k]

    kept = [max(G, key=lambda g: s([g]).mean())]
    say(f"start  {kept[0]} {s(kept).mean():.3f}")
    while True:
        base = s(kept)
        tries = [[g] for g in G if g not in kept]
        found = False
        for size in (1, 2):
            if size == 2:
                tries = [list(c) for c in combinations([g for g in G if g not in kept], 2)]
            R = sorted(((s(kept + t) - base, t) for t in tries), key=lambda x: -x[0].mean())
            for d, t in R:
                (
                    say(
                        f'   try + {" + ".join(t):28s} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f}) helps {(d>0).sum()} of {len(d)}'
                    )
                    if size == 1 or t is R[0][1]
                    else None
                )
            if R and R[0][0].mean() >= 0.005 * size and interval(R[0][0])[0] > 0:
                kept += R[0][1]
                found = True
                say(f'KEEP   {" + ".join(R[0][1])} -> {s(kept).mean():.3f}')
                break
        if not found:
            break
        for g in kept[:-1]:
            if len(kept) > 1 and (s(kept) - s([k for k in kept if k != g])).mean() < 0.002:
                kept.remove(g)
                say(f"LEAVE  {g} -> {s(kept).mean():.3f}")
    return kept, s


def outer(a):
    kind, D, f = a
    tr = [d for i, d in enumerate(D) if i % 5 != f]
    kept, _ = path(tr, kind, lambda *x: None)
    m, p = fit(kind, tr, [NAMES.index(n) for n in cols(kept)]), fit(
        kind, tr, [NAMES.index("whole")]
    )
    r = [
        (
            AP(y, m.predict_proba(x[:, [NAMES.index(n) for n in cols(kept)]])[:, 1]),
            AP(y, p.predict_proba(x[:, [NAMES.index("whole")]])[:, 1]),
        )
        for i, (x, y) in enumerate(D)
        if i % 5 == f
    ]
    return kept, r


if __name__ == "__main__":
    kind = sys.argv[1] if len(sys.argv) > 1 else "logistic"
    L = [l for part in ("dev", "train", "people") for l in data(part)]
    D = table(L)
    print(kind, len(L), "photographers")
    with ProcessPoolExecutor(3) as ex:
        nested = ex.map(outer, [(kind, D, f) for f in range(5)])
        kept, s = path(D, kind)
        full = s(kept)
        for g in kept:
            if len(kept) > 1:
                d = full - s([k for k in kept if k != g])
                print(f"final set without {g}: {-d.mean():+.4f}")
        R = []
        for k, r in nested:
            print("chosen without one fifth:", ", ".join(k))
            R += r
        R = np.array(R)
        d = R[:, 0] - R[:, 1]
        print(
            f"honest score {R[:,0].mean():.3f}, picture alone {R[:,1].mean():.3f}, gain {d.mean():+.3f} ({interval(d)[0]:+.3f} to {interval(d)[1]:+.3f})"
        )
