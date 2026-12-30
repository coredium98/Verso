"""Some dated photos carry the date of their scan (2019). Which calculation survives?"""

import model
from model import *

base = period


def spoil(C, share, seed=5):
    r = np.random.default_rng(seed)
    out = []
    for c in C:
        y = c["y"].copy()
        y[r.random(len(y)) < share] = 2019
        out.append({**c, "y": y})
    return out


def gp_safe(z, least=0.0):
    def f(c, th, w=None):
        """Leaves out, one at a time, the date that disagrees the most with the other ones."""
        amp, length, noise = np.exp(th[0]), np.exp(th[1]), np.exp(th[2])
        e, y = c["e"], c["y"]
        keep = np.arange(len(y))
        most = len(y) // 3
        while most > 0 and len(keep) >= 4:
            E = e[keep]
            Y = y[keep]
            K = amp**2 * np.exp(-(1 - E @ E.T) / length) + 400 + noise**2 * np.eye(len(keep))
            I = np.linalg.inv(K)
            a = I @ (Y - np.median(Y))
            d = np.diag(I)
            s = np.abs(a) / np.sqrt(d)
            off = np.abs(a / d)
            k = int(s.argmax())
            if s[k] < z or off[k] < least:
                break
            keep = np.delete(keep, k)
            most -= 1
        return gp({**c, "e": e[keep], "y": y[keep]}, th)

    return f


def job5(a):
    kind, name, z, share, fitshare = a
    L = people("train", kind)
    C = setup(L)
    ids = [q["id"] for q in L["people"]]
    form = "votes" if name == "votes" else "gp"
    f = KINDS[form][0]
    F = []
    HP = []
    g = f if name in ("votes", "gp") else gp_safe(z)
    if name == "gp safe":
        KINDS["x"] = (g, KINDS["gp"][1], None)
    key = "x" if name == "gp safe" else form
    CF = spoil(C, fitshare, 9)
    for k in range(5):
        out = ids[k::5]
        th = fit(L, CF, [i for i in ids if i not in out], key)
        HP += [(c, g(c, th)) for c in spoil(C, share) if c["person"] in out]
    th = fit(L, CF, ids, key)
    V = setup(people("validation", kind))
    return a, [round(float(x), 3) for x in th], HP, [(c, g(c, th)) for c in spoil(V, share)]


if __name__ == "__main__":
    from concurrent.futures import ProcessPoolExecutor

    model.period = lambda p, lo: base(p, lo, 0.85, 40)
    J = [
        ("mac", n, z, s, fs)
        for fs in (0, 0.05)
        for n, z in (("votes", 0), ("gp", 0), ("gp safe", 2.5), ("gp safe", 3))
        for s in (0, 0.05, 0.15)
    ]
    with ProcessPoolExecutor(5) as ex:
        for a, th, T, V in ex.map(job5, J):
            for part, HP in (("train", T), ("valid", V)):
                show(f'{part} {a[1]} {a[2] or ""} bad {a[3]} fit {a[4]}', model.rate(*zip(*HP)))
