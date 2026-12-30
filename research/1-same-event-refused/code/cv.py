from train import *
from concurrent.futures import ProcessPoolExecutor


def job(a):
    kind, WITH, m, param = a
    L = [load(n, w, s, kind) for n, w, s in old_libraries()]
    O = [load(n, S + "study/work/old-aged/" + n[3:], s, kind) for n, w, s in old_libraries()]
    items = {c: [] for c in CONDS + ("aged",)}
    for k in range(5):
        tr = [l for i, l in enumerate(L) if i % 5 != k]
        va = [l for i, l in enumerate(L) if i % 5 == k]
        P = None
        ag = [l for i, l in enumerate(O) if i % 5 == k]
        at = [l for i, l in enumerate(O) if i % 5 != k]
        prepare(tr + va + ag + at, P)
        mod = fit(tr + at if WITH else tr, m, param)
        items["aged"] += [(l, likelihood(mod, l, "mixed")) for l in ag]
        for c in CONDS:
            items[c] += [(l, likelihood(mod, l, c)) for l in va]
    cu = {c: curve(items[c]) for c in items}
    f, cut = best(cu["mixed"])
    return (
        a,
        cut,
        [
            (
                c,
                round(cu[c][cut]["found%"], 1),
                round(cu[c][cut]["wrong%"], 1),
                f"{cu[c][cut]['pure']}/{cu[c][cut]['groups']}",
            )
            for c in items
        ],
    )


if __name__ == "__main__":
    J = [
        (k, w, m, q)
        for k in ("mac", "win")
        for w in (0, 1)
        for m, q in (("logistic", 0.01), ("trees", (6, 0.05)))
    ]
    with ProcessPoolExecutor(4) as ex:
        for r in ex.map(job, J):
            print(*r, flush=True)
