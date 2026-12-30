"""Macro pair precision by photographer (cross-validation), with and without each clue."""

from train import *
from sklearn.metrics import average_precision_score as AP
from concurrent.futures import ProcessPoolExecutor

GROUPS = {n: [n] for n in NAMES}


def libs(kind):
    return [load(n, w, s, kind) for n, w, s in old_libraries()], [
        load(n, S + "study/work/old-aged/" + n[3:], s, kind) for n, w, s in old_libraries()
    ]


def job(a):
    kind, drop = a
    L, O = libs(kind)
    prepare(L + O)
    keep = [k for k, n in enumerate(NAMES) if n not in drop]
    res = {}
    D = {}
    for t, ls in (("new", L), ("aged", O)):
        for i, l in enumerate(ls):
            iu = np.triu_indices(len(l["label"]), 1)
            y = l["truth"][iu]
            k = y >= 0
            for c in CONDS:
                D[t, i, c] = (features(l, c, 1, l["st"])[iu][k][:, keep], y[k])
    for f in range(7):
        tr = [v for (t, i, c), v in D.items() if i % 7 != f]
        X = np.concatenate([x for x, _ in tr])
        Y = np.concatenate([y for _, y in tr])
        W = np.concatenate([np.full(len(y), 1 / len(y)) for _, y in tr])
        W /= W.mean()
        m, w = model("logistic", 0.01)
        m.fit(X, Y, **{w: W})
        for (t, i, c), (x, y) in D.items():
            if i % 7 == f:
                res.setdefault(t + " " + c, []).append(AP(y, m.predict_proba(x)[:, 1]))
    return a, {
        k: round(float(np.mean(v)), 3)
        for k, v in res.items()
        if k in ("new mixed", "new mostly", "new order", "aged mixed")
    }


if __name__ == "__main__":
    J = [(k, ()) for k in ("mac", "win")] + [
        (k, tuple(g)) for k in ("mac", "win") for g in GROUPS.values()
    ]
    with ProcessPoolExecutor(5) as ex:
        for r in ex.map(job, J):
            print(*r, flush=True)
