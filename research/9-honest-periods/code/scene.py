"""How much to trust "same scene". python3 scene.py people <mac|win>, or: python3 scene.py events <mac|windows> [last]

People: portraits, where another day looks like the same scene. Events: photographers of study 6, with real events."""

import importlib.util
import pickle
import sys

from core import *

# The trials need the copy of the core that reads its settings from outside. The last check does not.
TUNING = sys.argv[3:] != ["last"]
FACE = dict(REACH="24.4", LIKENESS="3.2", NOISE="0.6", DOUBT="0.087")
TRIALS = [{}, dict(SCENE_DOUBT=0.15), dict(SCENE_DOUBT=0.2), dict(SCENE_DOUBT=0.3), dict(SCENE_DOUBT=0.4), dict(SCENE_SPREAD=3), dict(SCENE_SPREAD=3.5), dict(SCENE_SPREAD=3, SCENE_DOUBT=0.2), dict(SCENE_SPREAD=3, SCENE_DOUBT=0.3), dict(SCENE_FEW=0.97, SCENE_SPREAD=99)]  # fmt: skip


def people(system):
    facelib.R = WORK + "study8/core/"
    parts = []
    for part in ("training", "validation", "exam"):
        L = library(part, system, "next")
        cases = [c for c in cases_of(L, part, True) if c["age"] >= 18]
        parts.append((L, cases))
    cases = [c for _, more in parts for c in more]
    ones = np.array([not c["who"].startswith("training") for c in cases])

    def one(knobs):
        env = {k: str(v) for k, v in (FACE | knobs).items()}
        return Answers(cases, [f for L, more in parts for f in ask("next", L, more, env)])

    for knobs in TRIALS:
        x = one(knobs)
        print(f"{system} {knobs}\n   study 7, real events: {x.line(~ones)}\n   study 8, one a year:  {x.line(ones)}", flush=True)  # fmt: skip


def readable(index):
    """The photos of study 6 were read by an unfinished version, whose table of settings had other columns."""
    copy = f"{STUDY9}events/{index.split('/')[-3]}-{index.split('/')[-2]}.sqlite"
    if not os.path.exists(copy):
        os.makedirs(os.path.dirname(copy), exist_ok=True)
        shutil.copyfile(index, copy)
        db = sqlite3.connect(copy)
        db.execute("drop table if exists settings")
        new = sqlite3.connect(WORK + "study8/core/work/training/Support/verso-index.sqlite")
        db.execute(
            new.execute("select sql from sqlite_master where name = 'settings'").fetchone()[0]
        )
        db.commit()
    return copy


def events(system):
    spec = importlib.util.spec_from_file_location(
        "six", os.environ["R"] + "/6-date-from-the-event/code/measure.py"
    )
    six = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(six)
    libraries = [
        l for f in ("g81.pkl", "exam.pkl") for l in pickle.load(open(f"{WORK}study2/{f}", "rb"))
    ]
    for life in (True, False):
        cases = [c for c in six.cases_of(libraries, system, life) if os.path.exists(c["index"])]
        cases = [c | dict(index=readable(c["index"])) for c in cases]
        trials = (
            [("next", k) for k in TRIALS]
            if TUNING
            else [("v137", dict(BUILD="shipped")), ("next", dict(BUILD="shipped"))]
        )
        for core, knobs in trials:
            answers = six.ask(core, cases, {"keep": 1} | knobs)
            found, scores = six.score(cases, answers), {}
            for c, periods in zip(cases, answers):
                span = max(c["years"]) - min(c["years"]) + 1
                asked = [
                    (y, f) for y, f, q in zip(c["years"], periods, c["photos"]) if q["date"] is None
                ]
                worth = [
                    f[1] - f[0] + 1 + 10 * max(0, f[0] - y, y - f[1]) if f else span
                    for y, f in asked
                ]
                scores.setdefault(c["who"], []).append(np.mean(worth))
            m = np.nanmean(np.array([found[k] for k in sorted(found)], float), 0)
            print(f"{system}, {'a whole life' if life else 'true years'}, {len(cases) // 4} photographers {core} {knobs}: useful {m[0]:.1f} wrong {m[1]:.1f} answered {m[2]:.1f} years {m[3]:.1f} score {np.mean([np.mean(v) for v in scores.values()]):.1f}", flush=True)  # fmt: skip


dict(people=people, events=events)[sys.argv[1]](sys.argv[2])
