"""Color and black-and-white photos of one event. See amendment 26."""

from place import WORK
from inter import *
import subprocess

COLOR = [NAMES.index("bg_colors"), NAMES.index("bg_colors_own")]


def init(x, y):
    global L, G
    L, G = x, y


def pick(l):
    r = np.random.default_rng(int(l["name"][-2:]) + 1000 * len(l["name"]))
    ev = np.unique(l["label"])
    whole = r.choice(ev, max(1, round(0.15 * len(ev))), replace=False)
    g = np.isin(l["label"], whole)
    return g | (r.random(len(g)) < 0.15)


def gray(l):
    g = pick(l)
    src = f'{HERE}gray/{l["name"]}'
    out = src + ".seen"
    if not os.path.exists(src + ".done"):
        os.makedirs(src, exist_ok=True)
        for f in np.array(l["files"])[g]:
            Image.open(f).convert("L").convert("RGB").save(
                f"{src}/{os.path.basename(f)}", quality=92
            )
        subprocess.run([WORK + "extract", src, out], capture_output=True)
        open(src + ".done", "w").close()
    o = dict(l)
    [
        o.__setitem__(k, l[k].copy())
        for k in ("whole", "back", "tiles", "classes", "people", "bg", "fg", "light")
    ]
    C = o["classes"].shape[1]
    for i in np.flatnonzero(g):
        n = os.path.basename(l["files"][i])[:-4]
        x = np.fromfile(f"{out}/{n}.f32", np.float32)
        o["whole"][i] = x[:768]
        o["back"][i] = x[768:1536]
        o["tiles"][i] = x[1536:8448].reshape(9, 768)
        o["classes"][i] = x[8448 : 8448 + C]
        o["people"][i] = x[8448 + C : 8456 + C]
        o["bg"][i], o["fg"][i], o["light"][i] = color(f"{src}/{n}.jpg", x[-4096:])
    o = full(o)
    o["mono"] = g
    return o


def make2(l, W, c, aware):
    mono = l.get("mono", np.zeros(len(l["label"]), bool))
    one = mono[:, None] != mono[None]
    if aware:
        X = l["X"].copy()
        for k in COLOR:
            v = X[..., k]
            v[one] = np.median(v[~one])
        l = dict(l, X=X)
    Z = make(l, W, c, "products")
    return (
        np.concatenate([Z, one[..., None], (mono[:, None] & mono[None])[..., None]], -1).astype(
            np.float32
        )
        if aware
        else Z
    )


def fold(a):
    v, f = a
    aug, aware = v
    tr = [i for i in range(len(L)) if i % 5 != f]
    S = [L[i] for i in tr] + ([G[i] for i in tr] if aug else [])
    half = [n % len(tr) % 2 for n in range(len(S))]
    W = {
        k: within([l for l, h in zip(S, half) if h in q], GET["apple"], 0.3)
        for k, q in (("a", (0,)), ("b", (1,)), ("all", (0, 1)))
    }
    D = [
        dict(l, X=make2(l, W["b" if half[n] == 0 else "a"], c, aware))
        for n, l in enumerate(S)
        for c in CONDS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("logistic", D, k, 1, 0.01)
    return v, [
        (i, t, c, prob(m, dict(l, X=make2(l, W["all"], c, aware)), k))
        for i in range(len(L))
        if i % 5 == f
        for t, l in (("color", L[i]), ("gray", G[i]))
        for c in ("mixed", "order")
    ]


if __name__ == "__main__":
    from concurrent.futures import ThreadPoolExecutor

    L = pickle.load(open("g71.pkl", "rb"))
    with ThreadPoolExecutor(3) as ex:
        G = list(ex.map(gray, L))
    print(
        len(L),
        "collections;",
        sum(g["mono"].sum() for g in G),
        "of",
        sum(len(g["mono"]) for g in G),
        "photos in gray",
        flush=True,
    )
    V = {
        "model of 22": (False, False),
        "trained with gray copies": (True, False),
        "and gray known, colors neutral": (True, True),
    }
    P = {}
    with ProcessPoolExecutor(3, initializer=init, initargs=(L, G)) as ex:
        for v, r in ex.map(fold, [(v, f) for v in V.values() for f in range(5)]):
            for i, t, c, p in r:
                P[v, t, c, i] = p
    pickle.dump(P, open("bw.pkl", "wb"))
    n = len(L)
    for name, v in V.items():
        for c in ("mixed", "order"):
            o = []
            for t, S in (("color", L), ("gray", G)):
                p = [P[v, t, c, i] for i in range(n)]
                z = [P[(False, False), t, c, i] for i in range(n)]
                d = ap(S, p) - ap(S, z)
                b = best(curve(S, p), 10)
                o.append(
                    f"{t}: pairs {ap(S,p).mean():.3f} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f}) groups {b[1] if b else 0:.1f}"
                )
            a = np.zeros((3, 3))
            for i, g in enumerate(G):
                q = cut(P[v, "gray", c, i], b[0] if b else 0.8)
                s = q[:, None] == q[None]
                m = g["mono"].astype(int)
                kind = m[:, None] + m[None]
                u = np.triu(np.ones_like(s), 1).astype(bool)
                for k in range(3):
                    w = u & (kind == k)
                    a[k] += [
                        (s & w & (g["truth"] == 1)).sum(),
                        (w & (g["truth"] == 1)).sum(),
                        (s & w & (g["truth"] == 0)).sum(),
                    ]
            print(
                f"{name:32s} {c:6s}",
                " | ".join(o),
                "| links found color-color %.0f%%, color-gray %.0f%%, gray-gray %.0f%%; wrong %s"
                % (*[100 * x[0] / max(x[1], 1) for x in a], a[:, 2].astype(int)),
                flush=True,
            )
