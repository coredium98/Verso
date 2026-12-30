"""Makes each photo look like an old scanned print. Chosen photo by photo, so it never tells the event."""

import sys, os, glob, random
from PIL import Image, ImageFilter, ImageOps
import numpy as np
from concurrent.futures import ProcessPoolExecutor


def one(a):
    f, out = a
    r = random.Random(os.path.basename(os.path.dirname(f)) + os.path.basename(f))
    im = Image.open(f).convert("RGB")
    im = im.filter(ImageFilter.GaussianBlur(r.uniform(0.6, 2.0)))
    x = np.asarray(im, float) / 255
    grey = x.mean(-1, keepdims=True)
    x = grey + (x - grey) * r.uniform(0.45, 0.9)  # weaker colors
    x = r.uniform(0.05, 0.18) + x * r.uniform(0.6, 0.85)  # faded blacks and whites
    cast = [(1.08, 1.0, 0.86), (1.08, 0.94, 1.0), (0.94, 1.02, 1.04), (1.03, 1.0, 0.94)][
        r.randrange(4)
    ]
    k = r.uniform(0.3, 1)
    x = x * (1 + (np.array(cast) - 1) * k) + np.random.default_rng(r.randrange(2**31)).normal(
        0, r.uniform(0.01, 0.035), x.shape
    )
    im = Image.fromarray((np.clip(x, 0, 1) * 255).astype("uint8"))
    if r.random() < 0.35:
        im = ImageOps.expand(
            im, border=int(min(im.size) * r.uniform(0.03, 0.06)), fill=(240, 236, 226)
        )
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, quality=r.randint(70, 92))


if __name__ == "__main__":
    src, dst = sys.argv[1:3]
    J = [
        (f, f.replace(src, dst, 1))
        for f in glob.glob(src + "/**/*.jpg", recursive=True)
        if not os.path.exists(f.replace(src, dst, 1))
    ]
    with ProcessPoolExecutor(5) as ex:
        list(ex.map(one, J, chunksize=8))
    print("aged", len(J))
