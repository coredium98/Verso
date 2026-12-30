"""Which clues tell an event: each one alone, then all of them without it. Cross-validation by photographer, dev only."""

from pairs import *
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import average_precision_score as AP


def data(part="dev"):
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(3) as ex:
        return [l for l in ex.map(lambda a: load(*a), people_of(part)) if l]


def table(L, cond="mixed"):
    out = []
    for l in L:
        i = np.triu_indices(len(l["label"]), 1)
        y = l["truth"][i]
        k = y >= 0
        out.append((clues(l, shuffled(l, cond))[i][k], y[k]))
    return out


def fit(kind, D, keep):
    X = np.concatenate([x[:, keep] for x, _ in D])
    Y = np.concatenate([y for _, y in D])
    W = np.concatenate([np.full(len(y), 1 / len(y)) for _, y in D])
    W = W / W.mean()
    if kind == "logistic":
        m = make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=1000))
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


def cv(kind, D, names, folds=5):
    keep = [NAMES.index(n) for n in names]
    r = np.zeros(len(D))
    for f in range(folds):
        m = fit(kind, [d for i, d in enumerate(D) if i % folds != f], keep)
        for i, (x, y) in enumerate(D):
            if i % folds == f:
                r[i] = AP(y, m.predict_proba(x[:, keep])[:, 1])
    return r


if __name__ == "__main__":
    L = data()
    D = table(L)
    print(
        len(L),
        "photographers",
        sum(len(l["label"]) for l in L),
        "photos, chance %.3f" % np.mean([y.mean() for _, y in D]),
    )
    everything = [n for n in NAMES if n != "near"]
    full = cv("logistic", D, everything)
    print(
        f'everything  {full.mean():.3f}   trees {cv("trees",D,everything).mean():.3f}   only the picture {cv("logistic",D,["whole"]).mean():.3f}'
    )
    for g, ns in GROUPS.items():
        if g == "neighbors":
            continue
        a = cv("logistic", D, ns)
        w = cv("logistic", D, [n for n in everything if n not in ns])
        d = full - w
        print(
            f"{g:14s} alone {a.mean():.3f}   lost without it {d.mean():+.3f}  (helps {(d>0).sum()} of {len(d)})",
            flush=True,
        )
