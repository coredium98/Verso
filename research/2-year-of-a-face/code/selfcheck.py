"""The person's own dated photos tell how wrong the calculation is for this person."""

from cap import *
from wrong import spoil


def selfcheck(q, extra=0, lift=1.0):
    def f(c, th, w=None):
        amp, length, noise, doubt = (
            np.exp(th[0]),
            np.exp(th[1]),
            np.exp(th[2]),
            1 / (1 + np.exp(-th[3])),
        )
        e, t, y = c["e"], c["t"], c["y"]
        m = y.mean()
        n2 = noise**2 + extra**2
        K = amp**2 * np.exp(-(1 - e @ e.T) / length) + 400 + n2 * np.eye(len(y))
        I = np.linalg.inv(K)
        d = np.diag(I)
        a = I @ (y - m)
        z = np.abs(a) / np.sqrt(d)
        ks = amp**2 * np.exp(-(1 - e @ t) / length) + 400
        mean = m + ks @ a
        var = amp**2 + 400 + n2 - ks @ I @ ks
        k = dict(zip((0.68, 0.8, 0.9), (1.0, 1.2816, 1.645)))[q]
        var *= max(1.0, lift * np.quantile(z, q) / k) ** 2
        ys = np.arange(c["lo"], 2027)
        p = np.exp(-0.5 * (ys - mean) ** 2 / var)
        p /= max(p.sum(), 1e-9)
        return doubt / len(ys) + (1 - doubt) * p

    return f


def mix(a, sig):
    vt = [-3, np.log(sig), -1.4]
    return lambda c, th: a * votes(c, vt) + (1 - a) * gp(c, th)


if __name__ == "__main__":
    P = json.load(open("fits-final.json"))
    th = P["mac"]
    F = {
        "fam 0": [c for s in (7, 21, 99) for c in family(s, 0)],
        "fam 5%": [c for s in (7, 21, 99) for c in family(s, 0.05)],
        "fam 5% noisy": [c for s in (7, 21, 99) for c in family(s, 0.05, noise=1.0)],
        "fam small": [
            c
            for s in range(10)
            for c in [
                dict(x, e=x["e"][:12], y=x["y"][:12]) for x in family(s, 0.05, noise=1.0)[::3]
            ]
        ],
    }
    T = setup(people("train", "mac"))
    V = setup(people("validation", "mac"))
    Va = setup(people("validation", "mac"), dated=0)
    W = setup(people("validation", "win"))
    F |= {
        "REAL train": T,
        "REAL valid": V,
        "REAL valid all": Va,
        "REAL train bad 5%": spoil(T, 0.05),
        "REAL valid bad 5%": spoil(V, 0.05),
        "REAL valid bad 15%": spoil(V, 0.15),
    }
    for name, f in {
        "gp": gp,
        "own noise 4": lambda c, t: gpv(c, t, 4),
        "self .68": selfcheck(0.68),
        "self .8": selfcheck(0.8),
        "self .9": selfcheck(0.9),
        "self .8 + noise 2": selfcheck(0.8, 2),
        "self .8 + noise 3": selfcheck(0.8, 3),
        "self .9 + noise 3": selfcheck(0.9, 3),
        "mix half": mix(0.5, 2.5),
        "mix half wide": mix(0.5, 5),
    }.items():
        print()
        for k, C in F.items():
            show(f"{name} | {k}", model.rate(C, [f(c, th) for c in C]))
        show(f"{name} | REAL win valid", model.rate(W, [f(c, P["win"]) for c in W]))
