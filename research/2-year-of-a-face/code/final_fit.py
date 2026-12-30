import model
from model import *
from wrong import spoil

base = period


def job6(kind):
    L = people("train", kind)
    C = setup(L)
    ids = [q["id"] for q in L["people"]]
    CF = spoil(C, 0.05, 9)
    R = []
    for k in range(5):
        out = ids[k::5]
        th = fit(L, CF, [i for i in ids if i not in out], "gp")
        R += [(c, gp(c, th)) for c in C if c["person"] in out]
    th = fit(L, CF, ids, "gp")
    V = setup(people("validation", kind))
    return kind, [float(x) for x in th], R, [(c, gp(c, th)) for c in V]


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor

    out = {}
    with ProcessPoolExecutor(2) as ex:
        for kind, th, T, V in ex.map(job6, ("mac", "win")):
            a = np.exp(th[:3])
            out[kind] = th
            print(
                kind,
                "reach %.4f likeness %.4f noise %.4f doubt %.4f" % (*a, 1 / (1 + np.exp(-th[3]))),
            )
            for conf in (0.75, 0.8, 0.85):
                model.period = lambda p, lo: base(p, lo, conf, 40)
                for part, HP in (("train", T), ("valid", V)):
                    show(f"{kind} {part} conf {conf}", model.rate(*zip(*HP)))
    json.dump(out, open("fits-final.json", "w"))
