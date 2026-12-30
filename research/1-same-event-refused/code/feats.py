"""Clues between two photos. Everything is measured against what is usual in the collection."""

from lib import *

SAME_PERSON = 0.48


def usual(sim):
    """Middle of the likeness of each photo with the others, and how far the lowest sixth is."""
    n = len(sim)
    s = np.where(np.eye(n, dtype=bool), np.nan, sim)
    mid = np.nanmedian(s, 1)
    low = np.nanpercentile(s, 16, axis=1)
    return mid, np.maximum(mid - low, 0.02)


def unusual(sim):
    """How unusual the likeness of two photos is, for both of them. Very high values say no more."""
    m, d = usual(sim)
    a = (sim - m[:, None]) / d[:, None]
    return np.clip((a + a.T) / 2, -3, LIMIT)


LIMIT = 6


def people(lib):
    n = len(lib["label"])
    out = np.zeros((3, n, n))
    knows = lib["kind"] == "mac"
    seen = [
        [
            i
            for i in range(min(len(lib["faces"][k]), len(lib["clothes"][k])))
            if lib["clothes"][k][i].any()
        ]
        for k in range(n)
    ]
    who = [np.stack([lib["faces"][k][i] for i in seen[k]]) if seen[k] else None for k in range(n)]
    wear = [
        np.stack([lib["clothes"][k][i] for i in seen[k]]) if seen[k] else None for k in range(n)
    ]
    for a in range(n):
        if who[a] is None:
            continue
        for b in range(a + 1, n):
            if who[b] is None:
                continue
            p = who[a] @ who[b].T >= SAME_PERSON
            c = wear[a] @ wear[b].T
            out[:, a, b] = out[:, b, a] = (
                min((p & (c >= 0.92)).any(1).sum(), 2),
                min((p & (c < 0.6)).sum(), 2) if knows else 0,
                (p.any() if knows else 0),
            )
    return out


NAMES = [
    "scene",
    "palette",
    "restored",
    "words",
    "same_clothes",
    "changed_clothes",
    "same_person",
    "border",
    "monochrome",
    "shape",
    "near",
]


def orderly(sim, rank):
    """How much more photos look like the next one of the folder than like any other. 0 in a pile."""
    o = np.argsort(rank)
    n = len(o)
    step = np.mean([sim[o[k], o[k + 1]] for k in range(n - 1)])
    iu = np.triu_indices(n, 1)
    return float(np.clip((step - sim[iu].mean()) / sim[iu].std() - 2 / np.sqrt(n), 0, 1))


def static(lib, project=None):
    n = len(lib["label"])
    v = lib["fp"] if project is None else project(lib["fp"])
    sim = v @ v.T
    if "people" not in lib:
        lib["people"] = people(lib)
    pe = lib["people"]
    b = lib["border"]
    lo, hi = np.minimum(b[:, None], b[None]), np.maximum(b[:, None], b[None])
    border = (hi > 0) & ((lo == 0) | (hi - lo > np.maximum(hi * 0.3, 0.012)))
    sh = lib["shape"]
    shape = np.abs(sh[:, None] - sh[None]) > 0.06 * np.maximum(sh[:, None], sh[None])
    mono = lib["mono"][:, None] != lib["mono"][None]
    freq = {}
    [freq.__setitem__(t, freq.get(t, 0) + 1) for s in lib["tags"] for t in s]
    w = lambda s: sum(np.log(n / freq[t]) for t in s)
    tags = np.array(
        [
            [w(x & y) / max(w(x | y), 1e-6) if x and y else 0 for y in lib["tags"]]
            for x in lib["tags"]
        ]
    )
    f = [
        unusual(sim),
        unusual(lib["palette"] @ lib["palette"].T),
        unusual(lib["restored"] @ lib["restored"].T),
        tags,
        pe[0],
        pe[1],
        pe[2],
        border,
        mono,
        shape,
    ]
    return sim + lib["restored"] @ lib["restored"].T, np.stack(
        [np.asarray(x, dtype=np.float32) for x in f], -1
    )


def features(lib, cond, seed=0, st=None):
    sim, f = st if st is not None else static(lib)
    r = order(lib, cond, seed)
    d = np.abs(r[:, None] - r[None])
    near = np.exp(-np.maximum(d - 1, 0) / 4.0) * orderly(sim, r)
    return np.concatenate([f, near[..., None].astype(np.float32)], -1)


def cluster(p, link, whole, fewest=3):
    """Average linkage: two groups become one while the average over ALL their pairs stays high."""
    from scipy.cluster.hierarchy import linkage, fcluster
    from scipy.spatial.distance import squareform

    d = 1 - p
    np.fill_diagonal(d, 0)
    d = (d + d.T) / 2
    lab = fcluster(linkage(squareform(d, checks=False), "average"), 1 - whole, "distance")
    g = {}
    [g.setdefault(x, []).append(k) for k, x in enumerate(lab)]
    return [m for m in g.values() if len(m) >= fewest]
