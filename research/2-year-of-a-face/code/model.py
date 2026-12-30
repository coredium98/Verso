"""Candidates that turn faces into a likelihood for each year. Fitted by person."""

from facelib import *
from scipy.optimize import minimize


def setup(L, seeds=(0, 1, 2), dated=10):
    E = {p["path"]: p["e"] for q in L["people"] for p in q["photos"]}
    out = []
    for s in seeds:
        for c in cases(L, dated, False, s):
            own = [x for x in c["photos"] if x["year"] and x["name"] == f"Person {c['person']}"]
            lo = min(x["year"] for x in c["photos"] if x["year"]) - 10
            out.append(
                dict(
                    person=c["person"],
                    year=c["year"],
                    lo=max(1820, lo),
                    t=E[c["target"]],
                    e=np.stack([E[x["path"]] for x in own]),
                    y=np.array([x["year"] for x in own], float),
                )
            )
    return out


def direction(L, ids, lam):
    X, Y = [], []
    for q in L["people"]:
        if q["id"] in ids:
            e = np.stack([p["e"] for p in q["photos"]])
            y = np.array([p["year"] for p in q["photos"]], float)
            X.append(e - e.mean(0))
            Y.append(y - y.mean())
    X, Y = np.concatenate(X), np.concatenate(Y)
    K = X @ X.T
    return X.T @ np.linalg.solve(K + lam * np.eye(len(K)), Y)


def votes(c, th, w=None):
    """Same form as today: the closest faces vote for their years."""
    T, sig, doubt = np.exp(th[0]), np.exp(th[1]), 1 / (1 + np.exp(-th[2]))
    s = c["e"] @ c["t"]
    k = max(3, int(np.ceil(np.sqrt(len(s)))))
    o = np.argsort(-s)[:k]
    a = np.exp((s[o] - s[o[0]]) / T)
    a /= a.sum()
    ys = np.arange(c["lo"], 2027)
    g = np.exp(-0.5 * ((ys[:, None] - c["y"][o]) / sig) ** 2) / (sig * 2.5066)
    p = g @ a
    p = p / max(p.sum(), 1e-9)
    return doubt / len(ys) + (1 - doubt) * p


def gp(c, th, w=None):
    """Years follow the faces smoothly: alike faces, near years. Far from every face, the answer gets wide."""
    amp, length, noise, doubt = (
        np.exp(th[0]),
        np.exp(th[1]),
        np.exp(th[2]),
        1 / (1 + np.exp(-th[3])),
    )
    lin = np.exp(th[4]) if w is not None else 0
    e, t = c["e"], c["t"]
    k = lambda S: amp**2 * np.exp(-(1 - S) / length)
    y = c["y"]
    n = len(y)
    K = k(e @ e.T) + noise**2 * np.eye(n) + 400
    ks = k(e @ t) + 400
    m = y.mean()
    r = y - m
    if w is not None:
        a, b = e @ w, float(t @ w)
        mu = a.mean()
        r = r - lin * (a - mu)
        shift = lin * (b - mu)
    else:
        shift = 0
    s = np.linalg.solve(K, np.c_[r, ks])
    mean = m + shift + ks @ s[:, 0]
    var = amp**2 + 400 + noise**2 - ks @ s[:, 1]
    ys = np.arange(c["lo"], 2027)
    p = np.exp(-0.5 * (ys - mean) ** 2 / var)
    p = p / max(p.sum(), 1e-9)
    return doubt / len(ys) + (1 - doubt) * p


KINDS = dict(
    votes=(votes, [-3, 1, -1.4], None),
    gp=(gp, [2.5, -0.7, 1.3, -3], None),
    **{f"gp+age {l}": (gp, [2.5, -0.7, 1.3, -3, -0.5], l) for l in (1, 3, 10)},
)


def nll(th, C, f, w):
    pen = 0.01 * np.sum(np.square(th))
    by = {}
    for c in C:
        p = f(c, th, w[c["person"]] if w else None)
        i = c["year"] - c["lo"]
        by.setdefault(c["person"], []).append(-np.log(p[i]) if 0 <= i < len(p) else 9.0)
    return float(np.mean([np.mean(v) for v in by.values()])) + pen


def leave_out(L, ids, lam):
    """The direction used for one person never saw this person."""
    return {i: direction(L, [j for j in ids if j != i], lam) for i in ids}


def fit(L, C, ids, name):
    f, th, lam = KINDS[name]
    w = leave_out(L, ids, lam) if lam else None
    C = [c for c in C if c["person"] in ids]
    return minimize(
        nll, th, (C, f, w), method="Nelder-Mead", options=dict(maxiter=250, xatol=0.02, fatol=0.002)
    ).x


def period(p, lo, conf=0.8, longest=20):
    s = np.r_[0, np.cumsum(p)]
    for n in range(1, longest + 1):
        h = s[n:] - s[:-n]
        k = int(h.argmax())
        if h[k] >= conf * s[-1]:
            return dict(
                earliestYear=lo + k,
                latestYear=lo + k + n - 1,
                bestYear=lo + k + int(p[k : k + n].argmax()),
            )


def rate(C, P):
    out = []
    for c, p in zip(C, P):
        r = period(p, c["lo"])
        y = c["year"]
        out.append(
            dict(person=c["person"], answer=0, score=2026 - c["lo"] + 1 + 10 * max(0, c["lo"] - y))
            if r is None
            else dict(
                person=c["person"],
                answer=1,
                right=int(r["earliestYear"] <= y <= r["latestYear"]),
                length=r["latestYear"] - r["earliestYear"] + 1,
                error=abs(r["bestYear"] - y),
                score=r["latestYear"]
                - r["earliestYear"]
                + 1
                + 10 * max(0, r["earliestYear"] - y, y - r["latestYear"]),
            )
        )
    return out


def job(a):
    kind, name = a
    L = people("train", kind)
    C = setup(L)
    ids = [q["id"] for q in L["people"]]
    f, _, lam = KINDS[name]
    R = []
    ll = []
    for k in range(5):
        out = ids[k::5]
        tr = [i for i in ids if i not in out]
        th = fit(L, C, tr, name)
        w = direction(L, tr, lam) if lam else None
        H = [c for c in C if c["person"] in out]
        P = [f(c, th, w) for c in H]
        R += rate(H, P)
        ll += [
            -np.log(p[c["year"] - c["lo"]]) if 0 <= c["year"] - c["lo"] < len(p) else 9.0
            for c, p in zip(H, P)
        ]
    return kind, name, float(np.mean(ll)), R


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor

    with ProcessPoolExecutor(5) as ex:
        for kind, name, ll, R in ex.map(job, [(k, n) for k in ("mac", "win") for n in KINDS]):
            show(f"{kind} {name} loss {ll:.2f}", R)
