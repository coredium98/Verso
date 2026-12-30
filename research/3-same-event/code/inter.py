from yours import *
from itertools import combinations_with_replacement as CR


def init(x):
    global L
    L = x


FACES = [
    NAMES.index(n)
    for n in ("same_person", "persons_shared", "same_outfit", "changed_outfit", "both_faces")
]


def make(l, W, c, v):
    X = build(l, W, c, "none")
    if v == "products + people":
        X = np.concatenate([X, l["X"][..., FACES]], -1)
    if v == "trees":
        return X
    i = np.triu_indices(X.shape[-1])
    out = [X, X[..., i[0]] * X[..., i[1]]]
    if v == "products of three":
        j = np.array(list(CR(range(X.shape[-1]), 3))).T
        out.append(X[..., j[0]] * X[..., j[1]] * X[..., j[2]])
    return np.concatenate(out, -1).astype(np.float32)


def fold(a):
    v, f, C = a
    tr = [i for i in range(len(L)) if i % 5 != f]
    W = {
        k: within([L[i] for i in p], GET["apple"], 0.3)
        for k, p in (("a", tr[::2]), ("b", tr[1::2]), ("all", tr))
    }
    D = [
        dict(L[i], X=make(L[i], W["b" if n % 2 == 0 else "a"], c, v))
        for n, i in enumerate(tr)
        for c in CONDS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("trees" if v == "trees" else "logistic", D, k, 1, C)
    return (v, C), [
        (i, c, prob(m, dict(L[i], X=make(L[i], W["all"], c, v)), k))
        for i in range(len(L))
        if i % 5 == f
        for c in CONDS
    ]


if __name__ == "__main__":
    L, _ = pickle.load(open("g59.pkl", "rb"))
    T = [
        ("products", 0.1),
        ("products", 0.01),
        ("products", 1),
        ("products + people", 0.1),
        ("products of three", 0.01),
        ("trees", 0),
    ]
    P = {v: {c: [None] * len(L) for c in CONDS} for v in T}
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for v, r in ex.map(fold, [(v, f, C) for v, C in T for f in range(5)]):
            for i, c, p in r:
                P[v][c][i] = p
    P[("average of products and trees", 0)] = {
        c: [(a + b) / 2 for a, b in zip(P[("products", 0.1)][c], P[("trees", 0)][c])] for c in CONDS
    }
    pickle.dump(P, open("inter.pkl", "wb"))
    z = P[("products", 0.1)]
    for v in P:
        out = []
        for c in CONDS:
            d = ap(L, P[v][c]) - ap(L, z[c])
            b = best(curve(L, P[v][c]), 10)
            out.append(
                f"{c} {ap(L,P[v][c]).mean():.3f} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f}) groups {b[1] if b else 0:.1f}"
            )
        print(f"{str(v):42s}", " | ".join(out), flush=True)
