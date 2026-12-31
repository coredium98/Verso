"""Is a gain real? People are drawn again 10,000 times. Below zero, the first one is better.

python3 gain.py <model> <first.npy> <second.npy>"""

import sys

import numpy as np

from age import *
from learn import BANDS
from learn_old import load

about = load(sys.argv[1])[0]
age, who, year = about["age"], about["who"], about["year"]
names, at = np.unique(who, return_inverse=True)
p = [np.load(f) for f in sys.argv[2:4]]
s = surprise(p[0], age) - surprise(p[1], age)
e = np.abs(middle(p[0]) + 0.5 - age) - np.abs(middle(p[1]) + 0.5 - age)
w = np.zeros(len(age))
for l, h in BANDS:  # Each range of age counts the same.
    w[(age >= l) & (age < h)] = 1 / ((age >= l) & (age < h)).sum() / len(BANDS)
old = ((age < 40) & (year < 1990)).astype(float)
draw = np.random.default_rng(0).multinomial(len(names), np.ones(len(names)) / len(names), 10000)
for name, v, k in (
    ("surprise", s, w),
    ("error in years", e, w),
    ("error, under 40 before 1990", e, old),
):
    top, low = np.bincount(at, v * k, len(names)), np.bincount(at, k, len(names))
    b = (draw @ top) / np.maximum(draw @ low, 1e-9)
    print(
        f"   {name:28s} {top.sum()/low.sum():+.2f} ({np.percentile(b, 2.5):+.2f} to {np.percentile(b, 97.5):+.2f})"
    )
