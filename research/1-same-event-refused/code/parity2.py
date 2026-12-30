"""The real core against the study on validation, with the chosen weights."""

from core import *
from feats import *

C = json.load(open("chosen.json"))
KEYS = ("wanted", "right")
L = [load(n, w, s, k) for k in ("mac", "win") for n, w, s in new_libraries("validation")]
R = run_core("dev", L, ("mixed", "mostly", "order"))
same = 0
for kind in ("mac", "win"):
    for c in ("mixed", "mostly", "order"):
        show(f"{kind} {c}", [score(l, g) for l, cc, s, g, ms in R if cc == c and l["kind"] == kind])
for l, c, s, g, ms in R:
    m = C[l["kind"]]
    v = np.array([m["weights"][n] for n in NAMES])
    p = 1 / (1 + np.exp(-(m["start"] + features(l, c) @ v)))
    mine = cluster((p + p.T) / 2, 0, m["cut"])
    a, b = ({tuple(sorted(x)) for x in q} for q in (mine, g))
    same += a == b
print("same groups", same, "of", len(R))
