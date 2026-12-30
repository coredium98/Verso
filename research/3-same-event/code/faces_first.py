from forward import *

if __name__ == "__main__":
    L = data()
    D = table(L)
    print(
        len(L),
        "photographers; photos with a face %.0f%%"
        % (100 * np.mean([bool(f) for l in L for f in l["faces"]])),
    )
    B = NAMES.index("both_faces")
    print(
        "pairs of one event where both have a face: %.0f%%"
        % (100 * np.mean(np.concatenate([x[y == 1, B] for x, y in D])))
    )
    every = [g for g in G if g not in ("faces", "outfits")]
    A = cv("logistic", D, cols(every))
    for t in (["faces"], ["outfits"], ["faces", "outfits"]):
        d = cv("logistic", D, cols(every + t)) - A
        print(
            "all +",
            t,
            "%+.4f (%+.4f to %+.4f) helps %d of %d"
            % (d.mean(), *interval(d), (d > 0).sum(), len(d)),
        )
    for t in ("faces", "outfits"):
        print(t, "alone %.3f" % cv("logistic", D, cols([t])).mean())
    # only pairs where both photos have a face
    E = [(x[x[:, B] > 0], y[x[:, B] > 0]) for x, y in D]
    E = [(x, y) for x, y in E if len(y) > 30 and 2 < y.sum() < len(y)]
    a = cv("logistic", E, cols(every))
    for t in (["faces"], ["outfits"], ["faces", "outfits"]):
        d = cv("logistic", E, cols(every + t)) - a
        print(
            f"with a face on both, {len(E)} photographers: {a.mean():.3f} +",
            t,
            "%+.4f (%+.4f to %+.4f) helps %d" % (d.mean(), *interval(d), (d > 0).sum()),
        )
