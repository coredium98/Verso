"""Three checks that catch a leak. Training photographers only.

1. Wrong answers: the answers of each collection are shuffled between its photos, everywhere, and the
   whole measure runs again. A score above chance means that the answers reach the model by another way.
2. Memory: how much better the score gets when the scored photographer is also in training.
3. Twins: almost identical photos of two photographers.
"""

from check import *


def wrong_answers(l, seed):
    """Same photos and same clues, with answers that mean nothing."""
    k = np.random.default_rng(seed * 1000 + int(l["name"][-2:])).permutation(len(l["label"]))
    return l["label"][k], l["truth"][np.ix_(k, k)]


def init(x):
    global L
    L = x


def run(a):
    what, seed, f = a
    test = [i for i in range(len(L)) if i % 5 == f]
    train = [i for i in range(len(L)) if i % 5 != f or what == "memory"]
    answer = {i: (l["label"], l["truth"]) for i, l in enumerate(L)}
    if what == "wrong":
        answer = {i: wrong_answers(l, seed) for i, l in enumerate(L)}
    told = [dict(l, label=answer[i][0], truth=answer[i][1]) for i, l in enumerate(L)]
    halves = train[::2], train[1::2]
    assert not {L[i]["name"] for i in halves[0]} & {L[i]["name"] for i in halves[1]}
    if what != "memory":
        assert not {L[i]["name"] for i in train} & {L[i]["name"] for i in test}
    W = {
        k: within([told[i] for i in part], GET["apple"], 0.3)
        for k, part in (("a", halves[0]), ("b", halves[1]), ("all", train))
    }
    # The place in the folder comes from the true time, so it is computed before the answers change.
    D = [
        dict(told[i], X=table(L[i], W["b" if n % 2 == 0 else "a"], c, ()))
        for n, i in enumerate(train)
        for c in ORDERS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("logistic", D, k, 1, 0.01)
    out = []
    for i in test:
        for c in ORDERS:
            p = prob(m, dict(told[i], X=table(L[i], W["all"], c, ())), k)
            out.append((what, seed, c, i, ap([told[i]], [p])[0]))
    return out


if __name__ == "__main__":
    L = pickle.load(open("g71.pkl", "rb"))
    for l in L:
        l["mono"] = np.array([one_tint(f) for f in l["files"]])
    L = [{k: v for k, v in l.items() if k not in ("dino", "faces", "back", "tiles")} for l in L]
    names = [l["name"] for l in L]
    assert len(set(names)) == len(names)
    chance = np.mean(
        [(t := l["truth"][np.triu_indices(len(l["label"]), 1)])[t >= 0].mean() for l in L]
    )
    print(f"{len(L)} photographers, each one once. Chance: {chance:.3f}")
    T = [("right", 0), ("memory", 0)] + [("wrong", s) for s in range(1, 6)]
    R = {}
    with ProcessPoolExecutor(5, initializer=init, initargs=(L,)) as ex:
        for r in ex.map(run, [(*t, f) for t in T for f in range(5)]):
            for what, seed, c, i, v in r:
                R.setdefault((what, seed, c), {})[i] = v
    for c in ORDERS:
        mean = lambda w, s: np.mean(list(R[w, s, c].values()))
        print(
            f"{c:7s} right answers {mean('right', 0):.3f} | wrong answers",
            " ".join(f"{mean('wrong', s):.3f}" for s in range(1, 6)),
            f"| photographer also in training {mean('memory', 0):.3f}",
        )
    seen = []
    for i, a in enumerate(L):
        for b in L[i + 1 :]:
            s = unit(a["whole"]) @ unit(b["whole"]).T
            t = a["bg"] @ b["bg"].T
            for x, y in zip(*np.where((s > 0.9) & (t > 0.9))):
                seen.append((float(s[x, y]), a["name"], b["name"], a["files"][x], b["files"][y]))
    print("almost identical photos of two photographers:", len(seen))
    for s in sorted(seen, reverse=True)[:5]:
        print(f"  {s[0]:.3f}", *s[1:3], os.path.basename(s[3]), os.path.basename(s[4]))
