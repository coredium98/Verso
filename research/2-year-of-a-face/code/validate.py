"""Fits on all training people, then looks at validation people. Test people are never opened here."""

import model
from model import *

base = period


def job3(a):
    kind, name = a
    L = people("train", kind)
    C = setup(L)
    ids = [q["id"] for q in L["people"]]
    f, _, lam = KINDS[name]
    th = fit(L, C, ids, name)
    V = people("validation", kind)
    VC = setup(V)
    return kind, name, [round(float(x), 3) for x in th], [(c, f(c, th)) for c in VC]


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor

    fits = {}
    with ProcessPoolExecutor(4) as ex:
        for kind, name, th, HP in ex.map(
            job3, [(k, n) for k in ("mac", "win") for n in ("votes", "gp")]
        ):
            fits[f"{kind} {name}"] = th
            ll = np.mean(
                [
                    -np.log(p[c["year"] - c["lo"]]) if 0 <= c["year"] - c["lo"] < len(p) else 9.0
                    for c, p in HP
                ]
            )
            print("\n", kind, name, th, "loss %.2f" % ll)
            for longest in (20, 30, 40):
                for conf in (0.7, 0.8, 0.85):
                    model.period = lambda p, lo, c=conf, l=longest: base(p, lo, c, l)
                    show(f"{kind} {name} max {longest} conf {conf}", model.rate(*zip(*HP)))
    json.dump(fits, open("fits.json", "w"))
