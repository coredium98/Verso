from feats import *
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
from sklearn.metrics import roc_auc_score as AUC, average_precision_score as AP


def pal(a):
    mx, mn = a.max(-1), a.min(-1)
    d = mx - mn
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = (
        np.where(
            mx == r,
            ((g - b) / np.maximum(d, 1e-6)) % 6,
            np.where(mx == g, (b - r) / np.maximum(d, 1e-6) + 2, (r - g) / np.maximum(d, 1e-6) + 4),
        )
        / 6
    )
    h[d == 0] = 0
    s = d / np.maximum(mx, 1e-4)
    H = np.histogramdd(
        np.stack([h, s, mx], -1).reshape(-1, 3),
        bins=(12, 3, 4),
        range=((0, 1.0001), (0, 1.0001), (0, 1.0001)),
    )[0]
    return np.sqrt(H / H.sum()).ravel()


def inner(a, border):
    if border <= 0:
        return a
    k = int(np.ceil(min(a.shape[:2]) * border)) + 2
    return a[k:-k, k:-k]


def stretch(a, per):
    if per:
        lo, hi = np.percentile(a.reshape(-1, 3), (1, 99), axis=0)
    else:
        lo, hi = np.percentile(a, (1, 99))
    return np.clip((a - lo) / np.maximum(hi - lo, 0.2), 0, 1)


def balance(a):
    m = a.reshape(-1, 3).mean(0)
    x = a * (m.mean() / np.maximum(m, 0.02))
    return np.clip(x, 0, 1)


def job(x):
    p, b = x
    im = Image.open(p).convert("RGB")
    im.thumbnail((400, 400), Image.BILINEAR)
    a = inner(np.asarray(im, float) / 255, b)
    return dict(
        raw=pal(a),
        stretch1=pal(stretch(a, 0)),
        stretch3=pal(stretch(a, 1)),
        bal=pal(balance(stretch(a, 0))),
    )


def main():
    R = {}
    with ProcessPoolExecutor(5) as ex:
        for tag in ("new", "aged"):
            for n, w, s in old_libraries():
                if tag == "aged":
                    w = S + "study/work/old-aged/" + n[3:]
                l, wi = load(n, w, s, "mac"), load(n, w, s, "win")
                D = list(ex.map(job, zip(l["paths"], l["border"]), chunksize=6))
                iu = np.triu_indices(len(l["label"]), 1)
                t = l["truth"][iu]
                k = t >= 0
                Z = {}
                for m, X in {
                    "vision": l["fp"],
                    "windows96": wi["fp"],
                    "core palette": l["palette"],
                    **{q: np.stack([d[q] for d in D]) for q in D[0]},
                }.items():
                    a, b = z(X @ X.T)
                    Z[m] = ((a + b) / 2)[iu][k]
                Z["raw+stretch3"] = Z["raw"] + Z["stretch3"]
                Z["vision+raw+stretch3"] = 2 * Z["vision"] + Z["raw"] + Z["stretch3"]
                Z["vision+raw"] = 2 * Z["vision"] + Z["raw"]
                Z["vision+stretch3"] = 2 * Z["vision"] + Z["stretch3"]
                for m, v in Z.items():
                    R.setdefault(m, {}).setdefault(tag, []).append((AUC(t[k], v), AP(t[k], v)))
    for m, r in R.items():
        print(
            f"{m:22s}", *(f"{t}: auc %.3f ap %.3f  " % tuple(np.mean(v, 0)) for t, v in r.items())
        )


if __name__ == "__main__":
    main()
