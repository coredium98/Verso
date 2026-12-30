"""Tries a learned projection: cross-validation by photographer, on training photos only."""

from feats import *
from sklearn.metrics import average_precision_score as AP


def whiten(libs, dim, shrink):
    """Directions where two photos of one event stay close while photos of other days differ."""
    W = B = 0
    nw = nb = 0
    for l in libs:
        t = l["truth"]
        iu = np.triu_indices(len(t), 1)
        D = l["fp"][iu[0]] - l["fp"][iu[1]]
        y = t[iu]
        w = D[y == 1]
        b = D[y == 0]
        W = W + w.T @ w / len(w)
        B = B + b.T @ b / len(b)
    W /= len(libs)
    B /= len(libs)
    W = (1 - shrink) * W + shrink * np.trace(W) / len(W) * np.eye(len(W))
    from scipy.linalg import eigh

    v, V = eigh(B, W)
    V = V[:, ::-1][:, :dim]
    mean = np.mean(np.concatenate([l["fp"] for l in libs]), 0)

    def f(x):
        y = (x - mean) @ V
        return y / np.linalg.norm(y, axis=1, keepdims=True)

    f.mean, f.V = mean, V
    return f


if __name__ == "__main__":
    for kind in ("mac", "win"):
        L = [load(n, w, s, kind) for n, w, s in old_libraries()]

        def ap(f, ls):
            r = []
            for l in ls:
                iu = np.triu_indices(len(l["label"]), 1)
                t = l["truth"][iu]
                x = f(l["fp"])
                a, b = z(x @ x.T)
                r.append(AP(t[t >= 0], ((a + b) / 2)[iu][t >= 0]))
            return r

        print(kind, "as is", np.mean(ap(lambda x: x, L)).round(3))
        for dim in (16, 32, 64, 128):
            if dim > L[0]["fp"].shape[1]:
                continue
            print(
                kind,
                dim,
                [
                    (
                        sh,
                        np.mean(
                            [
                                x
                                for k in range(7)
                                for x in ap(
                                    whiten([l for i, l in enumerate(L) if i % 7 != k], dim, sh),
                                    [l for i, l in enumerate(L) if i % 7 == k],
                                )
                            ]
                        ).round(3),
                    )
                    for sh in (0.1, 0.3, 0.6, 0.9)
                ],
                flush=True,
            )
