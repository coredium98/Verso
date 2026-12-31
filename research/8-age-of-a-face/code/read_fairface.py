"""Reads the faces of FairFace with SigLIP 2. The same number for each range of age, or all when there are fewer.

python3 read_fairface.py <part> <of>     several can run together"""

import io
import sys

import numpy as np
import pyarrow.parquet as pq
from PIL import Image

from models import WORK, Pictures, unit

HOME, MOST = WORK + "study8/fairface/", 2200
part, of = int(sys.argv[1]), int(sys.argv[2])
rows = []
for name in ("train-00000-of-00002-d405faba4f4b9b85", "train-00001-of-00002-dd3cb68164727418", "validation-00000-of-00001-951dbd63c8724ee1"):  # fmt: skip
    ages = pq.read_table(f"{HOME}{name}.parquet", columns=["age"])["age"].to_numpy()
    rows += [(name, k, a) for k, a in enumerate(ages)]
rng = np.random.default_rng(8)
wanted = set()
for a in range(9):
    k = [i for i, r in enumerate(rows) if r[2] == a]
    wanted |= {int(i) for i in rng.permutation(k)[:MOST]}
mine = sorted(wanted)[part::of]
reader, out, batch = Pictures(), [], []
tables, start = {}, {}
for i, r in enumerate(rows):
    start.setdefault(r[0], i)
for name in start:
    here = [i for i in mine if rows[i][0] == name]
    pictures = pq.read_table(f"{HOME}{name}.parquet", columns=["image"])["image"]
    for k in range(0, len(here), 8):
        few = [
            Image.open(io.BytesIO(pictures[i - start[name]].as_py()["bytes"]))
            for i in here[k : k + 8]
        ]
        out.append(reader.read([Pictures.prepare(x) for x in few])[0])
np.savez(f"{HOME}siglip-{part}.npz", row=mine, age=[rows[i][2] for i in mine], x=unit(np.concatenate(out)).astype(np.float32))  # fmt: skip
print("FINISHED", part, len(mine))
