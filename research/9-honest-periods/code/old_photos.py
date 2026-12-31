"""The photos that 1.37.0 could never date: taken more than 10 years before every dated photo of the library.

python3 old_photos.py       On opened people, with the settings of 1.37.0 and the new first year, which was dropped after this. It decides nothing."""

import core
from core import *

if __name__ == "__main__":
    for system in ("win", "mac", "arc"):
        for birth in (True, False):
            for name, version in (("1.37.0", "v137"), ("new first year", "next")):
                right = said = total = 0
                who = set()
                for part in ("training", "validation", "exam", "nine"):
                    away = part == "nine" and system == "mac"
                    core.STUDY9 = STUDY9 + ("mac-arcface/" if away else "")
                    L = library(part, system, version)
                    cases = [c for c in cases_of(L, part, birth) if c["age"] >= 18]
                    cases = [
                        c
                        for c in cases
                        if c["year"] < min(p["year"] for p in c["photos"] if p["year"]) - 10
                    ]
                    if not cases:
                        continue
                    x = Answers(cases, ask(version, L, cases, {}))
                    right, said, total = (
                        right + x.right.sum(),
                        said + x.said.sum(),
                        total + len(cases),
                    )
                    who |= set(x.who)
                print(f"{system}, birth {'known' if birth else 'not known'}, {name}: {total} questions, {len(who)} people, right {right}, wrong {said - right}, silent {total - said}", flush=True)  # fmt: skip
