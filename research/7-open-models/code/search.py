"""Free search with words, described only: French against English, and the two sizes of the text part."""

import glob

from words import *

THINGS = {
    "Christmas tree": "sapin de Noël", "snow": "neige", "birthday cake": "gâteau d'anniversaire", "beach": "plage",
    "dog": "chien", "cat": "chat", "horse": "cheval", "church": "église", "bride and groom": "mariés",
    "old car": "vieille voiture", "boat on a lake": "bateau sur un lac", "waterfall": "chute d'eau", "bicycle": "vélo",
    "children playing": "enfants qui jouent", "flowers": "fleurs", "train": "train", "fireworks": "feux d'artifice",
    "musicians": "musiciens", "market": "marché", "sunset": "coucher de soleil",
}  # fmt: skip
E = [np.load(f) for f in sorted(glob.glob(WORK + "study7/vectors/[!e]*.int8.npz"))]
v = unit(np.concatenate([z["whole"] for z in E]))
top = {}
for size in ("fp16", "int8"):
    reader = Words(size)
    for name, texts in (("English", list(THINGS)), ("French", list(THINGS.values()))):
        lead = "a photo of " if name == "English" else "une photo de "
        top[name, size] = np.argsort(-(v @ unit(reader.read([lead + t for t in texts])).T), 0)[
            :20
        ].T
same = lambda a, b: np.array([len(set(x) & set(y)) / 20 for x, y in zip(top[a], top[b])])
print(
    len(v),
    "photos,",
    len(THINGS),
    "things. Share of the first 20 photos that two searches have in common:",
)
for name in ("English", "French"):
    print(
        f"  {name}, 16-bit against 8-bit: {100*same((name, 'fp16'), (name, 'int8')).mean():.0f} %"
    )
x = same(("English", "int8"), ("French", "int8"))
print(
    f"  English against French, 8-bit: {100*x.mean():.0f} %. By thing:",
    ", ".join(f"{t} {100*s:.0f}" for t, s in zip(THINGS, x)),
)
np.save(WORK + "study7/search.npy", top["French", "int8"])
