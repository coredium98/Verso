"""An aged copy of each photo of FairFace: black and white, blurred, faded, or two of them, by chance.

python3 age_fairface.py write | <part> <of>"""

import os
import sys

import numpy as np
from PIL import Image

from change_faces import blurred, faded, gray
from models import WORK, Pictures, unit

HOME = WORK + "study8/"
files = open(HOME + "cut/fairface.list").read().split("\n")
copy = lambda f: f.replace("/fairface/", "/fairface-aged/")


def aged(x, rng):
    kinds = [gray, blurred, faded]
    for k in rng.permutation(3)[: rng.integers(1, 3)]:
        x = kinds[k](x)
    return x


if sys.argv[1] == "write":
    os.makedirs(HOME + "cut/fairface-aged", exist_ok=True)
    for n, f in enumerate(files):
        aged(Image.open(f).convert("RGB"), np.random.default_rng(n)).save(copy(f), quality=92)
    open(HOME + "cut/fairface-aged.list", "w").write("\n".join(map(copy, files)))
else:
    part, of = int(sys.argv[1]), int(sys.argv[2])
    mine, reader, out = list(range(part, len(files), of)), Pictures(), []
    for k in range(0, len(mine), 8):
        out.append(
            reader.read([Pictures.prepare(Image.open(copy(files[i]))) for i in mine[k : k + 8]])[0]
        )
    np.savez(
        f"{HOME}fairface/aged-{part}.npz", at=mine, x=unit(np.concatenate(out)).astype(np.float32)
    )
print("FINISHED", sys.argv[1:])
