from core import *

if __name__ == "__main__":
    for part in ("train", "validation"):
        L = people(part, "mac")
        cs = make(L)
        for f in (0, 1):
            os.environ.pop("FOLDER", None)
            if f:
                os.environ["FOLDER"] = "1"
            for c in sys.argv[1:]:
                show(
                    f"{part} {'in a mixed folder' if f else 'no folder'} {c}",
                    measure(cs, ask(L, cs, c)),
                )
