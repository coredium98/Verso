"""What 1.37.1 really contains: the settings of 1.37.0 and the new first year. Measured after the exam, on opened people.

python3 shipped.py <mac|win|arc>       The copy `next` must hold the final code. It decides nothing."""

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
