"""One expert for each question, then a model that weighs them. Compared with one single model."""

from forward import *

EXPERTS = dict(
    place=["picture", "background", "details", "dino", "dino_details"],
    content=["objects"],
    people=["people", "people_colors", "faces", "outfits"],
    moment=["light", "colors", "shape"],
)
lo = lambda p: np.log(np.clip(p, 1e-5, 1 - 1e-5) / (1 - np.clip(p, 1e-5, 1 - 1e-5)))


def one_fold(a):
    D, f, seed = a
    r = np.random.default_rng(seed).permutation(len(D))
    part = np.empty(len(D), int)
    part[r] = np.arange(len(D)) % 5
    tr = [i for i in range(len(D)) if part[i] != f]
    te = [i for i in range(len(D)) if part[i] == f]
    K = {e: [NAMES.index(n) for n in cols(g)] for e, g in EXPERTS.items()}
    sees = NAMES.index("both_faces")
    inner = {i: k % 4 for k, i in enumerate(tr)}
    out = {i: [] for i in tr}
    test = {i: [] for i in te}
    for e, k in K.items():
        for q in range(4):  # the final model only sees people that the expert never saw
            m = fit("logistic", [D[i] for i in tr if inner[i] != q], k)
            for i in tr:
                if inner[i] == q:
                    out[i].append(lo(m.predict_proba(D[i][0][:, k])[:, 1]))
        m = fit("logistic", [D[i] for i in tr], k)
        for i in te:
            test[i].append(lo(m.predict_proba(D[i][0][:, k])[:, 1]))
    j = list(K).index("people")

    def X(v, i):
        v = np.stack(v, 1)
        s = D[i][0][:, sees]
        return np.c_[v, s, s * v[:, j]]

    top = [(X(out[i], i), D[i][1]) for i in tr]
    m = fit("logistic", top, list(range(len(K) + 2)))
    allc = [k for k, n in enumerate(NAMES) if n != "near"]
    single = fit("logistic", [D[i] for i in tr], allc)
    trees = fit("trees", [D[i] for i in tr], allc)
    return [
        (
            i,
            AP(D[i][1], np.mean(test[i], 0)),
            AP(D[i][1], m.predict_proba(X(test[i], i))[:, 1]),
            AP(D[i][1], single.predict_proba(D[i][0][:, allc])[:, 1]),
            AP(D[i][1], trees.predict_proba(D[i][0][:, allc])[:, 1]),
            *[AP(D[i][1], v) for v in test[i]],
        )
        for i in te
    ], np.round(m[-1].coef_[0], 2)


if __name__ == "__main__":
    L = [l for part in ("dev", "train", "people") for l in data(part)]
    D = table(L)
    print(len(L), "photographers")
    T = [
        "plain average",
        "stacked, learned weights",
        "one single model",
        "one single model, trees",
    ] + ["expert " + e for e in EXPERTS]
    with ProcessPoolExecutor(4) as ex:
        R = list(ex.map(one_fold, [(D, f, s) for s in range(3) for f in range(5)]))
    V = np.zeros((3, len(D), len(T)))
    for n, (rows, _) in enumerate(R):
        for r in rows:
            V[n // 5, r[0]] = r[1:]
    M = V.mean(0)
    base = M[:, 2]
    for t, name in enumerate(T):
        d = M[:, t] - base
        print(
            f"{name:26s} {M[:,t].mean():.3f}  against one single model {d.mean():+.3f} ({interval(d)[0]:+.3f} to {interval(d)[1]:+.3f}); by split {np.round(V[:,:,t].mean(1),3)}"
        )
    print(
        "weights",
        list(EXPERTS) + ["both have people", "people expert when both have"],
        np.mean([w for _, w in R], 0).round(2),
    )
