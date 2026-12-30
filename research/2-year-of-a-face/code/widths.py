from model import *


def job2(a):
    kind, name = a
    L = people("train", kind)
    C = setup(L)
    ids = [q["id"] for q in L["people"]]
    f, _, lam = KINDS[name]
    HP = []
    for k in range(5):
        out = ids[k::5]
        tr = [i for i in ids if i not in out]
        th = fit(L, C, tr, name)
        HP += [(c, f(c, th)) for c in C if c["person"] in out]
    return kind, name, HP


if __name__ == "__main__":
    import model
    from concurrent.futures import ProcessPoolExecutor

    with ProcessPoolExecutor(4) as ex:
        for kind, name, HP in ex.map(
            job2, [(k, n) for k in ("mac", "win") for n in ("votes", "gp")]
        ):
            base = period
            for longest in (20, 25, 30, 40):
                for conf in (0.7, 0.8):
                    model.period = lambda p, lo, c=conf, l=longest: base(p, lo, c, l)
                    show(f"{kind} {name} max {longest} conf {conf}", model.rate(*zip(*HP)))
