"""The exam of part 1. See amendments 4, 6 and 7. It is opened once.

python3 exam.py freeze      fits the model on the 81 of training, saves it, prints its fingerprint
python3 exam.py rehearse    the same program, with training people in place of the exam
python3 exam.py open        the exam. Refuses to run twice.
"""

import hashlib

import part1
from part1 import *

TRIAL = "breaks"
LIMIT = 0.86
MODEL = "part1-model.pkl"
DONE = "exam-links.pkl"


def fingerprint(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def fit_on(who):
    x = pickle.load(open("part1-people.pkl", "rb"))
    keep = [i for i, l in enumerate(x[0]) if who(l["name"])]
    part1.L, part1.G = x
    return part1.fit(keep, TRIAL)


def prepare(E, training):
    """Photos that are almost the same as one of training are not judged."""
    seen = np.concatenate([unit(l["whole"]) for l in training])
    back = np.concatenate([l["bg"] for l in training])
    out = 0
    for l in E:
        l["mono"] = np.array([one_tint(f) for f in l["files"]])
        twin = ((unit(l["whole"]) @ seen.T > 0.9) & (l["bg"] @ back.T > 0.9)).any(1)
        l["truth"] = l["truth"].copy()
        l["truth"][twin] = l["truth"][:, twin] = -1
        out += twin.sum()
    return out


def groups_of(l, c, W, m):
    if not in_order(l, c):
        return -np.arange(1, len(l["label"]) + 1)
    return cut(predict(W, m, l, c, TRIAL), LIMIT)


def more(l, lab):
    """Links nobody can judge between two days in a row, photos in the wrong group, photos grouped."""
    i = np.triu_indices(len(lab), 1)
    same = (lab[:, None] == lab[None])[i]
    days = np.abs(l["day"][:, None] - l["day"][None])[i]
    groups = [np.flatnonzero(lab == q) for q in np.unique(lab[lab > 0])]
    return [
        (same & (l["truth"][i] == -1) & (days == 1)).sum(),
        sum(len(g) - np.bincount(l["label"][g]).max() for g in groups),
        sum(map(len, groups)),
    ]


def judge_all(E, old, W, m):
    n = len(E)
    J, X = np.zeros((3, n, 3)), np.zeros((3, n, 3))
    speaks = np.zeros((3, n), bool)
    for i, l in enumerate(E):
        for o, c in enumerate(ORDERS):
            lab = groups_of(l, c, W, m)
            J[o, i], X[o, i], speaks[o, i] = judge(l, lab)[:3], more(l, lab), in_order(l, c)
    old = np.array([np.array(old[c])[:, :3] for c in ORDERS], float)
    r = np.random.default_rng(0)
    D = r.multinomial(n, np.ones(n) / n, size=10000).astype(float)
    ends = lambda v: "%.1f to %.1f" % tuple(np.percentile(v, [2.5, 97.5]))
    gains = found(total(D, J)) - found(total(D, old))
    print(f"{n} photographers, {sum(len(l['label']) for l in E)} photos")
    for o, c in enumerate(ORDERS):
        a, z, x = J[o].sum(0), old[o].sum(0), X[o].sum(0)
        has = J[o][:, 0] + J[o][:, 1] > 0
        over = wrong(J[o])[has] > WRONG
        print(f"\n{c}: speaks in {speaks[o].sum()} folders of {n}")
        print(f"  found {found(a):.1f} ({ends(found(total(D, J[o])))}), today {found(z):.1f}")
        print(f"  wrong {wrong(a):.1f} ({ends(wrong(total(D, J[o])))}), today {wrong(z):.1f}")
        print(f"  more links than today {found(a) - found(z):+.1f} ({ends(gains[:, o])})")
        print(
            f"  photographers with a group {has.sum()}, above 10 % wrong {over.sum()}"
            f" | photos in the wrong group {100*x[1]/max(x[2],1):.1f} %"
            f" | wrong links if the next day counts {100*(a[1]+x[0])/max(a[0]+a[1]+x[0],1):.1f} %"
        )
    a, z = J.sum(1), old.sum(1)
    rule = (
        ("1. At most 10 % of wrong links in the three orders", (wrong(a) <= WRONG).all()),
        ("2. By date, more links than today, whole interval", np.percentile(gains[:, 2], 2.5) > 0),
        ("3. Mixed, not more wrong links than today", wrong(a)[0] <= wrong(z)[0]),
    )
    print()
    for name, met in rule:
        print(f"{name}: {'YES' if met else 'NO'}")
    print("RESULT:", "PASSED" if all(met for _, met in rule) else "NOT PASSED")
    return J, X, old


if __name__ == "__main__":
    what = sys.argv[1]
    if what == "freeze":
        W, m = fit_on(lambda name: True)
        s, g = m.named_steps["standardscaler"], m.named_steps["logisticregression"]
        pickle.dump((W, m), open(MODEL, "wb"))
        for name, v in (
            ("projection", W),
            ("mean", s.mean_),
            ("scale", s.scale_),
            ("weights", g.coef_),
        ):
            print(f"{name:11s} {hashlib.sha256(np.round(v, 6).tobytes()).hexdigest()}")
        print("constant", g.intercept_[0], "threshold", LIMIT, "\nmodel", fingerprint(MODEL))
    elif what == "rehearse":
        full81 = pickle.load(open("g81.pkl", "rb"))
        k = [i for i, l in enumerate(full81) if l["name"].startswith("train")]
        rest = [l for i, l in enumerate(full81) if i not in k]
        old = pickle.load(open("app81.pkl", "rb"))
        E = [full81[i] for i in k]
        print("almost the same as a photo of training, not judged:", prepare(E, rest))
        W, m = fit_on(lambda name: not name.startswith("train"))
        judge_all(E, {c: [old[c][i] for i in k] for c in ORDERS}, W, m)
    elif what == "open":
        if os.path.exists(DONE):
            sys.exit("The exam was already opened.")
        W, m = pickle.load(open(MODEL, "rb"))
        E = [full(l) for part in ("validation", "test") for l in data(part)]
        assert len(E) == 44, len(E)
        twins = prepare(E, pickle.load(open("g81.pkl", "rb")))
        pickle.dump(E, open("exam.pkl", "wb"))
        app("exam.pkl", "exam-app.pkl")
        print("\nmodel", fingerprint(MODEL))
        print("almost the same as a photo of training, not judged:", twins)
        pickle.dump(judge_all(E, pickle.load(open("exam-app.pkl", "rb")), W, m), open(DONE, "wb"))
