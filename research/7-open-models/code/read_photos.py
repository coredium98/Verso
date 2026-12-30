"""Reads photos with SigLIP 2, and keeps the vectors: whole photo and nine tiles.

python3 read_photos.py <int8|fp16> <folder> <out.npz> [<folder> <out.npz> ...]"""

import glob
import os
import sys
from concurrent.futures import ThreadPoolExecutor

from models import *

size = sys.argv[1]
model = Pictures(size)
for folder, out in zip(sys.argv[2::2], sys.argv[3::2]):
    if os.path.exists(out):
        continue
    files = sorted(glob.glob(folder + "/*.jpg"))
    whole, tiles = [], []
    with ThreadPoolExecutor(2) as ex:
        for k in range(0, len(files), 8):
            x = list(ex.map(lambda f: Pictures.prepare(Image.open(f)), files[k : k + 8]))
            w, t = model.read(x)
            whole.append(w), tiles.append(t)
    names = [os.path.basename(f)[:-4] for f in files]
    tmp = f"{out}.{os.getpid()}.npz"
    np.savez(
        tmp,
        names=names,
        whole=np.concatenate(whole),
        tiles=np.concatenate(tiles).astype(np.float16),
    )
    os.replace(tmp, out)
