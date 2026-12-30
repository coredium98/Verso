"""The core must find the same groups as the study, with the same weights."""

from core import *
from feats import *

W = dict(
    mac=(-2.79, [0.98, 0.58, 0.03, 0.67, 1.13, -0.95, 0.18, -0.53, -1.33, 5.74], 0.78),
    win=(-2.79, [0.2, 0.8, 0.3, 0, 1.13, -0.95, 0.18, -0.53, -1.33, 5.74], 0.84),
)
L = [load(n, w, s, k) for k in ("mac", "win") for n, w, s in old_libraries()]
R = run_core("dev", L, ("mixed", "order"))
same = 0
for l, c, s, g, ms in R:
    f = features(l, c)
    b, w, cut = W[l["kind"]]
    k = [
        NAMES.index(n)
        for n in (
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
        )
    ]
    p = 1 / (1 + np.exp(-(b + f[..., k] @ np.array(w) - f[..., NAMES.index("border")])))
    mine = cluster((p + p.T) / 2, 0, cut)
    a, b = ({tuple(sorted(x)) for x in q} for q in (mine, g))
    same += a == b
    if a != b:
        print(
            l["name"], l["kind"], c, "only study", sorted(a - b)[:2], "only core", sorted(b - a)[:2]
        )
print("same groups in", same, "of", len(R), "slowest", max(r[4] for r in R), "ms")
