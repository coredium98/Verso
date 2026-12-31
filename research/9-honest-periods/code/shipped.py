"""The settings of 1.37.0 with the new first year, which was dropped after this. Measured after the exam, on opened people.

python3 shipped.py <mac|win|arc>       The copy `next` must hold that code. It decides nothing."""

import core
from core import *

if __name__ == "__main__":
    system = sys.argv[1]
    for part in ("training", "nine"):
        if part == "nine" and system == "mac":
            core.STUDY9 = STUDY9 + "mac-arcface/"
        for birth in (True, False):
            print(f"{part}: ", end="")
            run(part, system, {}, birth=birth, details=birth)
