"""The faces read by the code of the app against those of the study, on training only.

python3 app_same.py <file of app_faces.rs> [ArcFace]    with the photos in the order of train.paths.json"""

from faces import *

a = np.fromfile(sys.argv[1], np.float32).reshape(-1, 517)
kept, V, _ = gather("train")
paths = json.load(open(HOME + "train.paths.json"))
o = table(HOME + "train.open", 518)
model, limit = ("Candidate 2", 0.271) if len(sys.argv) > 2 else ("Candidate", 0.306)
read, rows = [], []
for n, k in enumerate(kept):
    i = paths.index(k["path"])
    big = o[(o[:, 0] == i) & (o[:, 3:5].min(1) >= SMALLEST)][0]
    near = best(big[1:5], a[a[:, 0] == i])
    if near is not None:
        read.append(near[5:])
        rows.append(n)
print(f"{len(kept)} faces of the study, {len(rows)} found again by the app")
W = {"study": V[model][rows], "app": np.array(read)}
print(f"likeness of the two readings: {(W['study'] * W['app']).sum(1).mean():.4f}")
p = Pairs([kept[n] for n in rows], W)
everything = np.ones(len(p.owner), bool)
for name, k in (
    ("all the pairs", everything),
    ("20 years or more", p.gap >= 20),
    ("30 years or more", p.gap >= 30),
    ("black and white", p.gray),
):
    print(
        f"  {name:17s} {k.sum():4d} pairs, above {limit}: study {p.found('study', limit, only=k):.1f} %, app {p.found('app', limit, only=k):.1f} %"
    )
for s in W:
    print(f"  {s}: {1000 * (p.other[s] >= limit).mean():.1f} wrong pairs in 1,000")
