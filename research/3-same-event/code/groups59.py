from groups import *

A = ["dino", "colors", "details"]


def job(a):
    name, kind, gs, hard, sub = a
    k = [NAMES.index(n) for n in cols(gs)]
    if not sub:
        return name, oof(kind, L, k, hard)
    P = [None] * len(L)
    for f in range(5):
        tr = [l for i, l in enumerate(L) if i % 5 != f]
        tr = [tr[j] for j in np.random.default_rng(f).permutation(len(tr))[:sub]]
        m = fitw(kind, tr, k, hard)
        for i, l in enumerate(L):
            if i % 5 == f:
                P[i] = prob(m, l, k)
    return name, P


def init(x):
    global L
    L = x


def ap(L, P):
    r = []
    for l, p in zip(L, P):
        i = np.triu_indices(len(p), 1)
        y = l["truth"][i]
        q = y >= 0
        r.append(AP(y[q], p[i][q]))
    return np.array(r)


if __name__ == "__main__":
    L = [full(l) for part in ("dev", "train") for l in data(part)]
    print(len(L), "photographers, returns to one place in", sum(l["return"].any() for l in L))
    T = [
        ("DINOv2 + colors + details", "logistic", A, 1, 0),
        ("same, hard x3", "logistic", A, 3, 0),
        ("same, trees", "trees", A, 1, 0),
        ("same, trees, hard x3", "trees", A, 3, 0),
        ("same + faces + outfits", "logistic", A + ["faces", "outfits"], 1, 0),
        ("every clue", "logistic", G, 1, 0),
        ("Apple picture only", "logistic", ["picture"], 1, 0),
        ("without DINOv2", "logistic", [g for g in G if not g.startswith("dino")], 1, 0),
        ("curve: 10 photographers", "logistic", A, 1, 10),
        ("curve: 20", "logistic", A, 1, 20),
        ("curve: 30", "logistic", A, 1, 30),
    ]
    import pickle

    keep = {}
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        base = None
        for name, P in ex.map(job, T):
            a = ap(L, P)
            base = a if base is None else base
            d = a - base
            tell(name, L, P)
            print(
                f"      pairs {a.mean():.3f}  {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f})",
                flush=True,
            )
            keep[name] = P
    pickle.dump((L, keep), open("g59.pkl", "wb"))
    P = keep["DINOv2 + colors + details"]
    J = np.array([judge(l, cut(p, 0.8)) for l, p in zip(L, P)])
    o = np.argsort(-J[:, 1])[:8]
    print(
        "at .8, found/wrong %.1f / %.1f" % rates(J)[:2],
        "; most wrong links:",
        [(L[i]["name"], int(J[i, 0]), int(J[i, 1]), "same place" if J[i, 3] else "") for i in o],
    )
