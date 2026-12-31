"""Where the possible years start when no birth is known: a fixed number of years before the oldest date, or a slow fade.

python3 first_year.py       Needs the copy of the core that reads BEFORE, USUAL and FADE from outside."""

import importlib.util
import pickle
from concurrent.futures import ThreadPoolExecutor as Threads

from core import *

TRIALS = {
    "10 years before (1.37.0)": dict(BEFORE=10),
    "15 years": dict(BEFORE=15),
    "20 years": dict(BEFORE=20),
    "30 years": dict(BEFORE=30),
    "60, half as likely every 5 after 10": dict(BEFORE=60, FADE=5),
    "60, half as likely every 10 after 10": dict(BEFORE=60, FADE=10),
    "60, half as likely every 5 after 0": dict(BEFORE=60, FADE=5, USUAL=0),
    "60, half as likely every 10 after 0": dict(BEFORE=60, FADE=10, USUAL=0),
}


def text(asked):
    """`asked`: true year, period or nothing, oldest dated year, years that the answer could have."""
    year, first, last, oldest, whole = (np.array(v, float) for v in zip(*[(y, *(f or (0, 0))[:2], o, w) for y, f, o, w in asked]))  # fmt: skip
    said, right = first > 0, (first <= year) & (year <= last)
    score = np.where(
        said, last - first + 1 + 10 * np.maximum(0, np.maximum(first - year, year - last)), whole
    )
    old = year < oldest - 10
    show = (
        lambda m: f"right {100 * right[m & said].mean():5.1f} answers {100 * said[m].mean():5.1f} length {np.median((last - first + 1)[m & said]):3.0f} score {score[m].mean():5.1f}"
    )
    return f"{show(year > 0)} | {old.sum()} photos more than 10 years older than every date: {show(old) if (old & said).any() else '-'}"


def people(system, knobs):
    out = []
    for part in ("training", "validation", "exam"):
        L = library(part, system, "next")
        cases = [c for c in cases_of(L, part, False) if c["age"] >= 18]
        for c, f in zip(cases, ask("next", L, cases, knobs)):
            p = f["period"]
            out.append((c["year"], (p["earliestYear"], p["latestYear"]) if p else None, min(x["year"] for x in c["photos"] if x["year"]), c["whole"]))  # fmt: skip
    return text(out)


spec = importlib.util.spec_from_file_location(
    "six", os.environ["R"] + "/6-date-from-the-event/code/measure.py"
)
six = importlib.util.module_from_spec(spec)
spec.loader.exec_module(six)
libraries = [
    l for f in ("g81.pkl", "exam.pkl") for l in pickle.load(open(f"{WORK}study2/{f}", "rb"))
]


def photographers(life, knobs):
    cases = [c for c in six.cases_of(libraries, "mac", life) if os.path.exists(c["index"])]
    cases = [
        c | dict(index=f"{STUDY9}events/{c['index'].split('/')[-3]}-Support.sqlite") for c in cases
    ]
    out = []
    answers = six.ask("next", cases, {"keep": 1, "BUILD": "range"} | knobs)
    for c, periods in zip(cases, answers):
        oldest = min(y for y, q in zip(c["years"], c["photos"]) if q["date"])
        span = max(c["years"]) - min(c["years"]) + 1
        out += [
            (y, f, oldest, span)
            for y, f, q in zip(c["years"], periods, c["photos"])
            if q["date"] is None
        ]
    m = np.nanmean(np.array(list(six.score(cases, answers).values()), float), 0)
    return f"useful {m[0]:.1f} wrong {m[1]:.1f} | " + text(out)


def one(trial):
    name, knobs = trial
    knobs = {k: str(v) for k, v in knobs.items()}
    return "\n".join([name, f"   people, Windows       {people('win', knobs)}", f"   people, Mac           {people('mac', knobs)}", f"   events, true years    {photographers(False, knobs)}", f"   events, a whole life  {photographers(True, knobs)}"])  # fmt: skip


if __name__ == "__main__":
    with Threads(3) as pool:
        for lines in pool.map(one, TRIALS.items()):
            print(lines, flush=True)
