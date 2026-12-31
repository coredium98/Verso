"""The Mac again, read with ArcFace as the protocol asks. See amendment 10. The frozen files are used as they are."""

import core
import exam
from core import *

if __name__ == "__main__":
    core.STUDY9 = STUDY9 + "mac-arcface/"
    if subprocess.run(["shasum", "-a", "256", "-c", "--quiet", STUDY9 + "FROZEN"]).returncode:
        sys.exit("Something changed since it was frozen.")
    index = core.STUDY9 + "exam/work/nine/Support/verso-index.sqlite"
    models = (
        sqlite3.connect(index)
        .execute("select model, count(*) from photos group by model")
        .fetchall()
    )
    print(models, flush=True)
    if [m for m, _ in models] != ["arcface-r100-ane"]:
        sys.exit("Not read by ArcFace.")
    if os.path.exists(core.STUDY9 + "exam-opened"):
        sys.exit("Already opened.")
    open(core.STUDY9 + "exam-opened", "w").close()
    for birth in (True, False):
        cases, a, b = run("nine", "mac", {}, birth=birth)
        if birth:
            exam.decide("mac", cases, a, b)
            for name, x in (("1.37.0", a), ("new", b)):
                kinds = Counter(c[0] for i in np.flatnonzero(x.short) for c in x.clues[i])
                print(
                    f"   {name}, clues of the {x.short.sum()} answers under 10 years: {dict(kinds)}"
                )
