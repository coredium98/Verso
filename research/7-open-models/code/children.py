"""Babies and children, by looking at what is found. Writes one sheet for each word, to be judged by eye.

python3 children.py <vectors*.npz ...>    the photos are next to study2 or study7"""

import sys

from PIL import ImageDraw

from words import *

LABELS = ("baby", "child")
WIDE, TALL = 12, 7


def path(name, photo):
    if name.startswith("exam"):
        return f"{WORK}study7/photos/exam/{name[4:]}/{photo}.jpg"
    return f"{WORK}study2/photos/{name[:-2]}/{name[-2:]}/{photo}.jpg"


files, whole = [], []
for f in sys.argv[1:]:
    z = np.load(f)
    name = os.path.basename(f)[:-9]
    files += [path(name, n) for n in z["names"]]
    whole.append(z["whole"])
s = scores(np.concatenate(whole))
owner = np.array([os.path.dirname(f) for f in files])
part = "exam" if "/exam/" in files[0] else "training"
for word in LABELS:
    k = [i for i in np.argsort(-s[word]) if s[word][i] >= 0]
    print(f"{word}: {len(k)} of {len(files)} photos, {len(set(owner[k]))} people")
    # Too many to judge them all: the same number for each one, spread over the whole range.
    k = [k[round(j)] for j in np.linspace(0, len(k) - 1, min(len(k), WIDE * TALL))] if k else []
    sheet = Image.new("RGB", (WIDE * 124, TALL * 116), "white")
    d = ImageDraw.Draw(sheet)
    for n, i in enumerate(k):
        x = Image.open(files[i]).convert("RGB")
        x.thumbnail((120, 100))
        at = (n % WIDE * 124, n // WIDE * 116)
        sheet.paste(x, at)
        d.text((at[0] + 2, at[1] + 102), f"{n} {s[word][i]:.3f}", fill="black")
    sheet.save(f"{WORK}study7/{word}-{part}.jpg")
