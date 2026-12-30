"""Is DINOv2 worth its weight? Same method with and without it, against the app of today."""

from against import *
import against

V = {
    "with DINOv2": (["dino", "colors", "details"], "patch"),
    "without DINOv2": (["picture", "colors", "details"], "apple"),
}


def init(x):
    global L
    L = x


def sig(l):
    return (lambda x: x @ x.T)(unit(l["whole"])) * 2


def near2(l, c, dino):
    if dino:
        return near(l, c)
    r = shuffled(l, c)
    d = np.abs(r[:, None] - r[None])
    return np.exp(-np.maximum(d - 1, 0) / 4) * orderly(sig(l), r)


def fold(a):
    v, f = a
    gs, g = V[v]
    K = [NAMES.index(n) for n in cols(gs)]
    d = g == "patch"
    tr = [i for i in range(len(L)) if i % 5 != f]
    W = {
        k: within([L[i] for i in p], GET[g], 0.3)
        for k, p in (("a", tr[::2]), ("b", tr[1::2]), ("all", tr))
    }

    def X(i, key, c):
        l = L[i]
        e = (lambda x: x @ x.T)(unit(center(GET[g](l)) @ W[key]))
        return dict(
            l,
            X=np.concatenate([l["X"][..., K], e[..., None], near2(l, c, d)[..., None]], -1).astype(
                np.float32
            ),
        )

    k = list(range(len(K) + 2))
    m = fitw(
        "logistic",
        [X(i, "b" if n % 2 == 0 else "a", c) for n, i in enumerate(tr) for c in CONDS],
        k,
    )
    return v, [
        (i, c, prob(m, X(i, "all", c), k)) for i in range(len(L)) if i % 5 == f for c in CONDS
    ]


def gain(new, old):
    r = np.random.default_rng(0)
    n = len(new)
    q = r.integers(0, n, (4000, n))
    f = lambda J: 100 * J[q, 0].sum(1) / J[q, 2].sum(1)
    return np.percentile(f(new) - f(old), [2.5, 97.5])


if __name__ == "__main__":
    L, _ = pickle.load(open("g59.pkl", "rb"))
    _, old = pickle.load(open("against.pkl", "rb"))
    P = {v: {c: [None] * len(L) for c in CONDS} for v in V}
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for v, r in ex.map(fold, [(v, f) for v in V for f in range(5)]):
            for i, c, p in r:
                P[v][c][i] = p
    for v in V:
        J = {c: curve(L, P[v][c]) for c in CONDS}
        ok = [
            q
            for q in CUTS
            if all(
                rates(J[c][z])[1] <= 10 and rates(J[c][z])[2] <= 10
                for c in CONDS
                for z in CUTS
                if z >= q
            )
        ]
        q = min(ok) if ok else None
        print(v, "| one threshold for all, at most 10 % wrong in every order:", q)
        if q:
            for c in CONDS:
                a = J[c][q]
                o = np.array(old[c])
                print(
                    "   %-7s new %.1f / %.1f   app %.1f / %.1f   more links %+.1f to %+.1f"
                    % (c, *rates(a)[:2], *rates(o)[:2], *gain(a, o))
                )
