"""Asks the real Verso: 1.37.0 (`v137`) and the new version (`next`), on the same photos.

python3 core.py <training|nine> <mac|win|arc>      `nine` is the exam of this study

`honest_cases.rs` must be built in both copies. On training, only people seen during 25 years or more are asked."""

import glob
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import numpy as np

import facelib
from place import WORK

NOW, TARGETS = 2026, dict(v137="target-age", next="target-next")
STUDY9 = WORK + "study9/"
INDEX = dict(mac="Support", win="Windows", arc="Windows-arcface")


def library(part, system, core):
    """The people of a part. When the photos were already read, only the name of the model changes."""
    if part == "nine":
        name = {"mac": "", "win": f"win-{core}/", "arc": f"arc-{core}/"}[system]
        facelib.R = STUDY9 + "exam/" + name
    else:
        facelib.R = WORK + ("study9/arc/" if system == "arc" else "study8/core/")
    L = facelib.people(part, "mac" if system == "mac" else "win")
    if system == "mac":
        return L
    if part == "nine":
        return L | dict(album=f"{STUDY9}exam/work/nine/Album")
    old, new = ("-2", "-1") if core == "v137" else ("-1", "-2")
    copy = f"{STUDY9}{part}-{system}-{core}.sqlite"
    if not os.path.exists(copy):
        shutil.copyfile(os.path.realpath(L["index"]), copy)
        db = sqlite3.connect(copy)
        sql = "update photos set model = replace(model, ?, ?) where model like 'yunet-%'"
        db.execute(sql, (old, new))
        db.commit()
    return L | dict(index=copy, album=f"{WORK}study8/core/work/{part}/Album")


def ask(core, L, cases, knobs):
    tag = hashlib.md5((core + L["index"] + json.dumps([cases, knobs])).encode()).hexdigest()[:10]
    a, b = f"{STUDY9}cases-{tag}.json", f"{STUDY9}out-{tag}.json"
    json.dump(dict(index=L["index"], album=L["album"], cases=cases), open(a, "w"))
    built = [f for f in glob.glob(f"{WORK}cores/{TARGETS[core]}/release/deps/honest_cases-*") if "." not in os.path.basename(f)]  # fmt: skip
    r = subprocess.run([max(built, key=os.path.getmtime)], env={**os.environ, **knobs, "CASES": a, "OUT": b}, capture_output=True, text=True)  # fmt: skip
    if r.returncode:
        raise SystemExit(r.stdout[-1500:] + r.stderr[-3000:])
    os.remove(a)
    return json.load(open(b))


def interval(who, value, weight):
    """A weighted mean, with the interval of 2,000 draws of the people."""
    names, at = np.unique(who, return_inverse=True)
    top, low = np.bincount(at, value * weight, len(names)), np.bincount(at, weight, len(names))
    pick = np.random.default_rng(0).integers(0, len(names), (2000, len(names)))
    drawn = top[pick].sum(1) / np.maximum(low[pick].sum(1), 1e-9)
    return top.sum() / max(low.sum(), 1e-9), *np.percentile(drawn, (2.5, 97.5))


class Answers:
    def __init__(self, cases, found):
        self.who = np.array([c["who"] for c in cases])
        year = np.array([c["year"] for c in cases])
        period = [f["period"] for f in found]
        self.said = np.array([p is not None for p in period])
        first = np.array([p["earliestYear"] if p else 0 for p in period])
        last = np.array([p["latestYear"] if p else 0 for p in period])
        self.right = self.said & (first <= year) & (year <= last)
        self.length = np.where(self.said, last - first + 1, 0)
        whole = np.array([c["whole"] for c in cases])
        self.score = np.where(self.said, self.length + 10 * np.maximum(0, np.maximum(first - year, year - last)), whole)  # fmt: skip
        self.short = self.said & (self.length < 10)
        self.clues = [f["clues"] for f in found]

    def line(self, m):
        s, share = self.said & m, lambda v: "{:.1f} % ({:.0f} to {:.0f})".format(
            *(100 * x for x in v)
        )
        short = self.short & m
        text = f"answers {100 * s.sum() / m.sum():5.1f} % | right {share(interval(self.who, self.right, s.astype(float))):22s} | length {np.median(self.length[s]) if s.any() else 0:3.0f} | score {self.score[m].mean():5.1f}"
        return text + f" | under 10 years: {short.sum()} ({100 * short.sum() / max(s.sum(), 1):.1f} %), {100 * self.right[short].mean() if short.any() else 0:.0f} % right"  # fmt: skip


def cases_of(L, part, birth):
    out = []
    for seed in (0, 1, 2):
        for c in facelib.cases(L, seed=seed, birth=True):
            born = c["births"][f"person {c['person']}"]
            own = [
                p["year"] for p in c["photos"] if p["year"] and p["name"] == f"Person {c['person']}"
            ]
            out.append(c | dict(who=f"{part}-{c['person']}", age=c["year"] - born, whole=NOW - born + 1, away=abs(c["year"] - float(np.median(own))), births=c["births"] if birth else {}))  # fmt: skip
    return out


def compared(cases, old, new, details=True):
    a, b = Answers(cases, old), Answers(cases, new)
    age, away = np.array([c["age"] for c in cases]), np.array([c["away"] for c in cases])
    grown = age >= 18
    lines = [("adults", grown)]
    if details:
        lines += [("  under 8 years from the middle", grown & (away < 8)), ("  8 to 14", grown & (away >= 8) & (away < 15)), ("  15 or more", grown & (away >= 15)), ("under 18", ~grown)]  # fmt: skip
    for name, m in lines:
        if m.any():
            print(f"   {name} ({m.sum() // 3} photos, {len(set(a.who[m]))} people)\n      1.37.0  {a.line(m)}\n      new     {b.line(m)}")  # fmt: skip
    say = lambda v, unit="": "{:+.1f} ({:+.1f} to {:+.1f})".format(*v) + unit
    gap = lambda x, y, m: interval(a.who, y.astype(float) - x, m.astype(float))
    far = grown & (away >= 15)
    print(f"   score {say(gap(a.score, b.score, grown))} | right answers, 15 years or more from the middle {say([100 * v for v in gap(a.right, b.right, far)], ' points')}")  # fmt: skip
    return a, b


def run(part, system, knobs, birth=True, details=True, cores=("v137", "next")):
    found = {}
    for core in cores:
        cases, answers = [], []
        for piece in ("training", "validation", "exam") if part == "training" else (part,):
            L = library(piece, system, core)
            more = cases_of(L, piece, birth)
            if part == "training":
                span = {q["id"]: max(p["year"] for p in q["photos"]) - min(p["year"] for p in q["photos"]) for q in L["people"]}  # fmt: skip
                more = [c for c in more if span[c["person"]] >= 25]
            answers += ask(core, L, more, knobs if core == "next" else {})
            cases += more
        found[core] = answers
    print(f"{system}, birth {'known' if birth else 'not known'}, {knobs or 'usual settings'}")
    a, b = compared(cases, found[cores[0]], found[cores[1]], details)
    return cases, a, b


if __name__ == "__main__":
    part, system = sys.argv[1:]
    if part == "nine":
        sys.exit("The exam is opened by exam.py.")
    run(part, system, {}, birth=False, details=False)
    cases, a, b = run(part, system, {})
    for name, x in (("1.37.0", a), ("new", b)):
        kinds = Counter(c[0] for i in np.flatnonzero(x.short) for c in x.clues[i])
        print(f"   {name}, clues of the {x.short.sum()} answers under 10 years: {dict(kinds)}")
