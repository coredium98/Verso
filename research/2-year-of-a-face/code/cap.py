from family import *


def cut(c, n, how):
    s = c["e"] @ c["t"]
    o = np.argsort(-s)
    if len(o) > n:
        if how == "nearest":
            o = o[:n]
        elif how == "spread":  # one every few, over all the years
            y = np.argsort(c["y"], kind="stable")
            o = y[np.unique(np.linspace(0, len(y) - 1, n).round().astype(int))]
        elif how == "half":
            a = o[: n // 2]
            rest = np.setdiff1d(np.argsort(c["y"], kind="stable"), a, assume_unique=True)
            rest = rest[np.argsort(c["y"][rest], kind="stable")]
            o = np.r_[
                a, rest[np.unique(np.linspace(0, len(rest) - 1, n - n // 2).round().astype(int))]
            ]
    return {**c, "e": c["e"][o], "y": c["y"][o]}


def gpv(c, th, extra):
    amp, length, noise, doubt = (
        np.exp(th[0]),
        np.exp(th[1]),
        np.exp(th[2]),
        1 / (1 + np.exp(-th[3])),
    )
    e, t, y = c["e"], c["t"], c["y"]
    m = np.median(y)
    K = amp**2 * np.exp(-(1 - e @ e.T) / length) + 400 + (noise**2 + extra**2) * np.eye(len(y))
    ks = amp**2 * np.exp(-(1 - e @ t) / length) + 400
    s = np.linalg.solve(K, np.c_[y - m, ks])
    mean = m + ks @ s[:, 0]
    var = amp**2 + 400 + noise**2 + extra**2 - ks @ s[:, 1]
    ys = np.arange(c["lo"], 2027)
    p = np.exp(-0.5 * (ys - mean) ** 2 / var)
    p /= max(p.sum(), 1e-9)
    return doubt / len(ys) + (1 - doubt) * p


if __name__ == "__main__":
    th = json.load(open("fits-final.json"))["mac"]
    F = {w: [c for s in (7, 21, 99) for c in family(s, w)] for w in (0, 0.05)}
    F["noisy faces"] = [c for s in (7, 21, 99) for c in family(s, 0.05, noise=1.0)]
    V = setup(people("validation", "mac"))
    for how in ("nearest", "spread", "half"):
        for n in (10, 16, 24):
            for w, C in F.items():
                show(f"{how} {n} | {w}", model.rate(C, [gp(cut(c, n, how), th) for c in C]))
    for extra in (3, 5, 8):
        for w, C in F.items():
            show(f"own noise {extra}, all | {w}", model.rate(C, [gpv(c, th, extra) for c in C]))
        show(f"own noise {extra} | real validation", model.rate(V, [gpv(c, th, extra) for c in V]))
