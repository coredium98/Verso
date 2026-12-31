"""Margins of error, the correction for one person, and gains, from the estimates of last.py.

python3 margins.py margins <model> <file.npy>
python3 margins.py person <model> <file.npy>
python3 margins.py gain <model> <first.npy> <second.npy>       below zero, the first one is better"""

import sys

import numpy as np

from age import *
from last import load
from learn import BANDS, groups

RANGES = (
    ("0 to 12", 0, 13),
    ("13 to 17", 13, 18),
    ("18 to 34", 18, 35),
    ("35 to 59", 35, 60),
    ("60 and more", 60, 101),
)
HELD = np.r_[np.arange(0.5, 0.98, 0.02), 0.98, 0.99, 0.995, 0.999]
ENOUGH = 20


def drawn(who, rows=10000):
    names, at = np.unique(who, return_inverse=True)
    return (
        at,
        len(names),
        np.random.default_rng(0).multinomial(len(names), np.ones(len(names)) / len(names), rows),
    )


def interval(who, v, k):
    """The mean of v with the weights k, and its 95 % interval over people."""
    at, n, draw = drawn(who)
    top, low = np.bincount(at, v * k, n), np.bincount(at, k, n)
    b = (draw @ top) / np.maximum(draw @ low, 1e-9)
    return top.sum() / low.sum(), *np.nanpercentile(b, [2.5, 97.5])


def each_person(who):
    """The photos of one person share one voice."""
    _, at, n = np.unique(who, return_inverse=True, return_counts=True)
    return 1 / n[at]


def tables(p, age):
    """For each part of the likelihood held: if the range is right, and its length."""
    right, long = np.zeros((len(HELD), len(p)), bool), np.zeros((len(HELD), len(p)))
    for i, h in enumerate(HELD):
        r = shortest(p, h)
        right[i] = (age >= r[:, 0]) & (age - 1 <= r[:, 1])
        long[i] = r[:, 1] - r[:, 0] + 1
    return right, long


def smallest(right, who, wanted):
    if not len(who):
        return len(HELD) - 1
    w = each_person(who)
    share = (right * w).sum(1) / w.sum()
    ok = np.flatnonzero(share >= wanted)
    return int(ok[0]) if len(ok) else len(HELD) - 1


def set_margins(right, who, place, wanted=0.85):
    everyone = smallest(right, who, wanted)
    out = []
    for k in range(len(RANGES)):
        m = place == k
        own = smallest(right[:, m], who[m], wanted)
        out.append(
            own if len(set(who[m])) >= ENOUGH else max(own, everyone) if m.any() else everyone
        )
    return np.array(out)


def margins(about, p):
    age, who = about["age"], about["who"]
    guess = middle(p)
    place = np.array([next(k for k, (_, l, h) in enumerate(RANGES) if l <= g < h) for g in guess])
    right, long = tables(p, age)
    fold, rows = groups(who, 1), np.arange(len(age))
    level = np.zeros(len(age), int)
    for k in range(5):
        t = fold != k
        level[~t] = set_margins(right[:, t], who[t], place[t])[place[~t]]
    ok, years = right[level, rows], long[level, rows]
    final = set_margins(right, who, place)
    w = each_person(who)
    print(
        "   estimated      faces people | right (95 %)          median length | part of the likelihood held"
    )
    for k, (name, _, _) in enumerate(RANGES):
        m = place == k
        if m.any():
            a, b, c = interval(who[m], ok[m].astype(float), each_person(who[m]))
            print(
                f"   {name:12s} {m.sum():6d} {len(set(who[m])):6d} | {100*a:3.0f} % ({100*b:.0f} to {100*c:.0f}) {np.median(years[m]):16.0f}          | {HELD[final[k]]:.3f}"
            )
    a, b, c = interval(who, ok.astype(float), w)
    print(
        f"   everyone     {len(age):6d} {len(set(who)):6d} | {100*a:3.0f} % ({100*b:.0f} to {100*c:.0f}) {np.median(years):16.0f}"
    )
    for name, m in (
        ("under 40 before 1990", (age < 40) & (age >= 18) & (about["year"] < 1990)),
        ("black and white", about["gray"]),
        ("color", ~about["gray"]),
        ("under 18", age < 18),
        ("50 and older", age >= 50),
    ):
        a, b, c = interval(who[m], ok[m].astype(float), each_person(who[m]))
        print(
            f"   true: {name:22s} {m.sum():4d} faces, {len(set(who[m]))} people: right {100*a:.0f} % ({100*b:.0f} to {100*c:.0f}), length {np.median(years[m]):.0f}"
        )


def person(about, p):
    """The other dated photos of someone tell how much older or younger than their age they look.

    Each photo is tried with 20 draws of dated photos, and its error is the mean of the 20 errors.
    """
    age, who, year = about["age"], about["who"], about["year"]
    miss = age - (middle(p) + 0.5)
    fold = groups(who, 1)
    for far in (0, 5):
        print(
            f"   dated photos at {far} years or more from the photo"
            if far
            else "   any other dated photo"
        )
        for n in (1, 3, 5, 10):
            rng, given, at = np.random.default_rng(0), [], []
            for i in range(len(age)):
                others = np.flatnonzero(
                    (who == who[i])
                    & (np.arange(len(age)) != i)
                    & (np.abs(year - year[i]) >= max(far, 1))
                )
                if len(others) >= n:
                    given.append([np.median(miss[rng.choice(others, n, False)]) for _ in range(20)])
                    at.append(i)
            at, given = np.array(at), np.array(given)
            parts = np.linspace(0, 1, 21)
            part = np.zeros(len(at))
            for k in range(5):
                t = fold[at] != k
                w = each_person(who[at][t])
                part[~t] = parts[
                    np.argmin(
                        [
                            (w * np.abs(miss[at][t, None] - c * given[t]).mean(1)).sum()
                            for c in parts
                        ]
                    )
                ]
            before, after = np.abs(miss[at]), np.abs(
                miss[at][:, None] - part[:, None] * given
            ).mean(1)
            a, b, c = interval(who[at], after - before, each_person(who[at]))
            w = each_person(who[at])
            print(
                f"     {n:2d} dated: {len(at)} photos of {len(set(who[at]))} people, part taken {part.mean():.2f}, mean error {(before*w).sum()/w.sum():.1f} -> {(after*w).sum()/w.sum():.1f}, change {a:+.2f} ({b:+.2f} to {c:+.2f})"
            )


def gain(about, p, q):
    age, who, year = about["age"], about["who"], about["year"]
    s = surprise(p, age) - surprise(q, age)
    e = np.abs(middle(p) + 0.5 - age) - np.abs(middle(q) + 0.5 - age)
    even = np.zeros(len(age))
    for l, h in BANDS:
        even[(age >= l) & (age < h)] = 1 / ((age >= l) & (age < h)).sum()
    young = ((age >= 18) & (age < 40) & (year < 1990)).astype(float)
    for name, v, k in (
        ("surprise, adults", s, even),
        ("error, adults", e, even),
        ("error, under 40 before 1990", e, young),
        ("surprise, under 18", s, (age < 18).astype(float)),
        ("error, under 18", e, (age < 18).astype(float)),
    ):
        a, b, c = interval(who, v, k)
        print(f"   {name:28s} {a:+.2f} ({b:+.2f} to {c:+.2f})")


if __name__ == "__main__":
    about = load(sys.argv[2])[0]
    globals()[sys.argv[1]](about, *map(np.load, sys.argv[3:]))
