"""The exam of the events, for Windows. Opened once.

python3 events_exam.py freeze      fits the candidate on the 81 of training and prints its fingerprint
python3 events_exam.py rehearse    the same program on 19 people of training, with a model that never saw them
python3 events_exam.py open        the new people"""

import hashlib
import sys

import exam as old_exam
import part1
from events import *

KIND, LIMIT = "SigLIP 8-bit, PC", 0.92
MODEL, DONE = OUT + "candidate.pkl", OUT + "exam-links.pkl"
fingerprint = lambda path: hashlib.sha256(open(path, "rb").read()).hexdigest()


def fit_on(who):
    x = pickle.load(open(f"{OUT}{KIND}.pkl", "rb"))
    part1.L, part1.G = x
    return part1.fit([i for i, l in enumerate(x[0]) if who(l["name"])], "breaks")


def collection(f):
    """One new photographer. Only what the candidate reads: vectors, colors, black and white."""
    d = json.load(open(f"{OUT}people/{f}"))
    name = f"exam{d['id']:02d}"
    z = np.load(f"{VECTORS}{name}.int8.npz")
    at = {n: i for i, n in enumerate(z["names"])}
    P = [
        (p, f"{m:02d}_{k:02d}")
        for m, e in enumerate(d["events"] + [[p] for p in d["alone"]])
        for k, p in enumerate(e)
    ]
    P = [(p, n) for p, n in P if n in at]
    k = [at[n] for _, n in P]
    label, day = session_labels([p["at"] for p, _ in P])
    files = [f"{OUT}photos/exam/{d['id']:02d}/{n}.jpg" for _, n in P]
    whole = z["whole"][k].astype(np.float32)
    colors = np.stack([color(x, np.zeros(4096, np.float32))[0] for x in files])
    l = dict(name=name, label=label, day=day, truth=truth(label, day), files=files)
    l |= dict(gps=[p.get("gps") for p, _ in P], whole=whole, bg=colors)
    l["return"] = place_pairs(l)
    X = np.zeros((len(k), len(k), len(NAMES)))
    for n, v in likeness(whole, z["tiles"][k].astype(np.float32)).items():
        X[..., NAMES.index(n)] = v
    X[..., NAMES.index("bg_colors")] = S_(colors)
    X[..., NAMES.index("bg_colors_own")] = S_(own(colors))
    return dict(l, X=X, mono=np.array([one_tint(x) for x in files]))


def compare(E, today, W, m):
    n = len(E)
    J, silent = np.zeros((3, n, 3)), 0
    for i, l in enumerate(E):
        for o, c in enumerate(ORDERS):
            if in_order(l, c):
                J[o, i] = judge(l, cut(part1.predict(W, m, l, c, "breaks"), LIMIT))[:3]
            else:
                J[o, i, 2] = judge(l, -np.arange(1, len(l["label"]) + 1))[2]
                silent += c == "date"
    D = np.random.default_rng(0).multinomial(n, np.ones(n) / n, size=10000).astype(float)
    ends = lambda v: "%.1f to %.1f" % tuple(np.percentile(v, [2.5, 97.5]))
    print(f"{n} photographers, {sum(len(l['label']) for l in E)} photos. Silent by date: {silent}")
    for o, c in enumerate(ORDERS):
        for name, x in (("Candidate", J), *today.items()):
            print(
                f"  {c:6s} {name:10s} found {found(x[o].sum(0)):5.1f} ({ends(found(D @ x[o]))})"
                f"  wrong {wrong(x[o].sum(0)):5.1f} ({ends(wrong(D @ x[o]))})"
            )
    for name, x in today.items():
        print(f"  by date, candidate against {name}: {ends_of(J[2], x[2])}")
    low = (wrong(J.sum(1)) <= WRONG).all()
    gains = found(D @ J[2]) - found(D @ today["Windows"][2])
    print("1. At most 10 % of wrong links in the three orders:", "YES" if low else "NO")
    print(
        "2. More links than Windows today, whole interval:",
        "YES" if np.percentile(gains, 2.5) > 0 else "NO",
    )
    return J


ends_of = ends

if __name__ == "__main__":
    what = sys.argv[1]
    if what == "freeze":
        pickle.dump(fit_on(lambda name: True), open(MODEL, "wb"))
        W, m = pickle.load(open(MODEL, "rb"))
        print("model", fingerprint(MODEL), "threshold", LIMIT, "program", fingerprint(__file__))
    elif what == "rehearse":
        L = pickle.load(open(f"{OUT}{KIND}.pkl", "rb"))[0]
        k = [i for i, l in enumerate(L) if l["name"].startswith("train")]
        now = pickle.load(open(OUT + "today.pkl", "rb"))
        W, m = fit_on(lambda name: not name.startswith("train"))
        compare([L[i] for i in k], {s: x[:, k] for s, x in now.items()}, W, m)
    elif what == "open":
        if os.path.exists(DONE):
            sys.exit("The exam was already opened.")
        print("model", fingerprint(MODEL), "program", fingerprint(__file__))
        W, m = pickle.load(open(MODEL, "rb"))
        E = [collection(f) for f in sorted(os.listdir(OUT + "people")) if f.endswith(".json")]
        seen = pickle.load(open(f"{OUT}{KIND}.pkl", "rb"))[0]
        print("almost the same as a photo of training, not judged:", old_exam.prepare(E, seen))
        pickle.dump(E, open(OUT + "exam.pkl", "wb"))
        now = released(E, OUT + "index/")
        pickle.dump((compare(E, now, W, m), now), open(DONE, "wb"))
