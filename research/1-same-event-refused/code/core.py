"""Measures a real core of Verso on collections."""

from place import WORK
import subprocess, json, os, hashlib, sys
from lib import *


def known_days(l, share, seed=0):
    """Photos that are already dated: a random share of the collection."""
    n = len(l["label"])
    return set(random.Random(f"{l['name']}|dated|{seed}").sample(range(n), round(n * share)))


def run_core(core, libs, conds, seeds=(0,), share=0.0):
    dst = f"{S}cores/{core}/crates/verso-core/tests/cases.rs"
    open(dst, "w").write(
        open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cases.rs")).read()
    )
    keys = [(l, c, s) for l in libs for c in conds for s in seeds]
    cases = []
    for l, c, s in keys:
        r = order(l, c, s)
        paths = [l["paths"][k] for k in np.argsort(r)]
        known = known_days(l, share, s)
        dates = [
            (
                f"{datetime.date.fromordinal(int(l['day'][k])):%Y:%m:%d} 10:00:00"
                if k in known
                else None
            )
            for k in np.argsort(r)
        ]
        cases.append(
            dict(
                index=f"{l['work']}/{'Support' if l['kind']=='mac' else 'Windows'}/verso-index.sqlite",
                album=l["work"] + "/Album",
                photos=paths,
                dates=dates,
            )
        )
    tag = hashlib.md5(json.dumps(cases).encode()).hexdigest()[:8]
    a, b = f"{S}study/cases-{core}-{tag}.json", f"{S}study/out-{core}-{tag}.json"
    json.dump(cases, open(a, "w"))
    r = subprocess.run(
        ["cargo", "test", "--release", "-q", "-p", "verso-core", "--test", "cases"],
        cwd=f"{S}cores/{core}",
        env={**os.environ, "CASES": a, "OUT": b, "CARGO_TARGET_DIR": f"{S}cores/target-{core}"},
        capture_output=True,
        text=True,
    )
    if r.returncode:
        raise SystemExit(r.stdout[-2000:] + r.stderr[-3000:])
    res = []
    for (l, c, s), o in zip(keys, json.load(open(b))):
        at = {p: k for k, p in enumerate(l["paths"])}
        res.append((l, c, s, [[at[p] for p in g] for g in o["groups"]], o["ms"]))
    return res
