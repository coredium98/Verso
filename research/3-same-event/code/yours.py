from size import *
import size
from scipy.optimize import minimize

K = [NAMES.index(n) for n in cols(["picture", "colors", "details"])]
PEOPLE = [
    NAMES.index(n)
    for n in ("same_person", "persons_shared", "same_outfit", "changed_outfit", "both_faces")
]


def init(x):
    global L
    L = x


def build(l, W, c, inter):
    e = (lambda x: x @ x.T)(unit(center(GET["apple"](l)) @ W))
    nr = near2(l, c, False)
    X = np.concatenate([l["X"][..., K], e[..., None], nr[..., None]], -1)
    I = []
    pe = l["X"][..., PEOPLE]
    if inter in ("people only", "place x person"):
        I += [pe]
    if inter == "place x person":
        I += [pe * e[..., None], pe * l["X"][..., NAMES.index("back")][..., None]]
    if inter == "place x colors":
        I += [
            (e * l["X"][..., NAMES.index("bg_colors")])[..., None],
            (e * l["X"][..., NAMES.index("detail_mean")])[..., None],
        ]
    if inter == "place x neighbors":
        I += [(e * nr)[..., None], (l["X"][..., NAMES.index("bg_colors")] * nr)[..., None]]
    if inter == "all products":
        i = np.triu_indices(X.shape[-1])
        I += [(X[..., i[0]] * X[..., i[1]])]
    return np.concatenate([X] + I, -1).astype(np.float32)


def fold(a):
    inter, f = a
    tr = [i for i in range(len(L)) if i % 5 != f]
    W = {
        k: within([L[i] for i in p], GET["apple"], 0.3)
        for k, p in (("a", tr[::2]), ("b", tr[1::2]), ("all", tr))
    }
    D = [
        dict(L[i], X=build(L[i], W["b" if n % 2 == 0 else "a"], c, inter))
        for n, i in enumerate(tr)
        for c in CONDS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("logistic", D, k)
    out = []
    own = []
    for i in range(len(L)):
        if i % 5 != f:
            continue
        for c in CONDS:
            q = dict(L[i], X=build(L[i], W["all"], c, inter))
            out.append((i, c, prob(m, q, k)))
            if inter == "none" and c != "mostly":
                own.append((i, c, personal(m, q)))
    return inter, out, own


def personal(m, l, share=0.3):
    """Average precision on the pairs not both identified: general model, then pulled by the person's own answers."""
    n = len(l["label"])
    known = np.zeros(n, bool)
    known[np.random.default_rng(1).permutation(n)[: round(share * n)]] = True
    i = np.triu_indices(n, 1)
    t = l["truth"][i]
    both = known[i[0]] & known[i[1]]
    learn = both & (t >= 0)
    test = ~both & (t >= 0)
    Z = m[0].transform(l["X"][i])
    w0, b0 = m[1].coef_[0], m[1].intercept_[0]
    y = t[learn]
    r = [AP(t[test], Z[test] @ w0)]
    for pull in (100, 10, 1):

        def loss(v):
            s = Z[learn] @ v[:-1] + v[-1]
            p = 1 / (1 + np.exp(-s))
            g = p - y
            d = v - np.r_[w0, b0]
            return (np.logaddexp(0, s) - y * s).sum() + pull * (d @ d) / 2, np.r_[
                Z[learn].T @ g, g.sum()
            ] + pull * d

        v = (
            minimize(loss, np.r_[w0, b0], jac=True, method="L-BFGS-B").x
            if y.sum() >= 3
            else np.r_[w0, b0]
        )
        r.append(AP(t[test], Z[test] @ v[:-1]))
    # neighbors by example: a photo leans on the identified photos it looks like
    s = Z @ w0 + b0
    S = np.zeros((n, n))
    S[i] = 1 / (1 + np.exp(-s))
    S = S + S.T
    ev = np.unique(l["label"][known])
    V = np.stack([np.max(np.where((known & (l["label"] == e))[None], S, 0), 1) for e in ev], 1)
    V = V / np.maximum(V.sum(1, keepdims=True), 1e-6)
    a = (V @ V.T)[i]
    r.append(AP(t[test], s[test] + 2 * a[test]))
    return r


if __name__ == "__main__":
    L, _ = pickle.load(open("g59.pkl", "rb"))
    T = [
        "none",
        "people only",
        "place x person",
        "place x colors",
        "place x neighbors",
        "all products",
    ]
    P = {v: {c: [None] * len(L) for c in CONDS} for v in T}
    O = []
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for v, r, o in ex.map(fold, [(v, f) for v in T for f in range(5)]):
            O += o
            for i, c, p in r:
                P[v][c][i] = p
    base = {c: ap(L, P["none"][c]) for c in CONDS}
    for v in T:
        for c in ("mixed", "order"):
            d = ap(L, P[v][c]) - base[c]
            b = best(curve(L, P[v][c]), 10)
            print(
                f"{v:18s} {c:6s} pairs {ap(L,P[v][c]).mean():.3f} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f})  groups, at most 10 % wrong: "
                + (f"{b[1]:.1f}" if b else "none")
            )
    for c in ("mixed", "order"):
        R = np.array([r for i, cc, r in O if cc == c])
        print(
            "PERSONAL",
            c,
            "general %.3f" % R[:, 0].mean(),
            *[
                f"| {n} {(R[:,j]-R[:,0]).mean():+.4f} ({interval(R[:,j]-R[:,0])[0]:+.4f} to {interval(R[:,j]-R[:,0])[1]:+.4f})"
                for j, n in enumerate(
                    ("pulled a little", "pulled", "pulled hard", "leans on identified photos"), 1
                )
            ],
        )
