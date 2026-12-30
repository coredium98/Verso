from inter import *


def init(x):
    global L
    L = x


SETS = {
    "faces": ["same_person", "persons_shared", "both_faces", "nobody_shared"],
    "outfits": ["same_outfit", "changed_outfit", "outfit_best"],
    "number and size": ["count_diff", "size_diff", "both_people", "one_people"],
    "colors on people": ["people_colors"],
    "same age": [],
}


def extra(l, g):
    out = [l["X"][..., NAMES.index(n)] for n in SETS[g]]
    if g == "same age":
        s = l["X"][..., NAMES.index("same_person")]
        out = [np.where(s >= 0.48, s - 0.48, 0), (s >= 0.75).astype(float)]
    return np.stack(out, -1)


def make(l, W, c, v):
    X = build(l, W, c, "none")
    i = np.triu_indices(X.shape[-1])
    out = [X, X[..., i[0]] * X[..., i[1]]]
    for g in v[0]:
        e = extra(l, g)
        out += [e] + ([e * X[..., -2:-1], e * X[..., -1:], e * X[..., [1]]] if v[1] else [])
    return np.concatenate(out, -1).astype(np.float32)


def fold(a):
    v, f = a
    tr = [i for i in range(len(L)) if FOLD[i] != f]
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
    m = fitw("logistic", D, k, 1, 0.01)
    return v, [
        (i, c, prob(m, dict(L[i], X=make(L[i], W["all"], c, v)), k))
        for i in range(len(L))
        if FOLD[i] == f
        for c in CONDS
    ]


FOLD = [i % 5 for i in range(200)]


def load71():
    L, _ = pickle.load(open("g59.pkl", "rb"))
    L = L + [full(l) for l in data("people")]
    return L


if __name__ == "__main__":
    L = load71()
    pickle.dump(L, open("g71.pkl", "wb"))
    who = np.array([l["name"].startswith("people") for l in L])
    print(len(L), "photographers,", who.sum(), "of people")
    T = [((), False)] + [((g,), x) for g in SETS for x in (False, True)]
    P = {v: {c: [None] * len(L) for c in CONDS} for v in T}
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for v, r in ex.map(fold, [(v, f) for v in T for f in range(5)]):
            for i, c, p in r:
                P[v][c][i] = p
    pickle.dump(P, open("folks.pkl", "wb"))
    z = P[((), False)]
    for name, m in (("PHOTOGRAPHERS OF PEOPLE", who), ("EVERYONE", who | True)):
        print(name)
        s = [l for l, k in zip(L, m) if k]
        for v in T:
            o = []
            for c in ("mixed", "order"):
                p = [q for q, k in zip(P[v][c], m) if k]
                d = ap(s, p) - ap(s, [q for q, k in zip(z[c], m) if k])
                b = best(curve(s, p), 10)
                o.append(
                    f"{c} {ap(s,p).mean():.3f} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f}) helps {(d>0).sum()}/{len(d)} groups {b[1] if b else 0:.1f}"
                )
            print(
                f'  {(v[0][0] if v[0] else "without people")+(" x place, neighbors" if v[1] else ""):38s}',
                " | ".join(o),
                flush=True,
            )
