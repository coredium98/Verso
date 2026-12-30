"""The current model, checked after the outside review. See amendment 28.

python3 check.py app    what the released app does, on the same photographers
python3 check.py        the model, and the model without each of its parts
"""

import subprocess
import sys

from bw import COLOR, pick
from inter import *
from size import gain

ORDERS = ("mixed", "mostly", "date")
PARTS = dict(picture=[0, 1], colors=[2, 3], details=[4, 5], learned=[6], neighbors=[7])


def one_tint(photo):
    """Same calculation as is_monochrome in crates/verso-core/src/photo_index/look.rs."""
    im = Image.open(photo).convert("RGB")
    im.thumbnail((400, 400))
    r, g, b = np.moveaxis(np.asarray(im, np.float64) / 255, -1, 0)
    light = (r + g + b) / 3
    spread = max(light.var(), 1e-6)

    def left_over(x):
        shared = ((light - light.mean()) * (x - x.mean())).mean()
        return np.sqrt(max(x.var() - shared**2 / spread, 0))

    return left_over(r - g) < 0.022 and left_over((r + g) / 2 - b) < 0.022


def printed(l):
    """The collection with some photos in black and white, half of them with the tint of a print."""
    g = pick(l)
    src = f"{HERE}prints/{l['name']}"
    out = src + ".seen"
    r = np.random.default_rng(int(l["name"][-2:]))
    if not os.path.exists(src + ".done"):
        os.makedirs(src, exist_ok=True)
        for f in np.array(l["files"])[g]:
            a = np.asarray(Image.open(f).convert("L"), np.float32) / 255
            tint = np.array([1, 1, 1]) if r.random() < 0.5 else np.array([1, 0.9, 0.74])
            dark = r.uniform(0, 0.12)
            a = (dark + a * (0.95 - dark))[..., None] * tint
            Image.fromarray((a * 255).astype("uint8")).save(
                f"{src}/{os.path.basename(f)}", quality=90
            )
        subprocess.run([WORK + "extract", src, out], capture_output=True, check=True)
        open(src + ".done", "w").close()
    o = dict(l)
    for k in ("whole", "back", "tiles", "classes", "people", "bg", "fg", "light"):
        o[k] = l[k].copy()
    o["files"] = list(l["files"])
    C = o["classes"].shape[1]
    for i in np.flatnonzero(g):
        n = os.path.basename(l["files"][i])[:-4]
        x = np.fromfile(f"{out}/{n}.f32", np.float32)
        o["whole"][i] = x[:768]
        o["back"][i] = x[768:1536]
        o["tiles"][i] = x[1536:8448].reshape(9, 768)
        o["classes"][i] = x[8448 : 8448 + C]
        o["people"][i] = x[8448 + C : 8456 + C]
        o["files"][i] = f"{src}/{n}.jpg"
        o["bg"][i], o["fg"][i], o["light"][i] = color(o["files"][i], x[-4096:])
    o = full(o)
    o["turned"] = g
    o["mono"] = np.array([one_tint(f) for f in o["files"]])
    return o


def table(l, W, c, without):
    one = l["mono"][:, None] != l["mono"][None]
    both = l["mono"][:, None] & l["mono"][None]
    if "gray" not in without and (~one).any():
        X = l["X"].copy()
        for k in COLOR:
            X[..., k][one] = np.median(X[..., k][~one])
        l = dict(l, X=X)
    X = build(l, W, c, "none")
    X = X[..., [k for p, ks in PARTS.items() if p not in without for k in ks]]
    out = [X]
    if "products" not in without:
        i = np.triu_indices(X.shape[-1])
        out.append(X[..., i[0]] * X[..., i[1]])
    if "gray" not in without:
        out += [one[..., None], both[..., None]]
    return np.concatenate(out, -1).astype(np.float32)


def init(x, y):
    global L, G
    L, G = x, y


def fold(a):
    """All the copies of a photographer stay together, in the folds and in the two halves."""
    without, seed, f = a
    who = np.random.default_rng(seed).permutation(len(L)) if seed else np.arange(len(L))
    test = [i for n, i in enumerate(who) if n % 5 == f]
    train = [i for n, i in enumerate(who) if n % 5 != f]
    sets = [L] if "gray" in without else [L, G]
    W = {
        k: within([s[i] for i in part for s in sets], GET["apple"], 0.3)
        for k, part in (("a", train[::2]), ("b", train[1::2]), ("all", train))
    }
    D = [
        dict(s[i], X=table(s[i], W["b" if n % 2 == 0 else "a"], c, without))
        for n, i in enumerate(train)
        for s in sets
        for c in ORDERS
    ]
    k = list(range(D[0]["X"].shape[-1]))
    m = fitw("logistic", D, k, 1, 0.01)
    return [
        (without, seed, i, name, c, prob(m, dict(s[i], X=table(s[i], W["all"], c, without)), k), f)
        for i in test
        for name, s in (("color", L), ("gray", G))
        for c in ORDERS
    ]


def allowed(J, limit=10):
    """Lowest threshold that keeps the wrong links under the limit in every order, and above it too."""
    good = None
    for q in sorted(CUTS, reverse=True):
        if any(rates(J[c][q])[1] > limit or rates(J[c][q])[2] > limit for c in ORDERS):
            break
        good = q
    return good


def spread(J, draws=4000):
    r = np.random.default_rng(0)
    q = r.integers(0, len(J), (draws, len(J)))
    right, wrong, wanted = (J[q, k].sum(1) for k in range(3))
    return np.percentile(100 * right / wanted, [2.5, 97.5]), np.percentile(
        100 * wrong / np.maximum(right + wrong, 1), [2.5, 97.5]
    )


def tell_groups(name, J, old=None):
    f, w, e = rates(J)
    a, b = spread(J)
    n = [x for x in J if x[0] + x[1]]
    many = sum(x[1] > 0.1 * (x[0] + x[1]) for x in n)
    line = f"  {name:22s} found {f:4.1f} ({a[0]:.1f} to {a[1]:.1f})  wrong {w:4.1f} ({b[0]:.1f} to {b[1]:.1f})"
    line += f"  above 10 % wrong: {many} of {len(n)} with a group"
    if old is not None:
        d = gain(J, old)
        line += f"  more links than the app {d[0]:+.1f} to {d[1]:+.1f}"
    print(line, flush=True)


def app(people="g71.pkl", out="app71.pkl"):
    import sqlite3

    import core

    L = pickle.load(open(people, "rb"))
    libs = []
    for l in L:
        part, n = l["name"][:-2], l["name"][-2:]
        w = f"{HERE}app/{part}/{n}"
        db = sqlite3.connect(f"file:{w}/Support/verso-index.sqlite?mode=ro", uri=True)
        names = sorted(f[:-4] for f in os.listdir(f"{HERE}photos/{part}/{n}") if f.endswith(".jpg"))
        at = {
            names[int(os.path.basename(p)[:5]) - 1]: p
            for (p,) in db.execute("select path from photos")
        }
        paths = [at[os.path.basename(f)[:-4]] for f in l["files"]]
        libs.append(
            dict(name=l["name"], kind="mac", work=w, label=l["label"], day=l["day"], paths=paths)
        )
    where = {l["name"]: i for i, l in enumerate(L)}
    old = {c: [None] * len(L) for c in (*ORDERS, "order")}
    for l, c, _, groups, _ in core.run_core("new", libs, tuple(old)):
        lab = -np.arange(1, len(l["label"]) + 1)
        for q, m in enumerate(groups):
            lab[m] = q
        old[c][where[l["name"]]] = judge(L[where[l["name"]]], lab)
    pickle.dump(old, open(out, "wb"))
    print("Released app, 1.32.0")
    for c in old:
        tell_groups(c, np.array(old[c]))


def main():
    from concurrent.futures import ThreadPoolExecutor

    L = pickle.load(open("g71.pkl", "rb"))
    for l in L:
        l["mono"] = np.array([one_tint(f) for f in l["files"]])
    with ThreadPoolExecutor(4) as ex:
        G = list(ex.map(printed, L))
    slim = lambda l: {k: v for k, v in l.items() if k not in ("dino", "faces", "back", "tiles")}
    L, G = [slim(l) for l in L], [slim(l) for l in G]
    turned = np.concatenate([g["turned"] for g in G])
    seen = np.concatenate([g["mono"] for g in G])
    print(
        f"{len(L)} photographers. Turned to gray: {turned.sum()} of {len(turned)}, seen as gray: "
        f"{(turned & seen).sum()}. Other photos seen as gray: {(~turned & seen).sum()}."
    )
    T = [((), s) for s in range(6)]
    T += [((p,), 0) for p in ("learned", "colors", "details", "neighbors", "products", "gray")]
    P, F = {}, {}
    with ProcessPoolExecutor(5, initializer=init, initargs=(L, G)) as ex:
        for r in ex.map(fold, [(*t, f) for t in T for f in range(5)]):
            for without, seed, i, name, c, p, f in r:
                P[without, seed, name, c, i] = p
                F[seed, i] = f
    pickle.dump((P, F), open("check.pkl", "wb"))
    report(L, G, P, F)


def report(L, G, P, F):
    old = pickle.load(open("app71.pkl", "rb"))
    n = len(L)
    sets = dict(color=L, gray=G)
    probs = lambda t, name, c: [P[(*t, name, c, i)] for i in range(n)]
    full_model = ((), 0)
    print("\nPAIRS, average precision. Each part removed in turn, against the whole model")
    base = {(s, c): ap(sets[s], probs(full_model, s, c)) for s in sets for c in ORDERS}
    print("  whole model           ", *[f"{s} {c} {v.mean():.3f}" for (s, c), v in base.items()])
    curves = {}
    for t in sorted({k[:2] for k in P}, key=str):
        curves[t] = {s: {c: curve(sets[s], probs(t, s, c)) for c in ORDERS} for s in sets}
        if t == full_model:
            continue
        o = []
        for (s, c), v in base.items():
            d = ap(sets[s], probs(t, s, c)) - v
            o.append(f"{s} {c} {d.mean():+.4f} ({interval(d)[0]:+.4f} to {interval(d)[1]:+.4f})")
        print(
            f"  {'other split ' + str(t[1]) if t[1] else 'without ' + t[0][0]:22s}", " | ".join(o)
        )
    print("\nGROUPS, one threshold for every order, at most 10 % wrong on the photos in color")
    for t, J in curves.items():
        q = allowed(J["color"])
        name = (
            "whole model" if t == full_model else f"split {t[1]}" if t[1] else "without " + t[0][0]
        )
        if q is None:
            print(f"  {name:22s} no threshold")
            continue
        o = [f"{s} {c} " + "%.1f / %.1f" % rates(J[s][c][q])[:2] for s in sets for c in ORDERS]
        print(f"  {name:22s} threshold {q}:", " | ".join(o))
    J = curves[full_model]
    q = allowed(J["color"])
    if q:
        print(f"\nWHOLE MODEL at {q}, in detail")
        for s in sets:
            for c in ORDERS:
                tell_groups(f"{s} {c}", J[s][c][q], np.array(old[c]) if s == "color" else None)
    print("\nWHOLE MODEL, threshold chosen without the photographers it is applied to")
    H = {(s, c): [None] * n for s in sets for c in ORDERS}
    used = []
    for f in range(5):
        others = np.array([F[0, i] != f for i in range(n)])
        q = allowed({c: {z: J["color"][c][z][others] for z in CUTS} for c in ORDERS})
        used.append(q)
        for i in np.flatnonzero(~others):
            for s, c in H:
                H[s, c][i] = J[s][c][q][i] if q else np.array([0, 0, J[s][c][CUTS[0]][i][2], 0])
    print("  thresholds", used)
    for s, c in H:
        tell_groups(f"{s} {c}", np.array(H[s, c]), np.array(old[c]) if s == "color" else None)


if __name__ == "__main__":
    app() if sys.argv[1:] == ["app"] else main()
