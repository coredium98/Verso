"""No nearly identical photo may be in two parts. Compares prints of all the collections."""

from lib import *

A = []
for n, w, s in [*old_libraries()] + [
    x for p in ("train", "validation", "test") for x in new_libraries(p)
]:
    l = load(n, w, s, "mac")
    A.append(
        (
            n,
            "test" if n.startswith("test") else "validation" if n.startswith("val") else "train",
            l["fp"],
            l["palette"],
            l["paths"],
        )
    )
top = []
for i, a in enumerate(A):
    for b in A[i + 1 :]:
        if a[1] == b[1]:
            continue
        s = a[2] @ b[2].T
        p = a[3] @ b[3].T
        for x, y in zip(*np.where((s > 0.9) & (p > 0.9))):
            top.append((float(s[x, y]), float(p[x, y]), a[4][x], b[4][y]))
print("collections", len(A), "pairs to look at", len(top))
[print(*t) for t in sorted(top, reverse=True)[:12]]
