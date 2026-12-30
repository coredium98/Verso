import sys
from learned import *

CONDS = ("mixed", "mostly", "order")


def orderly(sim, rank):
    o = np.argsort(rank)
    n = len(o)
    step = np.mean([sim[o[k], o[k + 1]] for k in range(n - 1)])
    iu = np.triu_indices(n, 1)
    return float(np.clip((step - sim[iu].mean()) / sim[iu].std() - 2 / np.sqrt(n), 0, 1))


def near(l, c):
    r = shuffled(l, c)
    d = np.abs(r[:, None] - r[None])
    s = (lambda x: x @ x.T)(unit(l["dino"][:, 1])) + (lambda x: x @ x.T)(unit(l["whole"]))
    return np.exp(-np.maximum(d - 1, 0) / 4) * orderly(s, r)


def init(x):
    global L
    L = x


def fold(f):
    tr = [i for i in range(len(L)) if i % 5 != f]
    W = {
        k: within([L[i] for i in p], GET["patch"], 0.3)
        for k, p in (("a", tr[::2]), ("b", tr[1::2]), ("all", tr))
    }

    def X(i, key, c):
        l = L[i]
        e = (lambda x: x @ x.T)(unit(center(GET["patch"](l)) @ W[key]))
        return dict(
            l,
            X=np.concatenate([l["X"][..., KEEP], e[..., None], near(l, c)[..., None]], -1).astype(
                np.float32
            ),
        )

    k = list(range(len(KEEP) + 2))
    m = fitw(
        "logistic",
        [X(i, "b" if n % 2 == 0 else "a", c) for n, i in enumerate(tr) for c in CONDS],
        k,
    )
    return [(i, c, prob(m, X(i, "all", c), k)) for i in range(len(L)) if i % 5 == f for c in CONDS]


if __name__ == "__main__":
    import sqlite3

    L, _ = pickle.load(open("g59.pkl", "rb"))
    import core

    libs = []
    for l in L:
        part, n = l["name"][:-2], l["name"][-2:]
        w = f"{HERE}app/{part}/{n}"
        db = sqlite3.connect(f"file:{w}/Support/verso-index.sqlite?mode=ro", uri=True)
        order = sorted(f[:-4] for f in os.listdir(f"{HERE}photos/{part}/{n}") if f.endswith(".jpg"))
        at = {
            order[int(os.path.basename(p)[:5]) - 1]: p
            for p, in db.execute("select path from photos")
        }
        libs.append(
            dict(
                name=l["name"],
                kind="mac",
                work=w,
                label=l["label"],
                day=l["day"],
                truth=l["truth"],
                paths=[at[os.path.basename(f)[:-4]] for f in l["files"]],
            )
        )
    old = {c: [None] * len(L) for c in CONDS}
    where = {l["name"]: i for i, l in enumerate(L)}
    for l, c, s, g, ms in core.run_core("new", libs, CONDS):
        lab = -np.arange(1, len(l["label"]) + 1)
        for q, m in enumerate(g):
            lab[m] = q
        old[c][where[l["name"]]] = judge(L[where[l["name"]]], lab)
    P = {c: [None] * len(L) for c in CONDS}
    with ProcessPoolExecutor(4, initializer=init, initargs=(L,)) as ex:
        for r in ex.map(fold, range(5)):
            for i, c, p in r:
                P[c][i] = p
    pickle.dump((P, old), open("against.pkl", "wb"))
    for c in CONDS:
        o = np.array(old[c])
        f, w, e = rates(o)
        print(
            f"{c:7s} app now: found {f:.1f} %, wrong {w:.1f} % (each photographer the same {e:.1f} %)"
        )
        tell("        new, " + c, L, P[c])
        cur = curve(L, P[c])
        same = [(rates(J)[0], q, rates(J)[1]) for q, J in cur.items() if rates(J)[1] <= max(w, 0.1)]
        print(
            "        new, no more wrong than the app now:", max(same) if same else None, flush=True
        )
