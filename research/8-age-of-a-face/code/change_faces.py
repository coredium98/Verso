"""Changes one thing at a time in the faces of the adults, to see what the models look at.

python3 change_faces.py     then vision_print reads cut/changed.list"""

import glob
import os

import numpy as np
from PIL import Image, ImageFilter

from faces_of import WIDE
from models import WORK, Pictures, unit

HOME = WORK + "study8/"


def gray(x):
    return x.convert("L").convert("RGB")


def blurred(x):
    """As a small face in a scan: 56 pixels, made larger again."""
    return (
        x.resize((56, 56), Image.LANCZOS)
        .filter(ImageFilter.GaussianBlur(0.6))
        .resize(x.size, Image.BICUBIC)
    )


def faded(x):
    """Old print: less contrast, yellow light parts, reddish dark parts."""
    v = np.asarray(x, np.float32) / 255
    v = 0.18 + 0.7 * v
    return Image.fromarray((255 * (v * [1.04, 0.97, 0.78]).clip(0, 1)).astype(np.uint8))


def hidden(x):
    """The place of the face is filled with the usual color around it."""
    v = np.asarray(x).copy()
    side = v.shape[0]
    a, b = int(side * (0.5 - 0.5 / WIDE)), int(side * (0.5 + 0.5 / WIDE))
    v[a:b, a:b] = np.median(v.reshape(-1, 3), 0)
    return Image.fromarray(v)


CHANGES = {"near": dict(gray=gray, blurred=blurred, faded=faded), "wide": dict(gray=gray, blurred=blurred, faded=faded, hidden=hidden)}  # fmt: skip

if __name__ == "__main__":
    os.makedirs(HOME + "cut/changed", exist_ok=True)
    reader, listed, out = Pictures(), [], {}
    for cut, changes in CHANGES.items():
        files = sorted(glob.glob(f"{HOME}cut/adults/*-{cut}.jpg"))
        pictures = [Image.open(f).convert("RGB") for f in files]
        for name, change in changes.items():
            copies = [change(x) for x in pictures]
            for f, x in zip(files, copies):
                path = f"{HOME}cut/changed/{cut}-{name}-{os.path.basename(f)[:5]}.png"
                x.save(path)
                listed.append(path)
            ready = [Pictures.prepare(x) for x in copies]
            out[f"{cut}_{name}"] = unit(
                np.concatenate([reader.read(ready[k : k + 8])[0] for k in range(0, len(ready), 8)])
            )
    np.savez(HOME + "cut/changed.npz", **out)
    open(HOME + "cut/changed.list", "w").write("\n".join(listed))
    print("FINISHED", len(listed))
