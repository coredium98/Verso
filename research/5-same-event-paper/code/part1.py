"""Part 1: the grouping of events, with the photos already downloaded. See amendment 4.

python3 part1.py ready    the 81 training photographers, their gray copies, and what Verso does today
python3 part1.py run      the starting point and the trials. Saves the predictions.
python3 part1.py final "breaks + clothes"    the clues that were kept, together
python3 part1.py report   the verdicts, and the chance to pass
python3 part1.py why      which part of the rule stops the models
python3 part1.py silent   the same model, silent when the folder does not look in order
python3 part1.py audit    the checks for a leak
"""

import zlib

import check
from check import *
from rule import *

TRIALS = ("start", "place only", "place, folder in order", "breaks", "clothes")
SPLITS = range(6)
CLOTHES = [NAMES.index(n) for n in ("changed_outfit", "same_outfit")]
WHOLE, NEAR = 0, 7


def evenly(l):
    """Each photo is turned to gray on its own. The events play no part."""
    r = np.random.default_rng(zlib.crc32(l["name"].encode()))
    return r.random(len(l["label"])) < 0.3


def gray_copy(l):
    check.pick = evenly
    return dict(printed(dict(l, name="even-" + l["name"])), name=l["name"])


def closeness(l, c):
    r = shuffled(l, c)
    return np.exp(-np.maximum(np.abs(r[:, None] - r[None]) - 1, 0) / 4)


def breaks(l, c):
    """The least alike neighbors that stand between two photos, against what is usual in the folder."""
    s = (lambda x: x @ x.T)(unit(l["whole"]))
    i = np.triu_indices(len(s), 1)
    s = (s - s[i].mean()) / s[i].std()
    r = shuffled(l, c)
    o = np.argsort(r)
    step = s[o[:-1], o[1:]]
    out = np.zeros_like(s)
    for a in range(len(o) - 1):
        out[o[a], o[a + 1 :]] = np.minimum.accumulate(step[a:])
    return (out + out.T) * orderly(sig(l), r)


def clues_of(l, W, c, trial):
    if trial.startswith("place"):
        x = near2(l, c, False) if "order" in trial else closeness(l, c)
        return np.stack([x, x**2], -1).astype(np.float32)
    gray = l["mono"][:, None] | l["mono"][None]
    X = l["X"].copy()
    off = ~np.eye(len(gray), dtype=bool)
    for k in COLOR:
        plain = off & ~gray
        X[..., k][gray] = np.median(X[..., k][plain if plain.any() else off])
    B = build(dict(l, X=X), W, c, "none")
    if "breaks" in trial:
        B = np.concatenate([B, breaks(l, c)[..., None]], -1)
    i = np.triu_indices(B.shape[-1])
    out = [B, B[..., i[0]] * B[..., i[1]]]
    if "clothes" in trial:
        e = l["X"][..., CLOTHES] * ~gray[..., None]
        out += [e, e * B[..., [WHOLE]], e * B[..., [NEAR]]]
    return np.concatenate(out, -1).astype(np.float32)


def init(x, y):
    global L, G
    L, G = x, y


def folds(seed, f):
    who = np.random.default_rng(seed).permutation(len(L)) if seed else np.arange(len(L))
    return [i for k, i in enumerate(who) if k % 5 != f], [
        i for k, i in enumerate(who) if k % 5 == f
    ]


def fit(train, trial):
    """All the copies of a photographer stay together, in the two halves too."""
    W = {
        k: within([s[i] for i in part for s in (L, G)], GET["apple"], 0.3)
        for k, part in (("a", train[::2]), ("b", train[1::2]), ("all", train))
    }
    D = [
        dict(s[i], X=clues_of(s[i], W["b" if k % 2 == 0 else "a"], c, trial))
        for k, i in enumerate(train)
        for s in (L, G)
        for c in ORDERS
    ]
    return W["all"], fitw("logistic", D, list(range(D[0]["X"].shape[-1])), 1, 0.01)


def predict(W, m, l, c, trial):
    x = clues_of(l, W, c, trial)
    return prob(m, dict(l, X=x), list(range(x.shape[-1]))).astype(np.float32)


def learn(a):
    trial, seed, f = a
    train, test = folds(seed, f)
    W, m = fit(train, trial)
    return {
        (trial, seed, name, c, i): predict(W, m, s[i], c, trial)
        for i in test
        for name, s in (("color", L), ("gray", G))
        if name == "color" or seed == 0
        for c in ORDERS
    }


def scan(p, q, alike=0.7, fewest=3):
    """SCAN: photos that share most of their lines. One that touches two groups is left out."""
    line = p >= q
    np.fill_diagonal(line, True)
    size = line.sum(1)
    shared = (line.astype(int) @ line) / np.sqrt(size[:, None] * size[None])
    close = line & (shared >= alike)
    core = close.sum(1) >= fewest
    lab = -np.arange(1, len(p) + 1)
    group = 0
    for a in np.flatnonzero(core):
        if lab[a] > 0:
            continue
        group += 1
        todo = [a]
        lab[a] = group
        while todo:
            b = todo.pop()
            for x in np.flatnonzero(close[b] & (lab < 0)):
                lab[x] = group
                if core[x]:
                    todo.append(x)
    return lab


def in_order(l, c):
    return orderly(sig(l), shuffled(l, c)) > 0


def tables(a):
    """Links at each threshold, for one order, mean of the splits."""
    how, P = a
    make = scan if how == "SCAN" else cut
    return np.mean([[judge(l, make(p, q))[:3] for q in CUTS for l, p in zip(L, s)] for s in P], 0)


def ready():
    L = pickle.load(open("g71.pkl", "rb"))
    have = {l["name"] for l in L}
    L += [full(l) for l in data("people") if l["name"] not in have]
    pickle.dump(L, open("g81.pkl", "wb"))
    print(len(L), "photographers", sum(len(l["label"]) for l in L), "photos", flush=True)
    app("g81.pkl", "app81.pkl")
    with ProcessPoolExecutor(4) as ex:
        G = list(ex.map(gray_copy, L, chunksize=1))
    slim = lambda l: {k: v for k, v in l.items() if k not in ("dino", "faces", "back", "tiles")}
    for l in L:
        l["mono"] = np.array([one_tint(f) for f in l["files"]])
    pickle.dump(([slim(l) for l in L], [slim(g) for g in G]), open("part1-people.pkl", "wb"))
    turned, seen = (np.concatenate([g[k] for g in G]) for k in ("turned", "mono"))
    print(f"turned to gray {turned.sum()} of {len(turned)}, seen as gray {(turned & seen).sum()}")


def run(trials, out):
    x = pickle.load(open("part1-people.pkl", "rb"))
    P = {}
    with ProcessPoolExecutor(5, initializer=init, initargs=x) as ex:
        for r in ex.map(learn, [(t, s, f) for t in trials for s in SPLITS for f in range(5)]):
            P.update(r)
    pickle.dump(P, open(out, "wb"))


def says(d):
    a, b = interval(d)
    return f"{d.mean():+.4f} ({a:+.4f} to {b:+.4f})"


def chance(J, old, limits=(8, 7, 6), people=44, times=3000, like=None):
    """How often the rule is met by new people like these ones, for each limit used on training.

    `like` keeps some of the photographers for the new people. The threshold still comes from all.
    """
    r = np.random.default_rng(1)
    n = J.shape[2]
    W = draw(r, times, people, n)
    if like is not None:
        W = np.zeros_like(W)
        W[:, like] = draw(r, times, people, like.sum())
    w, today = wrong(total(W, J)), wrong(total(W, old))
    met = np.stack(
        [
            (w[:, :, k] <= WRONG).all(1)
            & (gain(W, J[2, k], old[2])[0] > 0)
            & (w[:, 0, k] <= today[:, 0])
            for k in range(len(CUTS))
        ],
        1,
    ).mean(0)
    out = {}
    for limit in limits:
        k = lowest(draw(r, times, n, n), J, limit)
        out[limit] = 100 * np.where(k >= 0, met[k], 0).mean()
    return out


def report(P, trials):
    L, G = pickle.load(open("part1-people.pkl", "rb"))
    old = pickle.load(open("app81.pkl", "rb"))
    old = np.array([np.array(old[c])[:, :3] for c in ORDERS], float)
    n = len(L)
    people = np.array([l["name"].startswith("people") for l in L])
    everyone = np.ones((1, n))
    pairs = lambda t, s, c: ap(L if s == "color" else G, [P[t, 0, s, c, i] for i in range(n)])
    print(f"{n} photographers of training, {people.sum()} of people. Exam closed.")
    print("\nPAIRS, against the start: everyone, then the photographers of people")
    for t in trials:
        for s in ("color", "gray"):
            o = []
            for c in ORDERS:
                v, z = pairs(t, s, c), pairs("start", s, c)
                more = "" if t == "start" else f" {says(v - z)} / {says((v - z)[people])}"
                o.append(f"{c} {v.mean():.3f}{more}")
            print(f"  {t:23s} {s:5s}", " | ".join(o))
    jobs = [(t, "groups") for t in trials] + [(t, "SCAN") for t in trials if "place" not in t]
    todo = [
        (how, [[P[t, s, "color", c, i] for i in range(n)] for s in SPLITS])
        for t, how in jobs
        for c in ORDERS
    ]
    with ProcessPoolExecutor(5, initializer=init, initargs=(L, G)) as ex:
        T = list(ex.map(tables, todo))
    J = {j: np.stack(T[3 * k : 3 * k + 3]).reshape(3, len(CUTS), n, 3) for k, j in enumerate(jobs)}
    pickle.dump((J, old, people), open("part1-links.pkl", "wb"))
    print("\nGROUPS, found / wrong, threshold with at most 8 % of wrong links on these people")
    a = old.sum(1)
    print(
        "  Verso today",
        *[f"{c} {found(a)[k]:.1f} / {wrong(a)[k]:.1f}" for k, c in enumerate(ORDERS)],
    )
    first = None
    for j in jobs:
        k = lowest(everyone, J[j], 8)[0]
        name = f"{j[0]}{', SCAN' if j[1] == 'SCAN' else ''}"
        if k < 0:
            print(f"  {name:29s} no threshold")
            continue
        x = J[j][:, k]
        if j == ("start", "groups"):
            first = x[2]
        o = [
            f"{c} {found(x[q].sum(0)):.1f} / {wrong(x[q].sum(0)):.1f}" for q, c in enumerate(ORDERS)
        ]
        more = (
            ""
            if first is None or x[2] is first
            else " | by date, against the start %+.1f to %+.1f" % gain_of(x[2], first)
        )
        chances = " ".join(f"{a} %: {b:.0f}" for a, b in chance(J[j], old).items())
        print(
            f"  {name:29s} {CUTS[k]:.2f}", " | ".join(o), more, "| chance to pass, limit", chances
        )


def why():
    """Which part of the rule stops the models, and how well a mixed folder is recognized."""
    J, old, people = pickle.load(open("part1-links.pkl", "rb"))
    L, _ = pickle.load(open("part1-people.pkl", "rb"))
    n = len(L)
    r = np.random.default_rng(1)
    W, choice = draw(r, 3000, 44, n), draw(r, 3000, n, n)
    today = wrong(total(W, old))[:, 0]
    print("HOW OFTEN EACH CONDITION IS MET, limit of 8 % on training, 44 new people")
    for t in ("start", "breaks"):
        x = J[t, "groups"]
        w = wrong(total(W, x))
        k = lowest(choice, x, 8)
        k = k[k >= 0]
        more = np.stack([gain(W, x[2, q], old[2])[0] > 0 for q in range(len(CUTS))], 1)
        low = w <= WRONG
        for name, met in (
            ("mixed: at most 10 % wrong", low[:, 0]),
            ("mostly in order: the same", low[:, 1]),
            ("by date: the same", low[:, 2]),
            ("by date: more links than today", more),
            ("mixed: not more wrong than today", w[:, 0] <= today[:, None]),
            ("everything but the mixed folder", low[:, 1] & low[:, 2] & more),
        ):
            print(f"  {t:7s} {name:33s} {100*met.mean(0)[k].mean():.0f}")
        q = lowest(np.ones((1, n)), x, 8)[0]
        for o, c in enumerate(ORDERS):
            a = x[o, q]
            worst = np.argsort(-a[:, 1])[:3]
            print(
                f"    {c}: the 3 worst people make {100*a[worst,1].sum()/a[:,1].sum():.0f} % of the wrong links:",
                ", ".join(f"{L[i]['name']} {a[i,1]:.0f}" for i in worst),
                f"| photographers of people {found(a[people].sum(0)):.1f} / {wrong(a[people].sum(0)):.1f}",
            )
    print("DOES THE FOLDER LOOK IN ORDER? 0 is no, 1 is yes. 10 %, middle, 90 % of the people")
    for c in ORDERS:
        v = [orderly(sig(l), shuffled(l, c)) for l in L]
        print(
            f"  {c:6s}", np.percentile(v, [10, 50, 90]).round(2), "at zero:", sum(x == 0 for x in v)
        )


def silent():
    """The model with the breaks, which says nothing when the folder does not look in order."""
    J, old, _ = pickle.load(open("part1-links.pkl", "rb"))
    L, _ = pickle.load(open("part1-people.pkl", "rb"))
    n = len(L)
    speaks = np.array([[in_order(l, c) for l in L] for c in ORDERS])
    J = J["breaks", "groups"].copy()
    J[..., :2] *= speaks[:, None, :, None]
    print("SAYS NOTHING when the folder does not look in order. Folders where it speaks:")
    print("  ", *[f"{c} {speaks[k].sum()} of {n}" for k, c in enumerate(ORDERS)])
    train = np.array([l["name"].startswith("train") for l in L])
    for name, who in (("all", train | True), ("train", train)):
        for limit, met in chance(J, old, like=who).items():
            k = lowest(np.ones((1, n)), J, limit)[0]
            x = [J[o, k][who].sum(0) for o in range(3)]
            z = [old[o][who].sum(0) for o in range(3)]
            print(
                f"  {name:5s} {who.sum()} limit {limit} %, threshold {CUTS[k]:.2f}:",
                " | ".join(
                    f"{c} {found(x[o]):.1f} / {wrong(x[o]):.1f} (today {found(z[o]):.1f} / {wrong(z[o]):.1f})"
                    for o, c in enumerate(ORDERS)
                ),
                f"| chance to pass {met:.0f}",
            )


def gain_of(new, old):
    a, b = gain(np.ones((1, len(new))), new, old)
    return a[0], b[0]


def audit():
    """Shuffled answers, in color and in gray. And what gray alone says about the event."""
    x = pickle.load(open("part1-people.pkl", "rb"))
    with ProcessPoolExecutor(5, initializer=init, initargs=x) as ex:
        R = [
            v
            for r in ex.map(shuffled_answers, [(s, f) for s in (1, 2, 3) for f in range(5)])
            for v in r
        ]
    L, G = x
    half = [np.triu_indices(len(l["label"]), 1) for l in L]
    known = [l["truth"][i] >= 0 for l, i in zip(L, half)]
    print(
        "chance",
        round(
            float(np.mean([(l["truth"][i][k] == 1).mean() for l, i, k in zip(L, half, known)])), 3
        ),
    )
    for s in ("color", "gray"):
        print(
            f"  shuffled answers, {s}",
            *[f"{c} {np.mean([v for a, b, v in R if (a, b) == (s, c)]):.3f}" for c in ORDERS],
        )
    both = [np.outer(g["mono"], g["mono"]).astype(float) for g in G]
    one = [(g["mono"][:, None] != g["mono"][None]).astype(float) for g in G]
    for name, v in (("both gray", both), ("only one", one)):
        rate = lambda y: 100 * np.mean(
            [a[i][l["truth"][i] == y].mean() for a, l, i in zip(v, L, half)]
        )
        print(
            f"  {name}: score {ap(G, v).mean():.3f}, same event {rate(1):.1f} %, other events {rate(0):.1f} %"
        )


def shuffled_answers(a):
    seed, f = a
    train, test = folds(0, f)
    told = {}
    for i in range(len(L)):
        k = np.random.default_rng(1000 * seed + i).permutation(len(L[i]["label"]))
        told[i] = dict(label=L[i]["label"][k], truth=L[i]["truth"][np.ix_(k, k)])
    W = {
        k: within([dict(s[i], **told[i]) for i in part for s in (L, G)], GET["apple"], 0.3)
        for k, part in (("a", train[::2]), ("b", train[1::2]), ("all", train))
    }
    D = [
        dict(s[i], X=clues_of(s[i], W["b" if k % 2 == 0 else "a"], c, AUDITED), **told[i])
        for k, i in enumerate(train)
        for s in (L, G)
        for c in ORDERS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("logistic", D, k, 1, 0.01)
    out = []
    for i in test:
        for name, s in (("color", L), ("gray", G)):
            for c in ORDERS:
                x = dict(s[i], X=clues_of(s[i], W["all"], c, AUDITED), **told[i])
                out.append((name, c, ap([x], [prob(m, x, k)])[0]))
    return out


AUDITED = "start + breaks + clothes"


if __name__ == "__main__":
    what, more = sys.argv[1], sys.argv[2:]
    if what == "ready":
        ready()
    elif what == "run":
        run(TRIALS, "part1-trials.pkl")
    elif what == "final":
        run(more, "part1-final.pkl")
    elif what == "audit":
        audit()
    elif what == "why":
        why()
    elif what == "silent":
        silent()
    elif what == "report":
        P = pickle.load(open("part1-trials.pkl", "rb"))
        if os.path.exists("part1-final.pkl"):
            P.update(pickle.load(open("part1-final.pkl", "rb")))
        report(
            P,
            sorted(
                {k[0] for k in P},
                key=lambda t: (t not in TRIALS, TRIALS.index(t) if t in TRIALS else 0),
            ),
        )
