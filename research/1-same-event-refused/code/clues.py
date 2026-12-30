"""Which clues help most: each one alone, then the whole without it. Training photographers only."""

from train import *
from sklearn.metrics import average_precision_score as AP
from concurrent.futures import ProcessPoolExecutor

GROUPS = dict(
    picture=["scene"],
    colors=["palette", "restored"],
    words=["words"],
    clothes=["same_clothes", "changed_clothes"],
    person=["same_person"],
    print_=["border", "monochrome", "shape"],
    neighbors=["near"],
)


def job(kind):
    T = [*old_libraries()] + [x for x in new_libraries("train") if os.path.exists(x[1] + "/done")]
    L = [load(n, w, s, kind) for n, w, s in T]
    prepare(L)
    D = {}
    for i, l in enumerate(L):
        iu = np.triu_indices(len(l["label"]), 1)
        y = l["truth"][iu]
        k = y >= 0
        for c in ("mixed", "order"):
            D[i, c] = (features(l, c, 1, l["st"])[iu][k], y[k])
    out = []

    def ap(keep):
        r = {}
        for f in range(7):
            tr = [v for (i, c), v in D.items() if i % 7 != f]
            X = np.concatenate([x[:, keep] for x, _ in tr])
            Y = np.concatenate([y for _, y in tr])
            W = np.concatenate([np.full(len(y), 1 / len(y)) for _, y in tr])
            m, w = model("logistic", 0.01)
            m.fit(X, Y, **{w: W / W.mean()})
            for (i, c), (x, y) in D.items():
                if i % 7 == f:
                    r.setdefault(c, []).append(AP(y, m.predict_proba(x[:, keep])[:, 1]))
        return {c: float(np.mean(v)) for c, v in r.items()}

    base = ap(list(range(len(NAMES))))
    chance = np.mean([y.mean() for (i, c), (x, y) in D.items() if c == "mixed"])
    out.append(("everything", base, None))
    for g, ns in GROUPS.items():
        out.append(
            (
                g,
                ap([NAMES.index(n) for n in ns]),
                ap([k for k, n in enumerate(NAMES) if n not in ns]),
            )
        )
    return kind, len(L), chance, out


if __name__ == "__main__":
    with ProcessPoolExecutor(2) as ex:
        for kind, n, chance, out in ex.map(job, ("mac", "win")):
            print(kind, n, "photographers, chance %.3f" % chance)
            for g, a, w in out:
                print(
                    f"  {g:11s} alone mixed {a['mixed']:.3f} order {a['order']:.3f}"
                    + (
                        f"   without it mixed {w['mixed']-out[0][1]['mixed']:+.3f} order {w['order']-out[0][1]['order']:+.3f}"
                        if w
                        else ""
                    )
                )
