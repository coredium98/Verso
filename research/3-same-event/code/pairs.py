"""Clues between two photos of one collection. Everything is compared with what is usual in this collection."""

from place import WORK
import json, glob, os, sys, datetime, random, math, numpy as np
from PIL import Image

B = WORK
HERE = B + "study2/"
from lib import session_labels, truth


def unit(x):
    return x / np.maximum(1e-9, np.linalg.norm(x, axis=-1, keepdims=True))


def own(x):
    """What makes a photo different from the others of the collection."""
    return unit(x - x.mean(0))


def people_of(part):
    if part == "people":
        return [
            (f'people{json.load(open(f))["id"]:02d}', f"{HERE}photos/people/", f)
            for f in sorted(glob.glob(HERE + "people_extra/*.json"))
        ]
    return (
        [
            (f'dev{json.load(open(f))["id"]:02d}', f"{HERE}photos/dev/", f)
            for f in sorted(glob.glob(B + "study/people/*.json"))
        ]
        if part == "dev"
        else [
            (f'{part}{json.load(open(f))["id"]:02d}', f"{HERE}photos/{part}/", f)
            for f in sorted(glob.glob(HERE + "people/*.json"))
            if json.load(open(f))["part"] == part
        ]
    )


def color(photo, mask):
    im = Image.open(photo).convert("RGB")
    im = im.resize((128, 128))
    a = np.asarray(im, dtype=np.float32) / 255
    m = (
        np.asarray(Image.fromarray((mask.reshape(64, 64) * 255).astype("uint8")).resize((128, 128)))
        / 255
    )
    hsv = np.asarray(im.convert("HSV"), dtype=np.float32) / 255
    L = a.mean(-1)

    def hist(w):
        h = np.minimum(11, (hsv[..., 0] * 12).astype(int))
        s = hsv[..., 1]
        v = hsv[..., 2]
        gray = (s < 0.18) | (v < 0.15)
        out = np.zeros(28, np.float32)
        np.add.at(out, np.minimum(3, (v[gray] * 4).astype(int)), w[gray])
        np.add.at(out, 4 + h[~gray] * 2 + (v[~gray] > 0.55), w[~gray])
        return np.sqrt(out / max(out.sum(), 1e-6))

    bg = 1 - m
    tot = max(bg.sum(), 1e-3)
    mean = (a * bg[..., None]).sum((0, 1)) / tot
    lum = (L * bg).sum() / tot
    std = math.sqrt((((L - lum) ** 2) * bg).sum() / tot)
    top = a[:40].mean((0, 1))
    light = [
        lum,
        std,
        float(np.quantile(L, 0.05)),
        float(np.quantile(L, 0.95)),
        math.log((mean[0] + 0.02) / (mean[2] + 0.02)),
        float((hsv[..., 1] * bg).sum() / tot),
        float(top.mean()),
        float(top[2] - top[0]),
    ]
    return (
        hist(bg),
        (hist(m) if m.mean() > 0.01 else np.zeros(28, np.float32)),
        np.array(light, np.float32),
    )


def appread(name, names):
    """Faces and clothes as Verso reads them: for each photo, (embeddings, clothes, height of the face)."""
    import sqlite3

    part, n = name[:-2], name[-2:]
    w = f"{HERE}app/{part}/{n}"
    if not os.path.exists(w + ".done"):
        return None
    db = sqlite3.connect(f"file:{w}/Support/verso-index.sqlite?mode=ro", uri=True)
    order = sorted(f[:-4] for f in os.listdir(f"{HERE}photos/{part}/{n}") if f.endswith(".jpg"))
    F = lambda b: np.frombuffer(b, dtype="<f4")
    at = {}
    for i, p, c in db.execute(
        "select p.id,p.path,l.clothes from photos p join looks l on l.photo_id=p.id"
    ):
        q = db.execute(
            "select embedding,height from faces where photo_id=? order by position", (i,)
        ).fetchall()
        c = F(c).reshape(-1, 28)
        at[order[int(os.path.basename(p)[:5]) - 1]] = [
            (unit(F(e)), c[k] if k < len(c) and c[k].any() else None, h)
            for k, (e, h) in enumerate(q)
        ]
    return [at.get(x, []) for x in names]


def load(name, root, f):
    d = json.load(open(f))
    base = f"{root}{d['id']:02d}"
    seen = f"{HERE}seen/{name}"
    if not os.path.exists(base + ".done"):
        return None
    if not os.path.exists(seen + ".done"):
        os.system(f"{WORK}extract {base} {seen}")
        open(seen + ".done", "w").close()
    P = [
        (p, f"{m:02d}_{k:02d}")
        for m, e in enumerate(d["events"] + [[p] for p in d["alone"]])
        for k, p in enumerate(e)
    ]
    P = [(p, n) for p, n in P if os.path.exists(f"{seen}/{n}.f32")]
    X = np.stack([np.fromfile(f"{seen}/{n}.f32", np.float32) for _, n in P])
    C = X.shape[1] - 8448 - 8 - 4096
    label, day = session_labels([p["at"] for p, _ in P])
    cache = seen + ".colors.npz"
    if not os.path.exists(cache):
        c = [color(f"{base}/{n}.jpg", X[i, -4096:]) for i, (_, n) in enumerate(P)]
        tmp = f"{cache}.{os.getpid()}.npz"
        np.savez(
            tmp,
            bg=np.stack([x[0] for x in c]),
            fg=np.stack([x[1] for x in c]),
            light=np.stack([x[2] for x in c]),
        )
        os.replace(tmp, cache)
    z = np.load(cache)
    q = seen + ".dino.npz"
    if not os.path.exists(q):
        return None
    q = np.load(q)
    at = {n: i for i, n in enumerate(q["names"])}
    dino = q["v"][[at[n] for _, n in P]].astype(np.float32)
    seenfaces = appread(name, [n for _, n in P])
    if seenfaces is None:
        return None
    return dict(
        faces=seenfaces,
        dino=dino,
        name=name,
        label=label,
        day=day,
        truth=truth(label, day),
        gps=[p.get("gps") for p, _ in P],
        whole=X[:, :768],
        back=X[:, 768:1536],
        tiles=X[:, 1536:8448].reshape(-1, 9, 768),
        classes=X[:, 8448 : 8448 + C],
        people=X[:, 8448 + C : 8456 + C],
        bg=z["bg"],
        fg=z["fg"],
        light=z["light"],
        files=[f"{base}/{n}.jpg" for _, n in P],
    )


NAMES = "whole whole_own back back_own detail_best detail_mean words words_own count_diff size_diff both_people one_people bg_colors bg_colors_own people_colors light_level light_contrast light_warm light_sky shape near dino dino_own dino_patches dino_patches_own dino_detail_best dino_detail_mean same_person persons_shared both_faces nobody_shared same_outfit changed_outfit outfit_best".split()
GROUPS = dict(
    picture=["whole", "whole_own"],
    background=["back", "back_own"],
    details=["detail_best", "detail_mean"],
    objects=["words", "words_own"],
    people=["count_diff", "size_diff", "both_people", "one_people"],
    colors=["bg_colors", "bg_colors_own"],
    people_colors=["people_colors"],
    light=["light_level", "light_contrast", "light_warm", "light_sky"],
    shape=["shape"],
    neighbors=["near"],
    dino=["dino", "dino_own", "dino_patches", "dino_patches_own"],
    dino_details=["dino_detail_best", "dino_detail_mean"],
    faces=["same_person", "persons_shared", "both_faces", "nobody_shared"],
    outfits=["same_outfit", "changed_outfit", "outfit_best"],
)


def clues(l, rank=None):
    n = len(l["label"])
    S = lambda x: x @ x.T
    D = lambda v: np.abs(v[:, None] - v[None])
    out = {}
    for k in ("whole", "back"):
        out[k] = S(unit(l[k]))
        out[k + "_own"] = S(own(l[k]))
    t = unit(l["tiles"] - l["tiles"].mean((0, 1)))
    T = np.einsum("iad,jbd->ijab", t, t)
    a = T.max(3)
    b = T.max(2)
    out["detail_best"] = T.reshape(n, n, 81).max(2)
    out["detail_mean"] = (a.mean(2) + b.mean(2)) / 2
    d = l["dino"]
    out["dino"] = S(unit(d[:, 0]))
    out["dino_own"] = S(own(d[:, 0]))
    out["dino_patches"] = S(unit(d[:, 1]))
    out["dino_patches_own"] = S(own(d[:, 1]))
    t = unit(d[:, 2:] - d[:, 2:].mean((0, 1)))
    T = np.einsum("iad,jbd->ijab", t, t)
    out["dino_detail_best"] = T.reshape(n, n, 81).max(2)
    out["dino_detail_mean"] = (T.max(3).mean(2) + T.max(2).mean(2)) / 2
    c = np.sqrt(np.clip(l["classes"], 0, 1))
    out["words"] = S(unit(c))
    out["words_own"] = S(own(c))
    p = l["people"]
    cnt = np.log1p(np.maximum(p[:, 0], p[:, 4]))
    has = (p[:, 3] > 0.01) | (cnt > 0)
    out["count_diff"] = D(cnt)
    out["size_diff"] = D(np.sqrt(p[:, 3]))
    out["both_people"] = (has[:, None] & has[None]).astype(float)
    out["one_people"] = (has[:, None] != has[None]).astype(float)
    out["bg_colors"] = S(l["bg"])
    out["bg_colors_own"] = S(own(l["bg"]))
    f = l["fg"]
    both = f.sum(1) > 0
    out["people_colors"] = np.where(both[:, None] & both[None], S(f) - 0.6, 0)
    A = {
        k: np.zeros((n, n))
        for k in (
            "same_person",
            "persons_shared",
            "both_faces",
            "nobody_shared",
            "same_outfit",
            "changed_outfit",
            "outfit_best",
        )
    }
    for a in range(n):
        for b in range(a + 1, n):
            x, y = l["faces"][a], l["faces"][b]
            if not x or not y:
                continue
            s = np.stack([q[0] for q in x]) @ np.stack([q[0] for q in y]).T
            same = s >= 0.48
            v = {
                "same_person": s.max(),
                "persons_shared": min(same.any(1).sum(), 3),
                "both_faces": 1,
                "nobody_shared": float(not same.any()),
            }
            c = [
                (same[i, j], float(x[i][1] @ y[j][1]))
                for i in range(len(x))
                for j in range(len(y))
                if x[i][1] is not None and y[j][1] is not None
            ]
            if c:
                v["outfit_best"] = max(q for _, q in c)
                w = [q for m, q in c if m]
                v["same_outfit"] = min(sum(q >= 0.9 for q in w), 2)
                v["changed_outfit"] = min(sum(q < 0.6 for q in w), 2)
            for k, q in v.items():
                A[k][a, b] = A[k][b, a] = q
    out.update(A)
    L = l["light"]
    out["light_level"] = D(L[:, 0])
    out["light_contrast"] = D(L[:, 1])
    out["light_warm"] = D(L[:, 4])
    out["light_sky"] = D(L[:, 7])
    out["shape"] = D(np.abs(np.log(p[:, 7])))
    out["near"] = np.exp(-D(rank) / 4.0) if rank is not None else np.zeros((n, n))
    return np.stack([out[k] for k in NAMES], -1).astype(np.float32)


def shuffled(l, cond, seed=0):
    from lib import order

    return order(l, cond, seed).astype(float)
