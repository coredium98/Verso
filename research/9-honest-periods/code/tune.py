"""How the years follow a face: the same calculation as `Ageing` in dating.rs, fitted for each model.

python3 tune.py            every trial, each person estimated by settings that never saw this person
python3 tune.py "refit final"      the settings that were kept, learned on everyone"""

import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from scipy.optimize import minimize

import facelib
from place import WORK

NOW, CONFIDENCE, LONGEST, SPREAD = 2026, 0.85, 40, 400.0
PARTS = ("training", "validation", "exam")


def cases(kind, seeds=(0, 1, 2)):
    """One line for each photo and draw: likeness between the dated faces, with the undated one, and the years."""
    out = []
    facelib.R = WORK + ("study9/arc/" if kind == "arc" else "study8/core/")
    for part in PARTS:
        L = facelib.people(part, "mac" if kind == "mac" else "win")
        prints = {p["path"]: p["e"] for q in L["people"] for p in q["photos"]}
        for seed in seeds:
            for c in facelib.cases(L, seed=seed, birth=True):
                name = f"Person {c['person']}"
                own = [x for x in c["photos"] if x["year"] and x["name"] == name]
                e, t = np.stack([prints[x["path"]] for x in own]), prints[c["target"]]
                birth = c["births"].get(name.lower())
                if birth is None or c["year"] - birth < 18:
                    continue
                out.append(dict(who=(part, c["person"]), year=c["year"], birth=birth, y=np.array([x["year"] for x in own], float), oldest=min(x["year"] for x in c["photos"] if x["year"]), K=e @ e.T, k=e @ t))  # fmt: skip
    return out


def lives(C):
    """Years between the first and the last photo of each person."""
    seen = {}
    for c in C:
        seen.setdefault(c["who"], set()).update([c["year"], *c["y"]])
    return {w: max(v) - min(v) for w, v in seen.items()}


def with_wrong_dates(C, share=0.05):
    """A scan can carry the day of the scan."""
    chance = np.random.default_rng(9)
    return [c | dict(y=np.where(chance.random(len(c["y"])) < share, 2019.0, c["y"])) for c in C]


def batches(C):
    """Cases with the same number of dated photos are solved together."""
    sizes = {}
    for i, c in enumerate(C):
        sizes.setdefault(len(c["y"]), []).append(i)
    return [(np.array(at), np.stack([C[i]["K"] for i in at]), np.stack([C[i]["k"] for i in at]), np.stack([C[i]["y"] for i in at])) for at in sizes.values()]  # fmt: skip


def answer(B, count, th, form):
    """Middle and variance of the year for each case."""
    reach, likeness, noise = np.exp(th[:3])
    if form.startswith(
        "safe"
    ):  # Study 2: many photos make the answer too sure without more years here.
        noise += float(form[4:])
    middle, variance = np.zeros(count), np.zeros(count)
    alone = noise
    for at, K, k, y in B:
        if form.startswith("crowd"):  # Many photos together never tell more than a few.
            crowd, _, least = form[5:].partition("+")
            noise = np.sqrt((alone + float(least or 0)) ** 2 + float(crowd) * y.shape[1])
        m = y.mean(1, keepdims=True)
        own = y.var(1, ddof=1)
        if form == "life":  # Someone photographed for a long time changes more.
            r2 = reach**2 + np.exp(th[4]) * own
        else:
            r2 = np.full(len(y), reach**2)
        near = lambda s: np.exp(-(1 - s) / likeness)
        A = r2[:, None, None] * near(K) + SPREAD + noise**2 * np.eye(y.shape[1])
        b = r2[:, None] * near(k) + SPREAD
        x = np.linalg.solve(A, np.stack([y - m, b], -1))
        middle[at] = m[:, 0] + (b * x[..., 0]).sum(1)
        variance[at] = r2 + SPREAD + noise**2 - (b * x[..., 1]).sum(1)
    return middle, np.maximum(variance, 1)


YEARS = np.arange(1790, NOW + 1)


def likelihood(C, middle, variance, doubt, form, th, birth):
    first = np.array([max(1820, c["birth"] if birth else c["oldest"] - 30) for c in C])
    d2 = (YEARS - middle[:, None]) ** 2 / variance[:, None]
    p = (1 + d2 / 4) ** -2.5 if form == "tails" else np.exp(-0.5 * d2)
    inside = YEARS >= first[:, None]
    p = np.where(inside, p, 0)
    p /= np.maximum(p.sum(1, keepdims=True), 1e-300)
    return np.where(inside, doubt / inside.sum(1, keepdims=True) + (1 - doubt) * p, 0)


def predict(C, B, th, form, birth=True):
    return likelihood(C, *answer(B, len(C), th, form), 1 / (1 + np.exp(-th[3])), form, th, birth)


def loss(th, C, B, at, w, form):
    p = predict(C, B, th, form)
    return float((-np.log(np.maximum(p[np.arange(len(C)), at], 1e-6)) * w).sum() + 0.003 * np.square(th).sum())  # fmt: skip


def fit(C, form, span=None):
    """Each person counts as much as another. With `span`, short and long lives count for a half each."""
    who = [c["who"] for c in C]
    times = {w: who.count(w) for w in set(who)}
    w = np.array([1 / times[x] for x in who])
    if span:
        long = np.array([span[x] >= 25 for x in who])
        w[long] /= w[long].sum()
        w[~long] /= w[~long].sum()
    w /= w.sum()
    start = [2.5, -0.5, 1.5, -2.0] + ([-1.0] if form == "life" else [])
    args = (C, batches(C), np.array([c["year"] - YEARS[0] for c in C]), w, form)
    return minimize(loss, start, args, method="Nelder-Mead", options=dict(maxiter=400, xatol=0.01, fatol=0.0005)).x  # fmt: skip


def periods(p):
    """The shortest run of years that holds the confidence, like `shortest_period`."""
    s = np.concatenate([np.zeros((len(p), 1)), np.cumsum(p, 1)], 1)
    first, last = np.full(len(p), -1), np.full(len(p), -1)
    for n in range(1, LONGEST + 1):
        held = s[:, n:] - s[:, :-n]
        k = held.argmax(1)
        new = (first < 0) & (held[np.arange(len(p)), k] >= CONFIDENCE * s[:, -1])
        first[new], last[new] = YEARS[k[new]], YEARS[k[new]] + n - 1
    return first, last


def table(C, p):
    first, last = periods(p)
    year = np.array([c["year"] for c in C])
    away = np.array([abs(c["year"] - np.median(c["y"])) for c in C])
    said, right = first > 0, (first <= year) & (year <= last)
    whole = np.array([NOW - c["birth"] + 1 for c in C])
    score = np.where(said, last - first + 1 + 10 * np.maximum(0, np.maximum(first - year, year - last)), whole)  # fmt: skip
    far = [f"{100*right[m & said].mean():3.0f}/{100*(right & said)[m].mean():3.0f}" for m in (away < 8, (away >= 8) & (away < 15), (away >= 15) & (away < 25), away >= 25)]  # fmt: skip
    return f"answers {100*said.mean():3.0f} right {100*right[said].mean():5.1f} length {np.median((last - first + 1)[said]):3.0f} score {score.mean():5.1f} | right/found by distance from the middle: {' '.join(far)}"


OLD = dict(
    win=(1.054, 0.991, 9.07, 0.131),
    mac=(15.19, 1.588, 4.08, 0.146),
    arc=(15.19, 1.588, 4.08, 0.146),
)
as_th = lambda v: np.r_[np.log(v[:3]), np.log(v[3] / (1 - v[3]))]


def trial(job):
    """`form` is the calculation, then who teaches it: everyone, or only people seen during 25 years."""
    kind, form = job
    C, (form, _, teachers) = cases(kind), form.partition(" ")
    span, wrong = lives(C), with_wrong_dates(C)
    ids = sorted(span)
    least = {"long": 25, "middle": 15}.get(teachers, 0)
    teaches = lambda w: span[w] >= least
    if form == "1.37.0":
        ask = lambda C, birth: predict(C, batches(C), as_th(OLD[kind]), form, birth)
        th = None
    elif teachers == "final":  # What was kept: "middle", learned on everyone.
        return kind, job[1], {}, fit([c for c in wrong if span[c["who"]] >= 15], form).tolist()
    else:
        folds = []
        for k in range(5):
            out = set(ids[k::5])
            known = [c for c in wrong if c["who"] not in out and teaches(c["who"])]
            th = fit(known, form, span if teachers == "half" else None)
            folds.append(([i for i, c in enumerate(C) if c["who"] in out], th))

        def ask(C, birth):
            p = np.zeros((len(C), len(YEARS)))
            for at, th in folds:
                H = [C[i] for i in at]
                p[at] = predict(H, batches(H), th, form, birth)
            return p

    lines = {}
    for name, data, birth in (("birth known", C, True), ("not known", C, False), ("wrong dates", wrong, True)):  # fmt: skip
        p = ask(data, birth)
        for group, ok in (("long", lambda s: s >= 25), ("short", lambda s: s < 25)):
            at = [i for i, c in enumerate(C) if ok(span[c["who"]])]
            if group == "long" or name == "birth known":
                lines[f"{group}, {name}"] = table([data[i] for i in at], p[at])
    return kind, job[1], lines, None if th is None else th.tolist()


if __name__ == "__main__":
    forms = sys.argv[1:] or [
        "1.37.0",
        "refit all",
        "refit long",
        "life all",
        "life long",
        "tails long",
    ]
    with ProcessPoolExecutor(6) as ex:
        for kind, form, lines, th in ex.map(
            trial, [(k, f) for k in ("win", "mac", "arc") for f in forms]
        ):
            print(f"{kind} {form}")
            for name, line in lines.items():
                print(f"   {name:19s} {line}", flush=True)
            if th:
                v = [*np.exp(th[:3]), 1 / (1 + np.exp(-th[3])), *np.exp(th[4:])]
                print(
                    "   reach, likeness, noise, doubt", [round(float(x), 3) for x in v], flush=True
                )
