from train import *


def oof(kind, m="logistic", q=0.01, aged=False):
    L = [load(n, w, s, kind) for n, w, s in old_libraries()]
    prepare(L)
    out = []
    for k in range(5):
        mod = fit([l for i, l in enumerate(L) if i % 5 != k], m, q)
        out += [(l, likelihood(mod, l, "mixed")) for i, l in enumerate(L) if i % 5 == k]
    return sorted(out, key=lambda x: x[0]["name"]), mod


if __name__ == "__main__":
    for kind in ("mac", "win"):
        it, mod = oof(kind)
        c = curve(it)
        print(kind, "coef", dict(zip(NAMES, mod[-1].coef_[0].round(2))))
        for cut in (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9):
            v = c[min(c, key=lambda x: abs(x - cut))]
            print(
                cut,
                "found %.1f wrong %.1f groups %d/%d"
                % (v["found%"], v["wrong%"], v["pure"], v["groups"]),
            )
        for l, p in it:
            g = cluster(p, 0, 0.7)
            s = score(l, g)
            print(
                "  ",
                l["name"],
                "wanted",
                s["wanted"],
                "right",
                s["right"],
                "wrong",
                s["wrong"],
                "bad groups",
                [
                    [f"{k+1}:s{l['label'][k]}" for k in m]
                    for m in g
                    if s["wrong"] and (l["truth"][np.ix_(m, m)] == 0).any()
                ][:3],
            )
