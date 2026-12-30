"""The year of an event, against the version before it. One folder for each photographer, with a part of the dates.

    python measure.py <core> <g81.pkl|exam.pkl> [name=value ...]

`<core>` is a copy of the repository with `event_cases.rs` in its tests. The values are the settings under trial."""

import datetime, glob, hashlib, json, os, pickle, random, subprocess, sys
import numpy as np

S = os.environ["VERSO_STUDY"] + "/"
CASES = [(order, share) for order in ("by date", "mixed") for share in (0.1, 0.3)]
INDEX = {"mac": "Support", "windows": "Windows"}


def whole_life(days):
    """The same days, in the same order, spread from 1965 to 2010."""
    first, last = min(days), max(days)
    start, length = datetime.date(1965, 1, 1), datetime.date(2010, 12, 31) - datetime.date(
        1965, 1, 1
    )
    return [start + length * ((d - first) / max(last - first, datetime.timedelta(1))) for d in days]


def cases_of(libraries, system, life):
    out = []
    for l in libraries:
        part, number = l["files"][0].split("/")[-3:-1]
        work = f"{S}study6/index/{part}-{number}"
        # The app numbered the photos in the order of their names.
        names = sorted(glob.glob(f"{S}study2/photos/{part}/{number}/*.jpg"))
        place = {os.path.basename(f): f"{k + 1:05d}.jpg" for k, f in enumerate(names)}
        days = [datetime.date.fromordinal(int(d)) for d in l["day"]]
        if life:
            days = whole_life(days)
        for order, share in CASES:
            chance = random.Random(f"{l['name']}|{order}|{share}")
            at = sorted(range(len(days)), key=lambda i: (days[i], l["files"][i]))
            if order == "mixed":
                chance.shuffle(at)
            dated = set(chance.sample(at, max(1, round(share * len(at)))))
            photos = [
                dict(
                    file=place[os.path.basename(l["files"][i])],
                    date=f"{days[i]:%Y:%m:%d} 10:00:00" if i in dated else None,
                )
                for i in at
            ]
            out.append(
                dict(
                    who=l["name"],
                    order=order,
                    share=share,
                    years=[days[i].year for i in at],
                    index=f"{work}/{INDEX[system]}/verso-index.sqlite",
                    album=f"{work}/Album",
                    photos=photos,
                )
            )
    return out


def ask(core, cases, knobs):
    tag = hashlib.md5((core + json.dumps([cases, knobs])).encode()).hexdigest()[:10]
    a, b = f"{S}study6/cases-{tag}.json", f"{S}study6/out-{tag}.json"
    if not os.path.exists(b) or not knobs.get("keep", 1):
        json.dump(cases, open(a, "w"))
        r = subprocess.run(
            "cargo test --release -q -p verso-core --test event_cases".split(),
            cwd=f"{S}cores/{core}",
            env={**os.environ, **{k: str(v) for k, v in knobs.items()}, "CASES": a, "OUT": b}
            | {"CARGO_TARGET_DIR": f"{S}cores/target-{core}"},
            capture_output=True,
            text=True,
        )
        if r.returncode:
            raise SystemExit(r.stdout[-1500:] + r.stderr[-3000:])
        os.remove(a)
    return json.load(open(b))


def score(cases, answers):
    """For each photographer and each case: useful answers, wrong answers, answers, years of a period."""
    out = {}
    for c, found in zip(cases, answers):
        asked = [(y, f) for y, f, p in zip(c["years"], found, c["photos"]) if p["date"] is None]
        given = [(y, f) for y, f in asked if f]
        right = [f[0] <= y <= f[1] for y, f in given]
        useful = sum(ok and f[1] - f[0] < 10 for ok, (_, f) in zip(right, given))
        out[c["who"], c["order"], c["share"]] = (
            100 * useful / len(asked),
            100 * (1 - np.mean(right)) if given else np.nan,
            100 * len(given) / len(asked),
            np.mean([f[1] - f[0] + 1 for _, f in given]) if given else np.nan,
        )
    return out


def line(r):
    m = np.nanmean(np.array(r, float), 0)
    return f"useful {m[0]:5.1f}  wrong {m[1]:5.1f}  answered {m[2]:5.1f}  years {m[3]:4.1f}"


def compare(before, after, draws=2000):
    people = sorted({k[0] for k in before})
    B = np.array([[before[p, o, s] for o, s in CASES] for p in people], float)
    A = np.array([[after[p, o, s] for o, s in CASES] for p in people], float)
    for k, (o, s) in enumerate(CASES):
        print(f"  {o:8s} {s:.0%} dated | before {line(B[:, k])} | after {line(A[:, k])}")
    chance = np.random.default_rng(0)
    pick = [chance.integers(0, len(people), len(people)) for _ in range(draws)]
    for k, name in ((0, "useful"), (1, "wrong")):
        mean = lambda X: np.nanmean(np.nanmean(X[:, :, k], 0))
        gain = [mean(A[i]) - mean(B[i]) for i in pick]
        print(
            f"  all four, {name}: {mean(B):.1f} -> {mean(A):.1f}, gain {mean(A) - mean(B):+.1f}"
            f" ({np.percentile(gain, 2.5):+.1f} to {np.percentile(gain, 97.5):+.1f})"
        )


if __name__ == "__main__":
    core, data, *knobs = sys.argv[1:]
    knobs = dict(k.split("=") for k in knobs)
    libraries = pickle.load(open(data, "rb"))
    systems, spans = knobs.pop("systems", "mac,windows"), knobs.pop("years", "life,true")
    for system in systems.split(","):
        for life in [span == "life" for span in spans.split(",")]:
            cases = cases_of(libraries, system, life)
            cases = [c for c in cases if os.path.exists(c["index"])]
            before, after = (
                score(cases, ask(k, cases, v)) for k, v in (("today", {}), (core, knobs))
            )
            years = "a whole life" if life else "true years"
            print(f"{system}, {years}, {len(cases) // 4} photographers", knobs or "")
            compare(before, after)
