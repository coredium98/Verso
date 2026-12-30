from core import *
from concurrent.futures import ThreadPoolExecutor

L = [load(n, w, s, k) for k in ("mac", "win") for n, w, s in old_libraries()]
with ThreadPoolExecutor(2) as ex:
    R = dict(
        zip(
            ("old", "new"),
            ex.map(lambda v: run_core(v, L, ("mixed", "order", "mostly")), ("old", "new")),
        )
    )
for k in ("mac", "win"):
    for c in ("mixed", "mostly", "order"):
        for v, n in (("old", "1.31.0"), ("new", "1.32.0")):
            show(
                f"{k} {c} {n}",
                [score(l, g) for l, cc, s, g, ms in R[v] if cc == c and l["kind"] == k],
            )
