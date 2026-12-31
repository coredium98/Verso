"""What a saved result knows about age: errors with their direction, and the same person at two moments.

python3 check.py fold-*.npy"""

import sys

import numpy as np

from age import *
from models import WORK

a = np.load(WORK + "study8/cut/adults.npz")
age, who, year = a["age"], a["who"], a["year"]
BANDS = ((18, 25), (25, 35), (35, 50), (50, 65), (65, 100))
print(
    "faces, people for each range",
    [
        (int(((age >= l) & (age < h)).sum()), len(set(who[(age >= l) & (age < h)])))
        for l, h in BANDS
    ],
)
old_young = (age < 40) & (year < 1990)
new_young = (age < 40) & (year >= 2010)
print("under 40: before 1990", old_young.sum(), "after 2010", new_young.sum())
for f in sys.argv[1:]:
    p = np.load(f)
    g = middle(p) + 0.5
    s = surprise(p, age)
    even = np.mean([s[(age >= l) & (age < h)].mean() for l, h in BANDS])
    lean = " ".join(f"{np.median((g - age)[(age >= l) & (age < h)]):+5.1f}" for l, h in BANDS)
    i, j = np.triu_indices(len(age), 1)
    k = (who[i] == who[j]) & (np.abs(age[i] - age[j]) >= 10)
    i, j = i[k], j[k]
    slope = (g[j] - g[i]) / (age[j] - age[i]) * 10
    print(
        f"{f[5:-4]:24s} even surprise {even:.3f} lean {lean} | same person: right order {100*(slope > 0).mean():3.0f} %, {np.median(slope):4.1f} for 10 years | under 40, old photos {np.median((g - age)[old_young]):+5.1f}, new {np.median((g - age)[new_young]):+5.1f}"
    )
