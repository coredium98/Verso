from select_model import *
from core import run_core

KEEP = [
    "scene",
    "palette",
    "restored",
    "words",
    "same_clothes",
    "changed_clothes",
    "same_person",
    "monochrome",
    "shape",
    "near",
]


def limits(R):
    b = None
    for c in np.round(np.arange(0.99, 0.3, -0.01), 2):
        t = {k: total([score(l, cluster(p, 0, c)) for l, p in R[k]]) for k in CONDS}
        if t["mixed"]["wrong%"] > 8 or t["mostly"]["wrong%"] > 10 or t["order"]["wrong%"] > 10:
            break
        if b is None or t["mixed"]["found%"] > b[0]:
            b = (t["mixed"]["found%"], float(c), t)
    return b


if __name__ == "__main__":
    M = {r[0]: r for r in pickle.load(open("models.pkl", "rb"))}
    out = {}
    for kind in ("mac", "win"):
        V = libs("validation", kind)
        m = M[(kind, "logistic", None, 0)][-1]
        w = m[-1].coef_[0] / m[0].scale_
        b = float(m[-1].intercept_[0] - (w * m[0].mean_).sum())
        w = dict(zip(NAMES, w))
        w["border"] = -1.0
        w = {k: round(float(v), 3) for k, v in w.items()}
        b = round(b, 3)
        v = np.array([w[n] for n in NAMES])
        prepare(V)
        P = lambda l, c: (lambda p: (p + p.T) / 2)(
            1 / (1 + np.exp(-(b + features(l, c, 0, l["st"]) @ v)))
        )
        f, cut, t = limits({c: [(l, P(l, c)) for l in V] for c in CONDS})
        out[kind] = dict(start=b, weights=w, cut=cut)
        print(
            kind,
            "start",
            b,
            [w[k] for k in KEEP],
            "cut",
            cut,
            *(f"{c} {t[c]['found%']:.1f}/{t[c]['wrong%']:.1f}" for c in CONDS),
        )
    json.dump(out, open("chosen.json", "w"), indent=1)
