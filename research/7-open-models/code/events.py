"""The photos of one event: the shipped model of study 5, with other vectors. See section 3 of the plan.

python3 events.py ready            the 81 training photographers with each kind of vectors
python3 events.py run              learns and predicts, each photographer by a model that never saw them
python3 events.py report           links found and wrong, and the chance to pass

Everything that is not a vector comes from study 5: clues, products, groups, silence, threshold."""

import json
import subprocess
import sys

import part1
from part1 import *

OUT = WORK + "study7/"
VECTORS = OUT + "vectors/"
KINDS = {
    "Vision": "what the Mac uses today",
    "SigLIP 8-bit": "with colors that ignore people, as on a Mac",
    "SigLIP 16-bit": "the same, larger file",
    "SigLIP 8-bit, PC": "colors of the whole photo: Windows has no outline of people",
    "Vision + SigLIP": "mean of the two likenesses",
}
PICTURE = ("whole", "whole_own", "detail_best", "detail_mean")
S_ = lambda x: x @ x.T


def vectors(name, size, files):
    z = np.load(f"{VECTORS}{name}.{size}.npz")
    at = {n: i for i, n in enumerate(z["names"])}
    k = [at[os.path.basename(f)[:-4]] for f in files]
    return z["whole"][k].astype(np.float32), z["tiles"][k].astype(np.float32)


def likeness(whole, tiles):
    """The four clues of the picture, calculated as in study 3."""
    n = len(whole)
    t = unit(tiles - tiles.mean((0, 1)))
    T = np.einsum("iad,jbd->ijab", t, t)
    return dict(
        whole=S_(unit(whole)),
        whole_own=S_(unit(whole - whole.mean(0))),
        detail_best=T.reshape(n, n, 81).max(2),
        detail_mean=(T.max(3).mean(2) + T.max(2).mean(2)) / 2,
    )


def with_vectors(a):
    """`copies` are the photos turned to gray: each one is read from the copy, the others as they are."""
    l, kind, gray = a
    if kind == "Vision":
        return l
    size = "fp16" if "16" in kind else "int8"
    whole, tiles = vectors(l["name"], size, l["files"])
    if gray:
        turned = np.array(["/prints/" in f for f in l["files"]])
        if turned.any():
            w, t = vectors("even-" + l["name"], size, np.array(l["files"])[turned])
            whole[turned], tiles[turned] = w, t
    X, o = l["X"].copy(), dict(l)
    for name, v in likeness(whole, tiles).items():
        k = NAMES.index(name)
        X[..., k] = (X[..., k] + v) / 2 if "+" in kind else v
    if "PC" in kind:
        everything = np.zeros(4096, np.float32)
        colors = np.stack([color(f, everything)[0] for f in l["files"]])
        X[..., NAMES.index("bg_colors")] = S_(colors)
        X[..., NAMES.index("bg_colors_own")] = S_(own(colors))
        o["bg"] = colors
    o["whole"] = np.concatenate([unit(l["whole"]), unit(whole)], -1) if "+" in kind else whole
    return dict(o, X=X)


def ready():
    L, G = pickle.load(open("part1-people.pkl", "rb"))
    for kind in KINDS:
        with ProcessPoolExecutor(5) as ex:
            x = [
                list(ex.map(with_vectors, [(l, kind, gray) for l in s], chunksize=4))
                for s, gray in ((L, False), (G, True))
            ]
        pickle.dump(x, open(f"{OUT}{kind}.pkl", "wb"))
        print(kind, len(x[0]), flush=True)


def speaks_and_learns(a):
    """Predictions of one fold, then the links at each threshold. Silent when the folder is not in order."""
    seed, f = a
    out = {}
    for (_, _, _, c, i), p in part1.learn(("breaks", seed, f)).items():
        if (c, i) in out:
            continue
        l = part1.L[i]
        ok = in_order(l, c)
        out[c, i] = [judge(l, cut(p, q) if ok else -np.arange(1, len(p) + 1))[:3] for q in CUTS], ok
    return out


def learn_colors_only(a):
    """The gray copies teach, but only the photos as they are are judged."""
    trial, seed, f = a
    train, test = part1.folds(seed, f)
    W, m = part1.fit(train, trial)
    return {
        (trial, seed, "color", c, i): part1.predict(W, m, part1.L[i], c, trial)
        for i in test
        for c in ORDERS
    }


def run(kinds):
    part1.learn = learn_colors_only
    for kind in kinds:
        x = pickle.load(open(f"{OUT}{kind}.pkl", "rb"))
        n = len(x[0])
        J, ok = np.zeros((6, 3, len(CUTS), n, 3)), np.zeros((3, n), bool)
        jobs = [(s, f) for s in range(6) for f in range(5)]
        with ProcessPoolExecutor(5, initializer=start, initargs=x) as ex:
            for (seed, _), r in zip(jobs, ex.map(speaks_and_learns, jobs)):
                for (c, i), (links, speaks) in r.items():
                    J[seed, ORDERS.index(c), :, i], ok[ORDERS.index(c), i] = links, speaks
        pickle.dump((J.mean(0), ok), open(f"{OUT}{kind}.links.pkl", "wb"))
        print(kind, "speaks in", ok.sum(1), flush=True)


def released(L, folder=WORK + "study6/index/"):
    """The groups of the app of today, on a Mac and on Windows, through its real core."""
    out = {}
    for system, index in (("Mac", "Support"), ("Windows", "Windows")):
        cases, keys = [], []
        for i, l in enumerate(L):
            part, number = l["files"][0].split("/")[-3:-1]
            folder_of = os.path.dirname(l["files"][0])
            names = sorted(f for f in os.listdir(folder_of) if f.endswith("jpg"))
            place = {f: f"{k + 1:05d}.jpg" for k, f in enumerate(names)}
            for o, c in enumerate(ORDERS):
                at = np.argsort(shuffled(l, c))
                photos = [place[os.path.basename(l["files"][k])] for k in at]
                w = f"{folder}{part}-{number}"
                cases.append(
                    dict(index=f"{w}/{index}/verso-index.sqlite", album=w + "/Album", photos=photos)
                )
                keys.append((i, o, at))
        a, b = OUT + "cases.json", OUT + "groups.json"
        json.dump(cases, open(a, "w"))
        subprocess.run(
            "cargo test --release -q -p verso-core --test groups_today".split(),
            cwd=WORK + "cores/now",
            env={**os.environ, "CASES": a, "OUT": b, "CARGO_TARGET_DIR": WORK + "cores/target-now"},
            check=True,
            stdout=subprocess.DEVNULL,
        )
        J = np.zeros((3, len(L), 3))
        for (i, o, at), groups in zip(keys, json.load(open(b))):
            lab = -np.arange(1, len(at) + 1)
            for q, g in enumerate(groups):
                lab[at[g]] = q + 1
            J[o, i] = judge(L[i], lab)[:3]
        out[system] = J
    return out


def start(l, g):
    part1.init(l, g)
    part1.learn = learn_colors_only


def ends(new, old, times=10000):
    """Points of links more, by date, with its interval over people."""
    n = len(new)
    D = np.random.default_rng(0).multinomial(n, np.ones(n) / n, size=times).astype(float)
    g = found(D @ new) - found(D @ old)
    return f"{found(new.sum(0)) - found(old.sum(0)):+.1f} ({np.percentile(g, 2.5):+.1f} to {np.percentile(g, 97.5):+.1f})"


def report(today):
    """`today` has the links of the released apps: {"Mac": ..., "Windows": ...}, orders x people x 3."""
    everyone = np.ones((1, 81))
    show = lambda x: " | ".join(
        f"{c} {found(x[o].sum(0)):.1f} / {wrong(x[o].sum(0)):.1f}" for o, c in enumerate(ORDERS)
    )
    print("TRAINING, 81 photographers. Links found / wrong, in %")
    for name, x in today.items():
        print(f"  released, {name:8s}", show(x))
    first = None
    for kind in KINDS:
        if not os.path.exists(f"{OUT}{kind}.links.pkl"):
            continue
        J, ok = pickle.load(open(f"{OUT}{kind}.links.pkl", "rb"))
        old = today["Windows" if "PC" in kind else "Mac"]
        for limit, met in chance(J, old).items():
            k = lowest(everyone, J, limit)[0]
            if k < 0:
                print(f"  {kind:17s} limit {limit} %: no threshold")
                continue
            x = J[:, k]
            if limit == 7:
                first = x if kind == "Vision" else first
            more = (
                f"| by date, against Vision {ends(x[2], first[2])}"
                if limit == 7 and first is not x
                else ""
            )
            print(
                f"  {kind:17s} limit {limit} %, {CUTS[k]:.2f}:",
                show(x),
                f"| chance to pass {met:.0f}",
                more,
            )


if __name__ == "__main__":
    what = sys.argv[1]
    if what == "ready":
        ready()
    elif what == "run":
        run(sys.argv[2:] or KINDS)
    elif what == "report":
        report(pickle.load(open(OUT + "today.pkl", "rb")))
    elif what == "today":
        L, _ = pickle.load(open("part1-people.pkl", "rb"))
        pickle.dump(released(L), open(OUT + "today.pkl", "wb"))
