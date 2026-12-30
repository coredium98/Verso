"""The final measure. final.py train = rehearsal. final.py test = once, after the freeze."""

from core import *
from dated import part
from concurrent.futures import ThreadPoolExecutor

P = sys.argv[1]
CORES = dict(old="1.31.0", new="1.32.0", dev="learned")
DRAWS = 10000


def libs(root):
    out = []
    for n, w, s in new_libraries(P):
        w = w.replace(f"/work/{P}/", f"/work/{root}/")
        if P != "test" and not os.path.exists(w + "/done"):
            continue
        out += [load(n, w, s, k) for k in ("mac", "win")]
    return out


def rows(core):
    new, aged = libs(P), libs(P + "-aged")
    r = {}

    def add(cond, res, f=lambda l, s, g: score(l, g)):
        for l, c, s, g, ms in res:
            r.setdefault((l["kind"], cond or c), {}).setdefault(l["name"], []).append(f(l, s, g))

    add("", run_core(core, new, ("mixed", "mostly", "order"), (0, 1, 2)))
    add("aged, mixed", run_core(core, aged, ("mixed",), (0, 1, 2)))
    for name, share in (("nothing dated", 0.0), ("30 % dated", 0.3)):
        res = run_core(core, new, ("mixed",), (0, 1, 2), share)
        for k in ("one or none dated", "neither dated"):
            add(f"{name}, {k}", res, lambda l, s, g, k=k: part(l, g, known_days(l, 0.3, s), k))
    for l in new:
        if l["kind"] == "mac":
            PEOPLE[l["name"]] = float(
                np.mean([("people" in t) or len(f) > 0 for t, f in zip(l["tags"], l["faces"])])
            )
    return core, r


PEOPLE = {}
KEYS = ("wanted", "right", "wrong")


def table(r):
    names = sorted(r)
    return names, np.array([[np.mean([x[k] for x in r[n]]) for k in KEYS] for n in names])


def rate(a):
    w, ok, bad = a[..., 0], a[..., 1], a[..., 2]
    return 100 * ok / np.maximum(w, 1e-9), 100 * bad / np.maximum(ok + bad, 1e-9)


if __name__ == "__main__":
    with ThreadPoolExecutor(3) as ex:
        R = dict(ex.map(rows, CORES))
    json.dump(
        {c: {f"{k[0]}|{k[1]}": v for k, v in r.items()} for c, r in R.items()},
        open(f"final-{P}.json", "w"),
    )
    rng = np.random.default_rng(2026)
    subsets = {"": None, " [people]": {n for n, v in PEOPLE.items() if v >= 1 / 3}}
    for key in sorted(R["dev"]):
        for tag, only in subsets.items():
            if tag and key[1] != "mixed":
                continue
            T = {}
            for c in CORES:
                names, t = table(R[c][key])
                keep = [i for i, n in enumerate(names) if only is None or n in only]
                T[c] = t[keep]
            n = len(keep)
            if not n:
                continue
            draw = rng.integers(0, n, (DRAWS, n))
            B = {c: rate(T[c][draw].sum(1)) for c in CORES}
            print(f"\n{key[0]} {key[1]}{tag} — {n} photographers")
            for c, label in CORES.items():
                f, w = rate(T[c].sum(0))
                ci = lambda x: "%.0f–%.0f" % tuple(np.percentile(x, [2.5, 97.5]))
                print(
                    f"  {label:8s} found {f:5.1f} % ({ci(B[c][0])})   wrong {w:5.1f} % ({ci(B[c][1])})"
                )
            d = B["dev"][0] - B["new"][0]
            a, b = (rate(T[c])[0] for c in ("dev", "new"))
            print(
                "  learned − 1.32.0: found %+.1f points (%+.1f to %+.1f); better for %d, worse for %d"
                % (
                    rate(T["dev"].sum(0))[0] - rate(T["new"].sum(0))[0],
                    *np.percentile(d, [2.5, 97.5]),
                    (a > b).sum(),
                    (a < b).sum(),
                )
            )
            e = B["dev"][1] - B["new"][1]
            print(
                "  learned − 1.32.0: wrong %+.1f points (%+.1f to %+.1f)"
                % (
                    rate(T["dev"].sum(0))[1] - rate(T["new"].sum(0))[1],
                    *np.percentile(e, [2.5, 97.5]),
                )
            )
