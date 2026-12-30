"""Fits on training, chooses on validation. The test photos are never read here."""

from train import *
from sklearn.metrics import average_precision_score as AP
from concurrent.futures import ProcessPoolExecutor
import pickle


def libs(part, kind, aged=False):
    if part == "train":
        L = [
            load(n, (S + "study/work/old-aged/" + n[3:]) if aged else w, s, kind)
            for n, w, s in old_libraries()
        ]
    else:
        L = []
    for n, w, s in new_libraries(part):
        L.append(
            load(n, w.replace(f"/work/{part}/", f"/work/{part}-aged/") if aged else w, s, kind)
        )
    return L


def ap(m, ls):
    r = []
    for l in ls:
        p = likelihood(m, l, "mixed")
        iu = np.triu_indices(len(p), 1)
        y = l["truth"][iu]
        r.append(AP(y[y >= 0], p[iu][y >= 0]))
    return float(np.mean(r))


def strict(cv, limit=8.0):
    best_ = None
    for c in sorted(cv, reverse=True):
        if cv[c]["wrong%"] > limit:
            break
        if best_ is None or cv[c]["found%"] > best_[0]:
            best_ = (cv[c]["found%"], c)
    return best_ or (0, float(max(cv)))


CUTS_ = np.round(np.arange(0.2, 0.99, 0.01), 2)
PARAMS = dict(logistic=[0.001, 0.01, 1], trees=[(6, 0.05), (12, 0.05)])


def job(a):
    kind, fam, proj, aged = a
    T, V = libs("train", kind), libs("validation", kind)
    A = libs("train", kind, True) if aged else []
    P = whiten(T, *proj) if proj else None
    prepare(T + V + A, P)
    n = len(T)
    sc = []
    for q in PARAMS[fam]:
        r = []
        for f in range(5):
            m = fit(
                [l for i, l in enumerate(T) if i % 5 != f]
                + [l for i, l in enumerate(A) if i % 5 != f],
                fam,
                q,
            )
            r.append(ap(m, [l for i, l in enumerate(T) if i % 5 == f]))
        sc.append((float(np.mean(r)), q))
    q = max(sc, key=lambda x: x[0])[1]
    m = fit(T + A, fam, q)
    res = {}
    for c in CONDS:
        it = [(l, likelihood(m, l, c)) for l in V]
        res[c] = {float(k): total([score(l, cluster(p, 0, k)) for l, p in it]) for k in CUTS_}
    f, cut = strict(res["mixed"])
    return a, q, max(sc)[0], ap(m, V), cut, {c: res[c][cut] for c in CONDS}, m


if __name__ == "__main__":
    J = [
        (k, f, p, g)
        for k in ("mac", "win")
        for f in ("logistic", "trees")
        for p in (None, (128, 0.6) if k == "mac" else (64, 0.1))
        for g in (0, 1)
    ]
    out = []
    with ProcessPoolExecutor(5) as ex:
        for r in ex.map(job, J):
            out.append(r)
            print(
                r[0],
                "setting",
                r[1],
                "ap cv %.3f val %.3f" % r[2:4],
                "cut",
                r[4],
                *(
                    f"{c}: found {v['found%']:.1f} wrong {v['wrong%']:.1f} groups {v['pure']}/{v['groups']}"
                    for c, v in r[5].items()
                ),
                flush=True,
            )
    pickle.dump(out, open("models.pkl", "wb"))
