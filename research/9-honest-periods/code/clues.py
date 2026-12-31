"""How often "same scene" and "same event" hold the true year, on training. python3 clues.py <mac|win> [NAME=value ...]"""

import sys

from core import *

system, *knobs = sys.argv[1:]
knobs = dict(k.split("=") for k in knobs)

seen = {}
for part in ("training", "validation", "exam"):
    L = library(part, system, "next")
    cases = cases_of(L, part, True)
    for c, f in zip(cases, ask("next", L, cases, knobs)):
        dated = [p["year"] for p in c["photos"] if p["year"]]
        possible = any(abs(y - c["year"]) <= 1 for y in dated)
        kinds = {k[0]: k for k in f["clues"]}
        for name, k in kinds.items():
            if name not in ("scene", "event"):
                continue
            ok = k[1] - 1 <= c["year"] <= k[2] + 1
            both = "both" if {"scene", "event"} <= set(kinds) else "alone"
            for key in ((name, "all"), (name, both), (name, f"{min(k[4], 3)} photos"), (name, "people of 4 or less") if False else (name, part)):  # fmt: skip
                seen.setdefault(key, []).append((ok, possible, k[2] - k[1] <= 2))
        seen.setdefault(("cases", part), []).append((0, possible, 0))
print(system, knobs)
for key, v in sorted(seen.items()):
    v = np.array(v, float)
    tight = v[:, 2] > 0
    print(f"   {key[0]:6s} {key[1]:20s} {len(v):5d} | holds the year {100*v[:,0].mean():3.0f} % | within 3 years: {tight.sum():4d}, right {100*v[tight,0].mean() if tight.any() else 0:3.0f} % | a dated photo within 1 year exists {100*v[:,1].mean():3.0f} %")  # fmt: skip
