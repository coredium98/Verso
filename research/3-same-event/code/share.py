from pairs import *

for part in ("dev", "train", "people"):
    L = [l for l in (load(*a) for a in people_of(part)) if l]
    if not L:
        continue
    P = np.concatenate([l["people"] for l in L])
    F = [bool(f) for l in L for f in l["faces"]]
    both = []
    for l in L:
        h = np.array([bool(f) for f in l["faces"]])
        i = np.triu_indices(len(h), 1)
        t = l["truth"][i] == 1
        both.append((h[i[0]] & h[i[1]] & t).sum() / max(t.sum(), 1))
    print(
        part,
        len(L),
        "photographers",
        len(P),
        "photos: person %.0f%%, face read by Verso %.0f%%, both faces in pairs of one event %.0f%%, photographers with 10 such photos or more %d"
        % (
            100 * (P[:, 0] > 0).mean(),
            100 * np.mean(F),
            100 * np.mean(both),
            sum(sum(bool(f) for f in l["faces"]) >= 10 for l in L),
        ),
    )
