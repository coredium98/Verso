from select_model import *
from core import run_core
import pickle

if __name__ == "__main__":
    M = {r[0]: r for r in pickle.load(open("models.pkl", "rb"))}
    for kind, key in (("mac", ("mac", "logistic", None, 0)), ("win", ("win", "logistic", None, 0))):
        V = libs("validation", kind)
        prepare(V)
        m = M[key][-1]
        lr = m[-1]
        sc = m[0]
        w = lr.coef_[0] / sc.scale_
        print(
            kind,
            dict(zip(NAMES, w.round(2))),
            "start",
            round(float(lr.intercept_[0] - (w * sc.mean_).sum()), 2),
        )
        R = {c: [(l, likelihood(m, l, c)) for l in V] for c in CONDS}
        for cut in (0.5, 0.6, 0.64, 0.68, 0.72, 0.76, 0.8, 0.84, 0.88, 0.92, 0.95):
            print(
                cut,
                *(
                    f"{c} {t['found%']:.1f}/{t['wrong%']:.1f}"
                    for c in CONDS
                    for t in [total([score(l, cluster(p, 0, cut)) for l, p in R[c]])]
                ),
            )
        cut = M[key][4]
        for c in CONDS:
            print(
                " ",
                c,
                [
                    (l["name"][10:], s["right"], s["wrong"])
                    for l, p in R[c]
                    for s in [score(l, cluster(p, 0, cut))]
                ],
            )
        for core in ("old", "new"):
            for c in CONDS:
                show(
                    f"{core} {kind} {c}",
                    [score(l, g) for l, cc, s, g, ms in run_core(core, V, (c,))],
                )
