from facelib import *

for p in sys.argv[1:]:
    for k in ("mac", "win"):
        L = people(p, k)
        print(
            "\n",
            p,
            k,
            len(L["people"]),
            "people",
            sum(len(q["photos"]) for q in L["people"]),
            "photos kept",
            L["lost"],
        )
        if not L["people"]:
            continue
        for name, a in (
            ("10 dated", {}),
            ("5 dated", dict(dated=5)),
            ("all dated", dict(dated=0)),
            ("10 dated, birth known", dict(birth=True)),
        ):
            for w in (True, False):
                cs = cases(L, with_faces=w, **a)
                show(name + ("" if w else ", without faces"), measure(cs, ask(L, cs)))
