"""Two ideas from the mistakes, on training: how unusual a likeness is for both photos; subject alike but background not."""

from groups import *
import pickle


def unusual(s):
    n = len(s)
    x = np.where(np.eye(n, dtype=bool), np.nan, s)
    m = np.nanmedian(x, 1)
    d = np.maximum(m - np.nanpercentile(x, 16, axis=1), 0.02)
    a = (s - m[:, None]) / d[:, None]
    return np.clip((a + a.T) / 2, -3, 6)


def rank(s):
    n = len(s)
    x = np.where(np.eye(n, dtype=bool), -9, s)
    r = np.argsort(np.argsort(-x, 1), 1) + 1.0
    return -np.log(np.maximum(r, r.T))


def widen(l, what):
    X = l["X"]
    N = NAMES.index
    add = []
    if "rank" in what:
        add += [rank(X[..., N(k)]) for k in ("whole", "dino", "bg_colors", "detail_mean")]
    if "unusual" in what:
        add += [unusual(X[..., N(k)]) for k in ("whole", "dino", "bg_colors", "detail_mean")]
    if "subject" in what:
        add += [
            X[..., N("words")] - X[..., N("back")],
            X[..., N("dino")] - X[..., N("dino_patches")],
            X[..., N("whole")] * X[..., N("bg_colors")],
            X[..., N("light_level")] * X[..., N("whole")],
        ]
    return dict(l, X=np.concatenate([X] + [a[..., None].astype(np.float32) for a in add], -1))


def one(a):
    name, what, L, sub = a
    L2 = [widen(l, what) for l in L]
    k = list(range(L2[0]["X"].shape[-1]))
    if not sub:
        P = oof("logistic", L2, k)
    else:
        P = [None] * len(L2)
        for f in range(5):
            tr = [l for i, l in enumerate(L2) if i % 5 != f]
            tr = [tr[j] for j in np.random.default_rng(f).permutation(len(tr))[:sub]]
            m = fitw("logistic", tr, k)
            for i, l in enumerate(L2):
                if i % 5 == f:
                    P[i] = prob(m, l, k)
    ap = []
    for l, p in zip(L2, P):
        i = np.triu_indices(len(p), 1)
        y = l["truth"][i]
        q = y >= 0
        ap.append(AP(y[q], p[i][q]))
    return name, P, np.array(ap)


if __name__ == "__main__":
    L, _ = pickle.load(open("errors.pkl", "rb"))
    T = [
        ("now", "", L, 0),
        ("+ rank for both", "rank", L, 0),
        ("+ unusual for both", "unusual", L, 0),
        ("+ subject against place", "subject", L, 0),
        ("+ all three", "rank unusual subject", L, 0),
        ("learning curve: 6 photographers", "", L, 6),
        ("learning curve: 12 photographers", "", L, 12),
        ("learning curve: 18 photographers", "", L, 18),
    ]
    base = None
    with ProcessPoolExecutor(4) as ex:
        for name, P, ap in ex.map(one, T):
            base = ap if base is None else base
            d = ap - base
            tell(name, L, P)
            print(
                f"     pairs {ap.mean():.3f} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f})"
            )
