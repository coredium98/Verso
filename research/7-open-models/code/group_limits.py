"""How strict the app has to be with each model of faces, on the faces of training only."""

from faces import *

SHOWN = {
    "Mac today": "Mac today",
    "Candidate": "YuNet, AuraFace",
    "Candidate 2": "YuNet, ArcFace 8-bit",
}
APP = dict(known=0.48, average=0.50, minimum=0.40)
kept, V, _ = gather("train")
who = np.array([k["who"] for k in kept])
p = Pairs(kept, V)


def groups(x, average, minimum):
    """The calculation of cluster_faces, in crates/verso-core/src/grouping.rs."""
    q = x @ x.T
    parts = [[i] for i in range(len(x))]
    while True:
        best = None
        for i in range(len(parts)):
            for j in range(i + 1, len(parts)):
                b = q[np.ix_(parts[i], parts[j])]
                if b.min() >= minimum and b.mean() >= average and (not best or b.mean() > best[0]):
                    best = (b.mean(), i, j)
        if not best:
            return parts
        parts[best[1]] += parts.pop(best[2])


def judged(x, average, minimum):
    parts = groups(x, average, minimum)
    label = np.zeros(len(x), int)
    for n, g in enumerate(parts):
        label[g] = n
    a, b = np.triu_indices(len(x), 1)
    joined, same = label[a] == label[b], who[a] == who[b]
    return (
        100 * (joined & same).sum() / same.sum(),
        100 * (joined & ~same).sum() / max(joined.sum(), 1),
        len(parts),
    )


# Two faces of one photo are two people. Many more people than the 27 of this part are seen here.
o, second = table(HOME + "train.open", 518), table(HOME + "train.second", 512)
big = o[:, 3:5].min(1) >= SMALLEST
inside = {}
for s, x in (("Candidate", unit(o[:, 6:])), ("Candidate 2", unit(second))):
    q = []
    for n in np.unique(o[big, 0]):
        k = np.flatnonzero(big & (o[:, 0] == n))
        a, b = np.triu_indices(len(k), 1)
        q.append((x[k[a]] * x[k[b]]).sum(1))
    inside[s] = np.concatenate(q)

mean, wide = p.other["Mac today"].mean(), p.other["Mac today"].std()
allowed = None
for s, name in SHOWN.items():
    m, w = p.other[s].mean(), p.other[s].std()
    values = {k: round(float(m + (v - mean) / wide * w), 3) for k, v in APP.items()}
    print(
        f"\n{name}: two people {m:.3f}, deviation {w:.3f}, highest {p.other[s].max():.3f} of {len(p.other[s])} pairs"
    )
    print(f"  as strict as the Mac: {values}")
    print(
        f"  pairs of one person above the first value: {100*(p.same[s] >= values['known']).mean():.1f} %, of two: {(p.other[s] >= values['known']).sum()}"
    )
    if s in inside:
        z = inside[s]
        print(
            f"  two faces of one photo: {len(z)} pairs, {(z >= values['known']).sum()} above the first value, highest {np.sort(z)[-5:].round(3)}"
        )
    for more in np.arange(0, 0.13, 0.02) if s != "Mac today" else (0,):
        f, bad, n = judged(V[s], values["average"] + more, values["minimum"] + more)
        allowed = bad + 1 if allowed is None else allowed
        print(
            f"  groups with +{more:.2f}: {f:.1f} % of the pairs found, {bad:.1f} % wrong, {n} groups of {len(set(who))} people{' <- kept' if bad <= allowed else ''}"
        )
