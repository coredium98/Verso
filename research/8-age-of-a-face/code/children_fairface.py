"""Children of FairFace that the model never saw. Their ages are opinions: this checks for a fault, it proves nothing.

python3 children_fairface.py <siglip|vision>"""

import sys

import numpy as np

from age import *
from last import load

about, own, far, ranges = load(sys.argv[1])
part = np.random.default_rng(0).permutation(len(far)) % 5 == 0
age = about["age"]
m = Age(0.01).fit(np.concatenate([own, far[~part]]), np.concatenate([labels(np.maximum(age - 1, 0), age), labels(*ranges[~part].T)]), np.r_[np.full(len(own), 40.0), np.ones((~part).sum())])  # fmt: skip
g, r = middle(m.likelihood(far[part])), ranges[part]
print(sys.argv[1])
for low in (0, 3, 10, 20, 30, 60):
    q = r[:, 0] == low
    print(
        f"   judged {low} to {r[q][0, 1]}: {q.sum()} faces, estimated {np.percentile(g[q], 25):.0f} to {np.percentile(g[q], 75):.0f} for half of them, under 18 for {100*(g[q] < 18).mean():.0f} %"
    )
