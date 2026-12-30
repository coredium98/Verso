"""Settings of AuraFace and YuNet, compared on the faces of training only.

python3 faces_settings.py"""

from faces import *

part = "train"
kept, V, _ = gather(part)
paths = json.load(open(f"{HOME}{part}.paths.json"))
o = table(f"{HOME}{part}.open", 6 + 512)
place = {p: n for n, p in enumerate(paths)}
rows = [
    np.where((o[:, 0] == place[k["path"]]) & (o[:, 3:5].min(1) >= SMALLEST))[0][0] for k in kept
]
faces = np.stack(
    [
        np.asarray(Image.open(f"{HOME}{part}.open.straight/{r:05d}.png").convert("RGB"), np.float32)
        for r in rows
    ]
)
model = Faces().model
run = lambda x: np.concatenate(
    [model.run(None, {"data": x[i : i + 1].transpose(0, 3, 1, 2)})[0] for i in range(len(x))]
)
plain = run((faces - 127.5) / 127.5)
mirror = run((faces[:, :, ::-1] - 127.5) / 127.5)
tried = {
    "as published": plain,
    "blue first": run((faces[..., ::-1] - 127.5) / 127.5),
    "0 to 255": run(faces),
    "face and its mirror": unit(plain) + unit(mirror),
}
V = {"Mac today": V["Mac today"]} | {k: unit(v) for k, v in tried.items()}
for group in (None, "recent", "long"):
    p = Pairs(kept, V, group)
    m = len(p.names)
    D = np.random.default_rng(0).multinomial(m, np.ones(m) / m, size=2000).astype(float)
    base = p.found("as published", p.limit("as published", D=D), D)
    print(group or "everybody", m, "people")
    for s in V:
        gain = np.percentile(p.found(s, p.limit(s, D=D), D) - base, [2.5, 97.5])
        print(
            f"  {s:20s} {p.found(s, p.limit(s)):5.1f} % found | 1 in 10,000: {p.found(s, p.limit(s, 1e-4)):5.1f} | against as published {gain[0]:+.1f} to {gain[1]:+.1f}"
        )

print("Faces of 40 pixels that YuNet finds, by the size of the photo it reads")
for longest in (320, 640, 1280):
    finder, spent, found = Finder(longest), 0, []
    for path in paths:
        picture = Image.open(path).convert("RGB")
        a = time.time()
        boxes = finder.find(picture)[0]
        spent += time.time() - a
        found.append(sum(min(b[2:4]) >= SMALLEST for b in boxes))
    print(
        f"  {longest}: {sum(found)} faces, a face on {sum(n > 0 for n in found)} photos of {len(paths)}, {1000*spent/len(paths):.0f} ms a photo"
    )
