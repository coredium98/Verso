"""Judges a set of clues on the groups it makes. Photographers are never in their own training."""

from forward import *
from scipy.cluster.hierarchy import linkage, fcluster
from scipy.spatial.distance import squareform
import datetime

CUTS = np.round(np.arange(0.3, 0.99, 0.02), 2)


def place_pairs(l):
    n = len(l["label"])
    out = np.zeros((n, n), bool)
    g = l["gps"]
    for a in range(n):
        for b in range(a + 1, n):
            if (
                g[a]
                and g[b]
                and l["truth"][a, b] == 0
                and 111.2
                * math.hypot(
                    g[a][0] - g[b][0], (g[a][1] - g[b][1]) * math.cos(math.radians(g[a][0]))
                )
                < 1
            ):
                out[a, b] = out[b, a] = True
    return out


def full(l, cond="mixed"):
    l["X"] = clues(l, shuffled(l, cond))
    l["return"] = place_pairs(l)
    t = l["truth"]
    s = l["X"][..., NAMES.index("whole")]
    neg = t == 0
    l["hard"] = neg & ((s >= np.quantile(s[neg], 0.95)) | l["return"]) if neg.any() else neg
    return l


def fitw(kind, L, keep, hard=1, C=0.1):
    X = []
    Y = []
    W = []
    for l in L:
        i = np.triu_indices(len(l["label"]), 1)
        y = l["truth"][i]
        k = y >= 0
        w = np.where(l["hard"][i][k], hard, 1.0)
        X.append(l["X"][i][k][:, keep])
        Y.append(y[k])
        W.append(w / w.sum())
    X, Y, W = map(np.concatenate, (X, Y, W))
    W = W / W.mean()
    if kind == "logistic":
        m = make_pipeline(StandardScaler(), LogisticRegression(C=C, max_iter=1000))
        m.fit(X, Y, logisticregression__sample_weight=W)
    else:
        m = HistGradientBoostingClassifier(
            max_iter=150,
            learning_rate=0.06,
            max_leaf_nodes=12,
            min_samples_leaf=200,
            l2_regularization=5,
        )
        m.fit(X, Y, sample_weight=W)
    return m


def prob(m, l, keep):
    n = len(l["label"])
    p = m.predict_proba(l["X"][..., keep].reshape(n * n, -1))[:, 1].reshape(n, n)
    return (p + p.T) / 2


def cut(p, c, fewest=3):
    d = 1 - p.copy()
    np.fill_diagonal(d, 0)
    lab = fcluster(linkage(squareform((d + d.T) / 2, checks=False), "average"), 1 - c, "distance")
    size = np.bincount(lab)
    return np.where(size[lab] >= fewest, lab, -np.arange(1, len(lab) + 1))


def judge(l, lab):
    i = np.triu_indices(len(lab), 1)
    same = (lab[:, None] == lab[None])[i]
    t = l["truth"][i]
    return np.array(
        [
            (same & (t == 1)).sum(),
            (same & (t == 0)).sum(),
            (t == 1).sum(),
            (same & (t == 0) & l["return"][i]).sum(),
        ]
    )


def oof(kind, L, keep, hard=1, folds=5):
    P = [None] * len(L)
    for f in range(folds):
        m = fitw(kind, [l for i, l in enumerate(L) if i % folds != f], keep, hard)
        for i, l in enumerate(L):
            if i % folds == f:
                P[i] = prob(m, l, keep)
    return P


def curve(L, P):
    return {c: np.array([judge(l, cut(p, c)) for l, p in zip(L, P)]) for c in CUTS}


def rates(J):
    s = J.sum(0)
    each = [a[1] / (a[0] + a[1]) for a in J if a[0] + a[1]]
    return (
        100 * s[0] / max(s[2], 1),
        100 * s[1] / max(s[0] + s[1], 1),
        100 * np.mean(each) if each else 0.0,
    )


def best(cur, limit=8):
    good = None
    for c in sorted(cur, reverse=True):
        f, w, e = rates(cur[c])
        if w <= limit and e <= limit:
            good = (c, f, w, e)
        else:
            break
    return good


def tell(name, L, P):
    cur = curve(L, P)
    b = best(cur)
    print(
        f"{name:36s}",
        "most found with 8 % wrong: "
        + (
            f"{b[1]:.1f} % (wrong {b[2]:.1f} %, each photographer the same {b[3]:.1f} %, threshold {b[0]})"
            if b
            else "none"
        ),
        "| at .5 .7 .9:",
        " ".join("%.0f/%.0f" % rates(cur[c])[:2] for c in (0.5, 0.7, 0.9)),
        flush=True,
    )
    return b


def main_try(a):
    name, kind, gs, hard, L = a
    return name, oof(kind, L, [NAMES.index(n) for n in cols(gs)], hard)


if __name__ == "__main__":
    L = [full(l) for l in data() + data("train")]
    print(len(L), "photographers")
    every = [g for g in G if g not in ("faces", "outfits")]
    T = [
        ("Apple picture only", "logistic", ["picture"], 1, L),
        ("DINOv2 only", "logistic", ["dino"], 1, L),
        ("all clues", "logistic", G, 1, L),
        ("all clues, hard x3", "logistic", G, 3, L),
        ("all clues, hard x10", "logistic", G, 10, L),
        ("all without faces, outfits", "logistic", every, 1, L),
        ("trees", "trees", G, 1, L),
        ("trees, hard x3", "trees", G, 3, L),
    ]
    with ProcessPoolExecutor(4) as ex:
        for name, P in ex.map(main_try, T):
            tell(name, L, P)
