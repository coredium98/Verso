"""The two questions of section 5, with the rules of entries 12 and 13.

python3 decide.py fit                         learns on all of training: model-siglip.npz, model-vision.npz
python3 decide.py power <mac|win>             chooses how much the age counts beside the other clues, on training
python3 decide.py alone <part>                no dated photo of the person
python3 decide.py with <part> <mac|win>       up to 10 dated photos of the person, with the real core
<part> is training, validation or exam."""

import hashlib
import json
import os
import subprocess
import sys

import numpy as np

import facelib
from age import *
from last import load, run
from learn import HOME, flat
from margins import HELD, RANGES, interval, set_margins, smallest, tables

SYSTEMS = dict(win="siglip", mac="vision")
POWERS = (0.25, 0.5, 0.75, 1.0)
LONGEST, NOW = 40, 2026
facelib.R = HOME + "core/"


def range_of(guess):
    return np.array([next(k for k, (_, l, h) in enumerate(RANGES) if l <= g < h) for g in guess])


def fit():
    for model in SYSTEMS.values():
        about, own, far, ranges = load(model)
        age = about["age"]
        m = Age(0.01).fit(np.concatenate([own, far]), np.concatenate([labels(np.maximum(age - 1, 0), age), labels(*ranges.T)]), np.r_[np.full(len(own), 40.0), np.ones(len(far))])  # fmt: skip
        p = np.load(f"{HOME}last-{model}-1-print.npy")
        right, _ = tables(p, age)
        held = HELD[set_margins(right, about["who"], range_of(middle(p)))]
        np.savez(
            f"{HOME}model-{model}.npz",
            middle=m.middle.astype(np.float32),
            spread=m.spread,
            w=m.w.astype(np.float32),
            b=m.b.astype(np.float32),
            held=held,
        )
        print(
            "FINISHED", model, os.path.getsize(f"{HOME}model-{model}.npz") // 1000, "KB, held", held
        )


def estimate(model, x):
    z, m = np.load(f"{HOME}model-{model}.npz"), Age()
    m.middle, m.spread, m.w, m.b = z["middle"], float(z["spread"]), z["w"], z["b"]
    return m.likelihood(x.astype(np.float64))


def faces(part, model):
    """What is known about each face of a part, and how likely each age is."""
    if part == "training":
        return load(model)[0], np.load(f"{HOME}last-{model}-1-print.npy")
    out = []
    for name in ("people-frozen", "children"):
        tag = f"{name}-{part}"
        if os.path.exists(f"{HOME}cut/{tag}.npz"):
            z = np.load(f"{HOME}cut/{tag}.npz")
            x = (
                z["siglip_near"]
                if model == "siglip"
                else flat(f"{HOME}cut/{tag}.vision", len(z["year"]))
            )
            who = np.array([f"{name}|{w}" for w in z["who"]])
            out.append(
                (
                    dict(
                        age=z["year"] - z["birth"],
                        year=z["year"],
                        birth=z["birth"],
                        who=who,
                        gray=z["gray"],
                        title=z["title"],
                        source=np.array([name] * len(who)),
                        kind=z["kind"],
                    ),
                    x,
                )
            )
    about = {k: np.concatenate([a[k] for a, _ in out]) for k in out[0][0]}
    return about, estimate(model, np.concatenate([x for _, x in out]))


def ranges_of_ages(p, held):
    """The lowest and the highest age, or nothing when it takes more than 40 years."""
    place, out = range_of(middle(p)), np.zeros((len(p), 2), int)
    for k in range(len(RANGES)):
        if (place == k).any():
            out[place == k] = shortest(p[place == k], held[k])
    return out, out[:, 1] - out[:, 0] + 2 <= LONGEST


def share(who, ok):
    a, b, c = interval(who, ok.astype(float), np.ones(len(who)))
    return f"{100*a:.0f} % ({100*b:.0f} to {100*c:.0f})"


def alone(part):
    for system, model in SYSTEMS.items():
        about, p = faces(part, model)
        r, said = ranges_of_ages(p, np.load(f"{HOME}model-{model}.npz")["held"])
        age, who, year = about["age"], about["who"], about["year"]
        birth = year - age
        first, last = birth + r[:, 0], np.minimum(birth + r[:, 1] + 1, NOW)
        right, years = (first <= year) & (year <= last), last - first + 1
        guess = np.minimum(middle(p) + 0.5, NOW - birth)
        old, grown = year < 1980, age >= 18
        print(f"{system}, {part}: no dated photo of the person")
        lines = [
            ("18 and older", grown),
            ("under 18", ~grown),
            ("   under 13", age < 13),
            ("   13 to 17", (age >= 13) & (age < 18)),
            ("everyone", age >= 0),
        ]
        lines += [
            (f"   {l} to {h - 1}", (age >= l) & (age < h))
            for l, h in ((18, 35), (35, 60), (60, 101))
        ]
        lines += [
            ("18+, black and white", grown & about["gray"]),
            ("18+, color", grown & ~about["gray"]),
            ("18+, before 1980", grown & old),
            ("18+, 1980 and later", grown & ~old),
        ]
        lines += [
            ("18 to 39, before 1990", grown & (age < 40) & (year < 1990)),
            ("18 to 39, 1990 and later", grown & (age < 40) & (year >= 1990)),
        ]
        for name, m in lines:
            q = m & said
            if q.any():
                print(
                    f"   {name:25s} {m.sum():4d} photos, {len(set(who[m])):3d} people | answers {100*q.sum()/m.sum():3.0f} % | right {share(who[q], right[q]):20s} | length {np.median(years[q]):3.0f} | middle age off by {np.median(np.abs(guess - age)[m]):4.1f}, shift {np.median((guess - age)[m]):+.1f}"
                )
        np.savez(f"{HOME}alone-{part}-{system}.npz", first=first, last=last, said=said, **about)


def years_of(birth, q, power):
    """The likelihood of each year from the birth, relative to a year taken by chance."""
    q = np.maximum(q, 1e-6)
    y = np.r_[q[0], (q[1:] + q[:-1]) / 2, q[-1]][: NOW - birth + 1] ** power
    return [int(birth), [float(v) for v in y / y.max()]]


def libraries(part, system, powers):
    """The libraries of study 2 with the births, and the ages that we know."""
    L = facelib.people(part, "win" if system == "win" else "mac")
    files = [l.strip() for l in open(f"{facelib.R}work/{part}/files.txt")]
    listed = json.load(open(f"{HOME}core/{part}.json"))
    about, p = faces(part, SYSTEMS[system])
    known = {}
    for i in range(len(p)):
        who = about["who"][i].split("|")[-1]
        known.setdefault((who, int(about["year"][i])), []).append(i)
    title_at = (
        {(about["who"][i].split("|")[-1], about["title"][i]): i for i in range(len(p))}
        if "title" in about
        else {}
    )
    cases = []
    for seed in (0, 1, 2):
        for c in facelib.cases(L, birth=True, seed=seed):
            d = listed[files[int(os.path.basename(c["target"])[:5]) - 1]]
            # Training only knows the year of the photo: when two photos share it, none is used.
            same = known.get((d["who"], d["year"]), [])
            i = (
                title_at.get((d["who"], d["title"]))
                if title_at
                else (same[0] if len(same) == 1 else None)
            )
            c["age"] = d["year"] - d["birth"]
            c["read"] = i is not None
            c["ages"] = [years_of(d["birth"], p[i], w) if i is not None else None for w in powers]
            cases.append(c)
    print(
        f"{system}, {part}: {len(L['people'])} people, {len(cases) // 3} photos, left out {L['lost']}, age read on {100*np.mean([c['read'] for c in cases]):.0f} %"
    )
    return L, cases


def ask(L, cases):
    tag = hashlib.md5((L["index"] + json.dumps(cases)).encode()).hexdigest()[:10]
    a, b = f"{HOME}core/cases-{tag}.json", f"{HOME}core/out-{tag}.json"
    json.dump(dict(index=L["index"], album=L["album"], cases=cases), open(a, "w"))
    copy = os.environ["CORE_WITH_AGE"]
    r = subprocess.run(
        ["cargo", "test", "--release", "-q", "-p", "verso-core", "--test", "dating_with_age"],
        cwd=copy,
        env={**os.environ, "CASES": a, "OUT": b},
        capture_output=True,
        text=True,
    )
    if r.returncode:
        raise SystemExit(r.stdout[-1500:] + r.stderr[-3000:])
    return list(zip(*json.load(open(b))))


def compared(cases, today, new):
    """Today and with the age, side by side."""
    a, b = facelib.measure(cases, today), facelib.measure(cases, new)
    who = np.array([c["person"] for c in cases])
    said = np.array([[x["answer"], y["answer"]] for x, y in zip(a, b)], bool)
    get = lambda m, k: np.array([x.get(k, 0) for x in m], float)
    both = said.all(1)
    gap = get(b, "length") - get(a, "length")
    score = get(b, "score") - get(a, "score")
    line = lambda m, s: (
        f"answers {100*s.mean():3.0f} %, right {100*get(m, 'right')[s].mean():3.0f} %, length {np.median(get(m, 'length')[s]):3.0f}, score {get(m, 'score').mean():.1f}"
        if s.any()
        else "no answer"
    )
    f = lambda v, k: "{:+.1f} ({:+.1f} to {:+.1f})".format(*interval(who, v, k.astype(float)))
    text = f"today: {line(a, said[:, 0])}\n      age:   {line(b, said[:, 1])}\n      length, both answer: {f(gap, both) if both.any() else '-'} | score: {f(score, np.ones(len(who)))}"
    r = [get(m, "right")[s].mean() if s.any() else 0 for m, s in ((a, said[:, 0]), (b, said[:, 1]))]
    text += f" | right, both answer: {f(100*(get(b, 'right') - get(a, 'right')), both) if both.any() else '-'} points"
    return text, r, get(b, "score").mean()


def power(system):
    L, cases = libraries("training", system, POWERS)
    cases = [c for c in cases if c["read"] and c["age"] >= 18]
    today, *new = ask(L, cases)
    best = []
    for w, n in zip(POWERS, new):
        text, (before, after), score = compared(cases, today, n)
        print(f"   power {w}: {text}")
        best.append((after < before, score if after >= before else w, w))
    chosen = min(best)[2]
    json.dump(chosen, open(f"{HOME}power-{system}.json", "w"))
    print("   CHOSEN", chosen)


def with_dated(part, system):
    L, cases = libraries(part, system, (json.load(open(f"{HOME}power-{system}.json")),))
    today, new = ask(L, cases)
    json.dump(
        [
            dict(person=c["person"], year=c["year"], age=c["age"], read=c["read"], today=a, new=b)
            for c, a, b in zip(cases, today, new)
        ],
        open(f"{HOME}with-{part}-{system}.json", "w"),
    )
    for name, ok in (
        ("18 and older", lambda c: c["age"] >= 18),
        ("under 18", lambda c: c["age"] < 18),
        ("everyone", lambda c: True),
        ("18+, age read", lambda c: c["age"] >= 18 and c["read"]),
        ("18+, before 1980", lambda c: c["age"] >= 18 and c["year"] < 1980),
        ("18+, 1980 and later", lambda c: c["age"] >= 18 and c["year"] >= 1980),
    ):
        k = [i for i, c in enumerate(cases) if ok(c)]
        if k:
            text = compared([cases[i] for i in k], [today[i] for i in k], [new[i] for i in k])[0]
            print(f"   {name} ({len(k) // 3} photos)\n      {text}")


if __name__ == "__main__":
    dict(fit=fit, power=power, alone=alone, **{"with": with_dated})[sys.argv[1]](*sys.argv[2:])
