"""The real core: Verso 1.32.1 (old) against the new calculation (dev)."""

from facelib import *
from baseline import diff


def make(L, seed=0, bad=0, **a):
    cs = cases(L, seed=seed, **a)
    r = random.Random(f"wrong|{seed}")
    for c in cs:
        for x in c["photos"]:
            if bad and x["year"] and r.random() < bad:
                x["year"] = 2019  # the date of a scan
    return cs


def run(
    part,
    confs=(
        ("10 dated", {}),
        ("5 dated", dict(dated=5)),
        ("all dated", dict(dated=0)),
        ("10 dated, birth known", dict(birth=True)),
        ("10 dated, 5 % wrong", dict(bad=0.05)),
    ),
):
    out = {}
    for k in ("mac", "win"):
        L = people(part, k)
        print(
            "\n",
            part,
            k,
            len(L["people"]),
            "people",
            sum(len(q["photos"]) for q in L["people"]),
            "photos kept",
            L["lost"],
        )
        for name, a in confs:
            cs = (
                [c for s in (0, 1, 2) for c in make(L, s, **a)]
                if name != "all dated"
                else make(L, **a)
            )
            m = {c: measure(cs, ask(L, cs, c)) for c in ("old", "dev")}
            out[f"{k}|{name}"] = m
            for c in m:
                show(f"{'1.32.1' if c=='old' else 'new'} {name}", m[c])
            print("    new - 1.32.1:", diff(m["dev"], m["old"]))
    return out


if __name__ == "__main__":
    r = run(sys.argv[1])
    json.dump(r, open(f"core-{sys.argv[1]}.json", "w"))
