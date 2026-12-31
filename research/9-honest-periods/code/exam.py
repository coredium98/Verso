"""The exam, opened once. python3 exam.py       It applies the rule of the protocol by itself."""

import datetime

from core import *


def decide(system, cases, a, b):
    """The four conditions of section 5, on adults, with the year of birth."""
    age, away = np.array([c["age"] for c in cases]), np.array([c["away"] for c in cases])
    grown = age >= 18
    far = grown & (away >= 15)
    right = interval(b.who, b.right, (b.said & grown).astype(float))
    gain = interval(a.who, b.score.astype(float) - a.score, grown.astype(float))
    checks = {
        "at least 80 % right": right[0] >= 0.80,
        "a better score, proved": gain[2] < 0,
        "more right answers far from the middle": b.right[far].mean() > a.right[far].mean(),
        "an answer for at least 60 %": b.said[grown].mean() >= 0.60,
    }
    for name, met in checks.items():
        print(f"   {'met    ' if met else 'NOT MET'} {name}")
    print(f"   {system}: {'the new settings are published' if all(checks.values()) else 'keeps the settings of 1.37.0'}", flush=True)  # fmt: skip


if __name__ == "__main__":
    opened = STUDY9 + "exam-opened"
    if subprocess.run(["shasum", "-a", "256", "-c", "--quiet", STUDY9 + "FROZEN"]).returncode:
        sys.exit("Something changed since it was frozen.")
    if os.path.exists(opened):
        sys.exit("Already opened.")
    open(opened, "w").write(str(datetime.datetime.now()))
    for system in ("win", "mac", "arc"):
        for birth in (True, False):
            cases, a, b = run("nine", system, {}, birth=birth)
            if birth:
                if system != "arc":
                    decide(system, cases, a, b)
                for name, x in (("1.37.0", a), ("new", b)):
                    kinds = Counter(c[0] for i in np.flatnonzero(x.short) for c in x.clues[i])
                    print(
                        f"   {name}, clues of the {x.short.sum()} answers under 10 years: {dict(kinds)}"
                    )
