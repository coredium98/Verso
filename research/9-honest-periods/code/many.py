"""Does an answer stay honest when a person has many dated photos? Ten copies stand for ten photos of the same months.

Each copy looks like its photo as much as two photos of one event do (0.75 on average). 5 % of the dates are wrong.
python3 many.py <form> <teachers> ..."""

import sys
from concurrent.futures import ProcessPoolExecutor

from tune import *


def crowded(c, times, chance):
    """The likeness of each pair gets lower between copies, and stays the one of a real photo."""
    n = len(c["y"])
    own = np.repeat(np.arange(n), times)
    K = c["K"][np.ix_(own, own)] * 0.75
    k = c["k"][own] * np.sqrt(0.75)
    np.fill_diagonal(K, 1.0)
    y = np.repeat(c["y"], times)
    return c | dict(K=K, k=k, y=np.where(chance.random(len(y)) < 0.05, 2019.0, y))


def run(job):
    kind, form, teachers = job
    C = cases(kind, (0,))
    span, wrong = lives(C), with_wrong_dates(cases(kind))
    ids, least = sorted(span), {"long": 25, "middle": 15, "all": 0}[teachers]
    lines = []
    for times in (1, 3, 10):
        chance = np.random.default_rng(4)
        M = [crowded(c, times, chance) for c in C] if times > 1 else with_wrong_dates(C)
        p = np.zeros((len(C), len(YEARS)))
        for k in range(5):
            out = set(ids[k::5])
            key = (kind, form, teachers, k)
            th = LEARNED.get(key)
            if th is None:
                th = LEARNED[key] = fit([c for c in wrong if c["who"] not in out and span[c["who"]] >= least], form)  # fmt: skip
            at = [i for i, c in enumerate(C) if c["who"] in out]
            H = [M[i] for i in at]
            p[at] = predict(H, batches(H), th, form)
        at = [i for i, c in enumerate(C) if span[c["who"]] >= 25]
        lines.append(f"   {10 * times:3d} photos: {table([M[i] for i in at], p[at])}")
    return f"{kind} {form} {teachers}, long lives", lines


LEARNED = {}
if __name__ == "__main__":
    jobs = [(k, *f.split()) for k in ("win", "mac") for f in sys.argv[1:]]
    with ProcessPoolExecutor(6) as ex:
        for name, lines in ex.map(run, jobs):
            print(name, *lines, sep="\n", flush=True)
