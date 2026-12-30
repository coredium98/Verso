"""Simple picture descriptors that the core could compute itself, compared one by one."""

from feats import *
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
from sklearn.metrics import roc_auc_score as AUC, average_precision_score as AP


def unit(x):
    x = np.asarray(x, float).ravel()
    return x / (np.linalg.norm(x) + 1e-9)


def describe(path):
    im = Image.open(path).convert("RGB")
    im.thumbnail((160, 160), Image.BILINEAR)
    a = np.asarray(im, float) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    l = 0.299 * r + 0.587 * g + 0.114 * b
    s = (mx - mn) / np.maximum(mx, 1e-4)
    h = np.asarray(im.convert("HSV"), float)[..., 0] / 256
    hue = np.histogramdd(
        np.stack([(h * 12) % 12, np.minimum(s * 3, 2.99), np.minimum(mx * 4, 3.99)], -1).reshape(
            -1, 3
        ),
        bins=(12, 3, 4),
        range=((0, 12), (0, 3), (0, 4)),
    )[0]
    lab = np.histogramdd(
        np.stack([l, (r - g), (r + g) / 2 - b], -1).reshape(-1, 3),
        bins=(6, 8, 8),
        range=((0, 1.001), (-0.4, 0.4), (-0.4, 0.4)),
    )[0]
    gy, gx = np.gradient(l)
    m = np.hypot(gx, gy)
    o = ((np.arctan2(gy, gx) % np.pi) / np.pi * 8).astype(int) % 8
    H, W = l.shape
    yy, xx = (np.arange(H) * 4 // H)[:, None].repeat(W, 1), (np.arange(W) * 4 // W)[None].repeat(
        H, 0
    )
    hog = np.zeros((4, 4, 8))
    np.add.at(hog, (yy, xx, o), m)
    og = np.zeros(8)
    np.add.at(og, o, m)
    c = l[1:-1, 1:-1]
    code = sum(
        ((l[1 + dy : H - 1 + dy, 1 + dx : W - 1 + dx] > c + 0.01) * (1 << k))
        for k, (dy, dx) in enumerate(
            [(-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1)]
        )
    )
    lbp = np.bincount(code.ravel(), minlength=256)
    low = np.histogramdd(
        np.stack([(h * 12) % 12, np.minimum(s * 3, 2.99)], -1)[H // 2 :].reshape(-1, 2),
        bins=(12, 3),
        range=((0, 12), (0, 3)),
    )[0]
    return dict(
        hue=unit(np.sqrt(hue)),
        lab=unit(np.sqrt(lab)),
        hog=unit(np.sqrt(hog)),
        lbp=unit(np.sqrt(lbp)),
        ground=unit(np.sqrt(low)),
    )


if __name__ == "__main__":
    M = [load(n, w, s, "mac") for n, w, s in old_libraries()]
    Wn = [load(n, w, s, "win") for n, w, s in old_libraries()]
    R = {}
    with ProcessPoolExecutor(5) as ex:
        D = [list(ex.map(describe, l["paths"], chunksize=8)) for l in M]

    def put(name, X, l):
        iu = np.triu_indices(len(l["label"]), 1)
        t = l["truth"][iu]
        k = t >= 0
        a, b = z(X @ X.T)
        v = ((a + b) / 2)[iu][k]
        R.setdefault(name, []).append((AUC(t[k], v), AP(t[k], v)))
        return (a + b) / 2

    for l, w, d in zip(M, Wn, D):
        zs = {"vision": put("vision", l["fp"], l), "windows96": put("windows96", w["fp"], w)}
        for n in d[0]:
            zs[n] = put(n, np.stack([x[n] for x in d]), l)
        iu = np.triu_indices(len(l["label"]), 1)
        t = l["truth"][iu]
        k = t >= 0
        for n, parts in {
            "colors+texture": ("hue", "lab", "hog", "lbp"),
            "win96+all": ("windows96", "hue", "lab", "hog", "lbp"),
            "vision+lab": ("vision", "vision", "lab"),
            "vision+colors+lbp": ("vision", "vision", "vision", "lab", "lbp"),
        }.items():
            v = sum(zs[p] for p in parts)[iu][k]
            R.setdefault(n, []).append((AUC(t[k], v), AP(t[k], v)))
    for n, v in R.items():
        print(f"{n:20s} auc %.3f ap %.3f" % tuple(np.mean(v, 0)))
