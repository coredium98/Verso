"""Nothing dated against 30 % of the photos dated, with the same photographers and the same order."""

from core import *


def part(l, groups, known, kind):
    n = len(l["label"])
    g = np.full(n, -1)
    for k, m in enumerate(groups):
        g[list(m)] = k
    iu = np.triu_indices(n, 1)
    d = np.isin(np.arange(n), list(known))
    both = (d[:, None] & d[None])[iu]
    none = (~d[:, None] & ~d[None])[iu]
    keep = none if kind == "neither dated" else ~both
    t = l["truth"][iu][keep]
    p = ((g[:, None] == g[None]) & (g[:, None] >= 0))[iu][keep]
    return dict(
        wanted=int((t == 1).sum()), right=int((p & (t == 1)).sum()), wrong=int((p & (t == 0)).sum())
    )


def compare(core, L, share=0.3, seeds=(0, 1)):
    out = {}
    for name, s in (("nothing dated", 0.0), (f"{share:.0%} dated", share)):
        for l, c, seed, g, ms in run_core(core, L, ("mixed",), seeds, s):
            for k in ("one or none dated", "neither dated"):
                out.setdefault((l["kind"], k, name), []).append(
                    part(l, g, known_days(l, share, seed), k)
                )
    for key, r in sorted(out.items()):
        w, ok, bad = (sum(x[v] for x in r) for v in ("wanted", "right", "wrong"))
        print(core, *key, f"found {100*ok/w:.1f}% wrong {100*bad/max(1,ok+bad):.1f}%", flush=True)
    return out


if __name__ == "__main__":
    T = [x for x in old_libraries()] + [
        x for x in new_libraries("train") if os.path.exists(x[1] + "/done")
    ]
    L = [load(n, w, s, k) for k in ("mac", "win") for n, w, s in T]
    print(len(T), "training photographers")
    for c in sys.argv[1:]:
        compare(c, L)
