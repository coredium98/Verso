"""Checks the remarks of the second outside review. Trains nothing.

It counts again the predictions that check.py of study 3 saved, on training photographers only.
Run check.py first: it writes g71.pkl, check.pkl and app71.pkl.
"""

from check import *

SPLITS = range(6)
WRONG = 10
r = np.random.default_rng(1)


def counts(l, lab):
    """Right, wrong and true links, links nobody can judge (same day, next day), misplaced, grouped."""
    i = np.triu_indices(len(lab), 1)
    same, t = (lab[:, None] == lab[None])[i], l["truth"][i]
    days = np.abs(l["day"][:, None] - l["day"][None])[i]
    groups = [np.flatnonzero(lab == q) for q in np.unique(lab[lab > 0])]
    unknown = same & (t == -1)
    return [
        (same & (t == 1)).sum(),
        (same & (t == 0)).sum(),
        (t == 1).sum(),
        (unknown & (days == 0)).sum(),
        (unknown & (days == 1)).sum(),
        sum(len(m) - np.bincount(l["label"][m]).max() for m in groups),
        sum(map(len, groups)),
    ]


def found(s):
    return 100 * s[..., 0] / s[..., 2]


def wrong(s):
    return 100 * s[..., 1] / np.maximum(s[..., 0] + s[..., 1], 1)


def draw(times, people):
    """How many times each photographer is drawn."""
    return r.multinomial(people, np.ones(n) / n, size=times).astype(float)


def total(W, X):
    return np.einsum("dn,...nk->d...k", W, X)


def gain(W, new, old):
    """95 % interval of the gain in links found, for each draw."""
    wanted, d = new[:, 2], new[:, 0] - old[:, 0]
    t = W @ wanted
    g = (W @ d) / t
    e = np.sqrt((W * (d[None] - g[:, None] * wanted[None]) ** 2).sum(1)) / t
    return 100 * (g - 1.96 * e), 100 * (g + 1.96 * e)


def choose(how, limit, people, times=1000):
    """Index of the threshold chosen on so many photographers, for each draw. -1 when there is none."""
    W = draw(times, people)
    if how == "learn then test":
        # A version with the central limit theorem: is wrong - 10 % of the proposed links below zero?
        x = J[..., 1] - WRONG / 100 * (J[..., 0] + J[..., 1])
        mean = np.einsum("dn,oqn->doq", W, x) / people
        square = np.einsum("dn,oqn->doq", W, x**2) / people
        sd = np.sqrt(np.maximum(square - mean**2, 1e-12) / (people - 1))
        ok = (mean / sd < -1.2816).all(1)
        out = []
        for a in ok:
            k = np.flatnonzero(a)
            k = k.max() if len(k) else -1
            while k > 0 and a[k - 1]:
                k -= 1
            out.append(k)
        return np.array(out)
    w = wrong(total(W, J))
    if how == "draft":
        out = []
        for a in W:
            again = r.multinomial(people, a / people, size=200).astype(float)
            ok = (wrong(total(again, J)) <= limit).all(1)
            ok = np.logical_and.accumulate(ok[:, ::-1], 1)[:, ::-1]
            k = ok.argmax(1)[ok.any(1)]
            out.append(int(np.median(k)) if len(k) else -1)
        return np.array(out)
    few = np.einsum("dn,oqn->doq", W, (J[..., 0] + J[..., 1] > 0).astype(float)) < 10
    ok = ((w <= limit) | few).all(1) & ~few[:, 2]
    return np.where(ok.any(1), ok.argmax(1), -1)


L = pickle.load(open("g71.pkl", "rb"))
P, _ = pickle.load(open("check.pkl", "rb"))
old = pickle.load(open("app71.pkl", "rb"))
n = len(L)
part = np.array([l["name"][:-2] for l in L])
ALL = np.array(
    [
        [
            [[counts(L[i], cut(P[(), s, "color", c, i], q)) for i in range(n)] for q in CUTS]
            for c in ORDERS
        ]
        for s in SPLITS
    ],
    float,
)
J = ALL.mean(0)
APP = np.array([np.array(old[c])[:, :3] for c in ORDERS], float)
at = {q: k for k, q in enumerate(CUTS)}

print("1. BLACK AND WHITE. What the copies made by the computer say about the event")
S = {0: [], 1: []}
for l in L:
    g, i = pick(l), np.triu_indices(len(l["label"]), 1)
    both, one, t = (g[:, None] & g[None])[i], (g[:, None] != g[None])[i], l["truth"][i]
    for k in S:
        S[k].append((both[t == k].mean(), one[t == k].mean()))
a, b = np.mean(S[1], 0), np.mean(S[0], 0)
print(f"  both in gray: same event {100*a[0]:.1f} %, other events {100*b[0]:.1f} %")
print(f"  only one:     same event {100*a[1]:.1f} %, other events {100*b[1]:.1f} %")

print("\n2. WHERE THE PHOTOGRAPHERS COME FROM. Found / wrong at 0.74, mean of six splits")
for p in ("dev", "train", "people"):
    k = part == p
    s = J[:, at[0.74]][:, k].sum(1)
    o = APP[:, k].sum(1)
    print(
        f"  {p:6s} {k.sum():2d}",
        *[
            f"{c} {found(s)[i]:.1f} / {wrong(s)[i]:.1f} (app {found(o)[i]:.1f} / {wrong(o)[i]:.1f})"
            for i, c in enumerate(ORDERS)
        ],
        sep=" | ",
    )

print("\n3. WHAT THE WRONG LINKS HIDE, at 0.74")
for i, c in enumerate(ORDERS):
    a = J[i, at[0.74]]
    s = a.sum(0)
    worst = np.sort(a[:, 1])[::-1]
    print(
        f"  {c:6s} wrong {wrong(s):.1f} %, {100*(s[1]+s[4])/(s[0]+s[1]+s[4]):.1f} % if the next day counts as wrong"
        f" | photos in the wrong group {100*s[5]/s[6]:.1f} %"
        f" | the 3 worst photographers make {100*worst[:3].sum()/worst.sum():.0f} % of the wrong links"
    )

print("\n4. THE JUMP TO 0.96, split 1, mixed: threshold, wrong links, photographers with a group")
for q in (0.96, 0.94, 0.92, 0.9, 0.86, 0.82, 0.78):
    a = ALL[1, 0, at[q]]
    print(f"  {q:.2f} {wrong(a.sum(0)):4.1f} % {(a[:,0]+a[:,1] > 0).sum():3d}")

print("\n5. CHANCE TO PASS, if new people are like those of training and the model stays as it is")
TESTS = (45, 64, 100)
Q = {}
for m in TESTS:
    W = draw(3000, m)
    w, wa = wrong(total(W, J)), wrong(total(W, APP))
    for k in range(len(CUTS)):
        low = (w[:, :, k] <= WRONG).all(1)
        more = gain(W, J[2, k], APP[2])[0] > 0
        less = w[:, 0, k] <= wa[:, 0]
        loss = gain(W, J[0, k], APP[0])[1] < 0
        Q[m, k] = low.mean(), (low & more & less & ~loss).mean(), (low & more & less).mean()
f = J.sum(2)
print("  Verso today, mixed: found %.1f, wrong %.1f" % (found(APP[0].sum(0)), wrong(APP[0].sum(0))))
print(f"  Test people: {TESTS}. A: wrong links under 10 %. B: the three conditions.")
print("  C: the same, without 'no clear loss of links when mixed'")
for how, limit, people in (
    ("draft", 8, 19),
    ("learn then test", 10, 19),
    ("learn then test", 10, 79),
    ("draft", 8, 79),
    ("ten people", 6, 79),
    ("ten people", 7, 79),
    ("ten people", 8, 79),
):
    k = choose(how, limit, people, 400 if how == "draft" else 2000)
    g = k[k >= 0]
    low, high = CUTS[np.percentile(g, [10, 90]).astype(int)]
    chance = [
        " / ".join(f"{100*np.mean([Q[m, x][z] if x >= 0 else 0 for x in k]):.0f}" for m in TESTS)
        for z in range(3)
    ]
    print(
        f"  {how:15s} limit {limit:2d} % on {people} people: none {100*(k<0).mean():2.0f} %,"
        f" threshold {low:.2f} to {high:.2f}, found by date {found(f[2])[g].mean():.1f},"
        f" mixed {found(f[0])[g].mean():.1f} | A {chance[0]} | B {chance[1]} | C {chance[2]}"
    )

print("\n6. THE GATE OF VALIDATION, 19 people: how often it stops a model")
W = draw(4000, 19)
w = wrong(total(W, J))
for q in (0.6, 0.66, 0.74, 0.82):
    k = at[q]
    print(
        f"  {wrong(f)[:, k].max():4.1f} % wrong in the worst order: stopped above 10 %"
        f" {100*(w[:, :, k].max(1) > 10).mean():.0f} times in 100, above 20 %"
        f" {100*(w[:, :, k].max(1) > 20).mean():.0f}"
    )
