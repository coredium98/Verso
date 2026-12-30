"""Two new clues, one at a time on top of DINOv2 + colors + details. Everything fitted inside each fold."""

from groups import *
import pickle

A = ["dino", "colors", "details"]
KEEP = [NAMES.index(n) for n in cols(A)]


def center(x):
    return x - x.mean(0)


def within(L, get, shrink):
    """Directions that change inside one event get less weight."""
    S = 0
    T = 0
    for l in L:
        x = center(get(l))
        T = T + x.T @ x / len(x)
        g = [np.flatnonzero(l["label"] == e) for e in np.unique(l["label"])]
        g = [k for k in g if len(k) >= 3]
        S = S + sum(
            (x[k] - x[k].mean(0)).T @ (x[k] - x[k].mean(0)) / (len(k) - 1) for k in g
        ) / max(len(g), 1)
    S = S / len(L)
    d = len(S)
    S = (1 - shrink) * S + shrink * np.trace(S) / d * np.eye(d)
    w, V = np.linalg.eigh(S)
    return V / np.sqrt(w)


GET = dict(
    dino=lambda l: unit(l["dino"][:, 0]),
    patch=lambda l: unit(l["dino"][:, 1]),
    apple=lambda l: unit(l["whole"]),
)


def job(a):
    name, what, shrink = a
    P = [None] * len(L)
    for f in range(5):
        tr = [i for i in range(len(L)) if i % 5 != f]
        W = {}

        # the projection is fitted on one half and the weights on the other, both ways, so the weights see honest values
        def add(l, W, key):
            return [
                ((lambda x: x @ x.T)(unit(center(GET[g](l)) @ W[key][g])))[..., None]
                for g in GET
                if g in what
            ]

        if any(g in what for g in GET):
            for key, part in (("a", tr[::2]), ("b", tr[1::2]), ("all", tr)):
                W[key] = {g: within([L[i] for i in part], GET[g], shrink) for g in GET if g in what}

        def X(i, key):
            l = L[i]
            e = add(l, W, key) if W else []
            if "thing" in what:
                e.append(l["patches"])
            return dict(l, X=np.concatenate([l["X"][..., KEEP]] + e, -1).astype(np.float32))

        D = [X(i, "b" if n % 2 == 0 else "a") for n, i in enumerate(tr)]
        k = list(range(D[0]["X"].shape[-1]))
        m = fitw("logistic", D, k)
        for i in range(len(L)):
            if i % 5 == f:
                P[i] = prob(m, X(i, "all"), k)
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
    L, _ = pickle.load(open("g59.pkl", "rb"))
    for l in L:
        z = np.load(f'{HERE}seen/{l["name"]}.patches.npz')
        at = {n: i for i, n in enumerate(z["names"])}
        o = [at[os.path.basename(f)[:-4]] for f in l["files"]]
        l["patches"] = z["v"][np.ix_(o, o)]
    T = (
        [("kept so far", "", 0), ("+ same thing", "thing", 0)]
        + [(f"+ learned DINOv2, {s}", "dino", s) for s in (0.1, 0.3, 0.6)]
        + [(f"+ learned DINOv2 patches, {s}", "patch", s) for s in (0.3,)]
        + [(f"+ learned Apple, {s}", "apple", s) for s in (0.3,)]
        + [
            ("+ learned all three", "dino patch apple", 0.3),
            ("+ learned all three + same thing", "dino patch apple thing", 0.3),
        ]
    )
    base = None
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for name, P in ex.map(job, T):
            a = ap(L, P)
            base = a if base is None else base
            d = a - base
            tell(name, L, P)
            print(
                f"      pairs {a.mean():.3f}  {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f}) helps {(d>0).sum()} of {len(d)}",
                flush=True,
            )
