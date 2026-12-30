import model
from model import *

base = period
model.period = lambda p, lo: base(p, lo, 0.85, 40)


def family(seed, wrong=0.05, step=4, noise=0.25, drift=3.0):
    r = np.random.default_rng(seed)
    B = [1940, 1938, 1965, 1968, 1992]
    I = r.normal(size=(5, 24))
    ph = []
    for _ in range(400):
        y = 1950 + int(r.random() * 60)
        there = [w for w in range(5) if B[w] <= y and r.random() < 0.45]
        if not there:
            continue
        w = there[0]
        age = (y - B[w]) / 60
        e = I[w] + np.where(np.arange(24) % 2 == 0, age * drift, 0) + r.normal(size=24) * noise
        ph.append((w, y, 2019 if r.random() < wrong else y, e / np.linalg.norm(e)))
    out = []
    for i in range(0, len(ph), step):
        w, y, _, t = ph[i]
        own = [p for j, p in enumerate(ph) if j != i and p[0] == w]
        if len(own) >= 4:
            out.append(
                dict(
                    person=w,
                    year=y,
                    lo=1940,
                    t=t,
                    e=np.stack([p[3] for p in own]),
                    y=np.array([p[2] for p in own], float),
                )
            )
    return out


if __name__ == "__main__":
    th = json.load(open("fits-final.json"))["mac"]
    old = [-3, np.log(2.5), -1.4]
    for wrong in (0, 0.05):
        C = [c for s in (7, 21, 99) for c in family(s, wrong)]
        print("wrong", wrong, "photos per person", np.median([len(c["y"]) for c in C]))
        show(" gp", model.rate(C, [gp(c, th) for c in C]))
        show(" votes", model.rate(C, [votes(c, old) for c in C]))
    for n in (0.5, 1.0, 2.0):
        C = [c for s in (7, 21, 99) for c in family(s, 0, noise=n)]
        show(f" gp, no wrong date, noise {n}", model.rate(C, [gp(c, th) for c in C]))
