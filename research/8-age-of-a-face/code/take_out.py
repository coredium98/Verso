"""Takes out faces that are not the child, chosen by eye before any estimate (entry 14 of the amendments).

python3 take_out.py <part> <c3 p12 ...>       the names written by sheet.py"""

import sys

import numpy as np

from fetch import HOME

NAMES = dict(p="people-frozen", c="children")
for letter, name in NAMES.items():
    out = [int(x[1:]) for x in sys.argv[2:] if x[0] == letter]
    if out:
        tag = f"{HOME}cut/{name}-{sys.argv[1]}"
        z = dict(np.load(tag + ".npz"))
        n = len(z["year"])
        keep = np.setdiff1d(np.arange(n), out)
        np.savez(tag + ".npz", **{k: v[keep] for k, v in z.items()})
        files = open(tag + ".list").read().split("\n")
        open(tag + ".list", "w").write("\n".join(files[i] for i in keep))
        np.fromfile(tag + ".vision", np.float32).reshape(n, -1)[keep].tofile(tag + ".vision")
        print(name, "kept", len(keep), "of", n)
