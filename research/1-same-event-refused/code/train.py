"""Fits on some photographers and scores the groups on others. Never reads the test photos."""

import sys, warnings

warnings.filterwarnings("ignore")
from feats import *
from proj import whiten
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

CONDS = ("mixed", "mostly", "order")


def pairs(libs, conds=CONDS):
    """Each photographer weighs the same, and so do the two kinds of pairs' natural shares."""
    X, Y, W = [], [], []
    for l in libs:
        iu = np.triu_indices(len(l["label"]), 1)
        t = l["truth"][iu]
        k = t >= 0
        for c in conds:
            X.append(features(l, c, 1, l["st"])[iu][k])
            Y.append(t[k])
            W.append(np.full(k.sum(), 1 / k.sum()))
    W = np.concatenate(W)
    return np.concatenate(X), np.concatenate(Y), W / W.mean()


def model(kind, param):
    if kind == "logistic":
        return (
            make_pipeline(StandardScaler(), LogisticRegression(C=param, max_iter=2000)),
            "logisticregression__sample_weight",
        )
    leaves, rate = param
    return (
        HistGradientBoostingClassifier(
            max_leaf_nodes=leaves,
            learning_rate=rate,
            max_iter=150,
            min_samples_leaf=200,
            l2_regularization=5,
            random_state=0,
        ),
        "sample_weight",
    )


def fit(libs, kind, param):
    X, Y, W = pairs(libs)
    m, w = model(kind, param)
    m.fit(X, Y, **{w: W})
    return m


def likelihood(m, l, cond, seed=0):
    f = features(l, cond, seed, l["st"])
    n = len(f)
    p = m.predict_proba(f.reshape(n * n, -1))[:, 1].reshape(n, n)
    return (p + p.T) / 2


CUTS = np.round(np.arange(0.2, 0.98, 0.02), 3)


def curve(items):
    """items: (collection, likelihood). Totals for each threshold."""
    return {c: total([score(l, cluster(p, 0, c)) for l, p in items]) for c in CUTS}


def best(cv, limit=8.0):
    ok = [(v["found%"], c) for c, v in cv.items() if v["wrong%"] <= limit]
    return max(ok) if ok else (0, float(CUTS[-1]))


def prepare(libs, project=None):
    for l in libs:
        l["st"] = static(l, project)
