"""The faces under 18 of a part on one page, to take out by eye what is not the child. Says nothing of the estimates.

python3 sheet.py <part> <picture.jpg>"""

import os
import sys

import numpy as np
from PIL import Image, ImageDraw

from fetch import HOME

found = []
for name in ("people-frozen", "children"):
    tag = f"{name}-{sys.argv[1]}"
    if os.path.exists(f"{HOME}cut/{tag}.npz"):
        z = np.load(f"{HOME}cut/{tag}.npz")
        files = open(f"{HOME}cut/{tag}.list").read().split("\n")
        for i in np.flatnonzero(z["year"] - z["birth"] < 18):
            found.append(
                (files[i], f"{name[0]}{i}: {z['year'][i] - z['birth'][i]} ({z['year'][i]})")
            )
page = Image.new("RGB", (10 * 130, (len(found) + 9) // 10 * 146), "white")
draw = ImageDraw.Draw(page)
for n, (file, text) in enumerate(found):
    x, y = n % 10 * 130, n // 10 * 146
    page.paste(Image.open(file).convert("RGB").resize((128, 128)), (x, y))
    draw.text((x + 2, y + 130), text, fill="black")
page.save(sys.argv[2])
print(len(found), "faces under 18")
