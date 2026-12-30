from train import *
import feats
from sklearn.metrics import average_precision_score as AP
from concurrent.futures import ProcessPoolExecutor


def shape(P, mode):
    q = (P**2).reshape(-1, 12, 3, 4)
    if "black" in mode:
        q = q.copy()
        q[..., 0] *= 0.0 if "black0" in mode else 0.25
    if "grey" in mode:
        g = q[:, :, 0, :].sum(1, keepdims=True) / 12
        q = q.copy()
        q[:, :, 0, :] = g
    q = q.reshape(len(P), -1) + 1e-6
    return np.sqrt(q / q.sum(1, keepdims=True))


def job(a):
    kind, mode, limit, C = a
    feats.LIMIT = limit
    tot = {}
    LL = {
        "new": [load(n, w, s, kind) for n, w, s in old_libraries()],
        "aged": [
            load(n, S + "study/work/old-aged/" + n[3:], s, kind) for n, w, s in old_libraries()
        ],
    }
    for ls in LL.values():
        for l in ls:
            l["palette"], l["restored"] = shape(l["palette"], mode), shape(l["restored"], mode)
        prepare(ls)
    out = []
    for tag, conds in (("new", ("mixed",)), ("aged", ("mixed",))):
        ap = []
        it = []
        for k in range(7):
            tr = [l for ls in LL.values() for i, l in enumerate(ls) if i % 7 != k]
            mod = tot.setdefault(k, None) or fit(tr, "logistic", C)
            tot[k] = mod
            for i, l in enumerate(LL[tag]):
                if i % 7 == k:
                    p = likelihood(mod, l, "mixed")
                    iu = np.triu_indices(len(p), 1)
                    y = l["truth"][iu]
                    ap.append(AP(y[y >= 0], p[iu][y >= 0]))
                    it.append((l, p))
        # The groups of each photographer count the same: no single one decides.
        res = []
        for c in np.arange(0.3, 0.96, 0.04):
            s = [score(l, cluster(p, 0, c)) for l, p in it]
            res.append(
                (
                    np.mean([x["wrong"] / max(1, x["wrong"] + x["right"]) for x in s]) * 100,
                    np.mean([x["right"] / x["wanted"] for x in s]) * 100,
                    total(s)["wrong%"],
                    total(s)["found%"],
                )
            )
        f = [max([r[1] for r in res if r[0] <= w] or [0]) for w in (5, 8, 12)]
        g = [max([r[3] for r in res if r[2] <= w] or [0]) for w in (5, 8, 12)]
        out.append(
            f"{tag}: ap {np.mean(ap):.3f} found per photographer at 5/8/12% wrong {f[0]:.0f}/{f[1]:.0f}/{f[2]:.0f} overall {g[0]:.0f}/{g[1]:.0f}/{g[2]:.0f}"
        )
    return a, out


if __name__ == "__main__":
    import sys

    J = [
        (k, m, l, c)
        for k in ("mac", "win")
        for m, l, c in (
            ("plain", 6, 0.01),
            ("black", 6, 0.01),
            ("black0", 6, 0.01),
            ("grey", 6, 0.01),
            ("black grey", 6, 0.01),
            ("black0 grey", 6, 0.01),
            ("black grey", 4, 0.01),
            ("black grey", 3, 0.01),
            ("black grey", 6, 0.0003),
        )
    ]
    with ProcessPoolExecutor(5) as ex:
        for r in ex.map(job, J):
            print(r[0], *r[1], sep="\n    ", flush=True)
