"""The lighter files of AuraFace against the normal one, on the faces of training only.

python3 faces_lighter.py <name> [<name> ...]"""

from faces import *

part, names = "train", sys.argv[1:]
kept, V, _ = gather(part)
paths = json.load(open(f"{HOME}{part}.paths.json"))
o = table(f"{HOME}{part}.open", 6 + 512)
place = {p: n for n, p in enumerate(paths)}
rows = [
    np.where((o[:, 0] == place[k["path"]]) & (o[:, 3:5].min(1) >= SMALLEST))[0][0] for k in kept
]
faces = [Image.open(f"{HOME}{part}.open.straight/{r:05d}.png").convert("RGB") for r in rows]
W = {"normal": V["Candidate"]}
for name in names:
    model = Faces()
    model.model = session("auraface/" + name)
    a = time.time()
    v = np.concatenate([model.read([f]) for f in faces])
    spent = 1000 * (time.time() - a) / len(faces)
    W[name] = unit(v)
    close = (W[name] * W["normal"]).sum(1)
    size = os.path.getsize(f"{MODELS}auraface/{name}.onnx") / 1e6
    print(
        f"{name}: {size:.0f} MB, {spent:.0f} ms a face, likeness to the normal file {close.mean():.4f}, lowest {close.min():.4f}"
    )
p = Pairs(kept, W)
m = len(p.names)
D = np.random.default_rng(0).multinomial(m, np.ones(m) / m, size=5000).astype(float)
everything = np.ones(len(p.owner), bool)
GROUPS = {
    "all the pairs": (everything, True),
    "20 years or more": (p.gap >= 20, True),
    "30 years or more": (p.gap >= 30, True),
    "black and white": (p.gray, True),
    "0 to 9 years": (p.gap < 10, False),
    "10 to 19 years": ((p.gap >= 10) & (p.gap < 20), False),
}
limit = {s: p.limit(s) for s in W}
drawn = {s: p.limit(s, D=D) for s in W}
for name in names:
    print(f"\n{name}, limit {limit[name]:.3f}, normal {limit['normal']:.3f}")
    good = True
    for group, (k, counts) in GROUPS.items():
        a, b = p.found("normal", limit["normal"], only=k), p.found(name, limit[name], only=k)
        gain = p.found(name, drawn[name], D, k) - p.found("normal", drawn["normal"], D, k)
        low, high = np.nanpercentile(gain, [2.5, 97.5])
        lost = int(round((a - b) * k.sum() / 100))
        good &= not counts or a - b < 1
        print(
            f"  {group:17s} {k.sum():4d} pairs: normal {a:5.1f} %, lighter {b:5.1f} %, {b - a:+.1f} points ({low:+.1f} to {high:+.1f}), {-lost:+d} pairs{'' if counts else ', not in the rule'}"
        )
    print("  loss under 1 point in every group of the rule:", "YES" if good else "NO")
