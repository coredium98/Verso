"""Who recognizes a face the best. See section 4 of the plan.

python3 faces.py fetch train|exam     downloads the photos, one at a time
python3 faces.py read train|exam      finds and reads the faces with every system
python3 faces.py report train|exam    pairs of the same person that are found

The report of training keeps its limits in limits.json. The one of the exam also applies them."""

import json
import os
import subprocess
import sys
import time

import downloader
from models import *

HOME = WORK + "study7/faces/"
REPO = os.environ["R"] + "/../"
SMALLEST = 40
SYSTEMS = {
    "Mac today": "Vision + ArcFace",
    "Mac without ArcFace": "Vision + picture print",
    "Windows today": "Verso",
    "Candidate": "YuNet + AuraFace",
    "YuNet + ArcFace": "to understand",
    "Candidate 2": "YuNet + ArcFace, the 8-bit file for a PC",
}
SPACING = 1 / 1000


class ArcFace:
    """The 8-bit file of the ONNX Model Zoo. It wants red, green, blue from 0 to 255."""

    def __init__(self):
        self.model = session("arcface/int8")

    def read(self, faces):
        x = np.stack([np.asarray(f.convert("RGB"), np.float32) for f in faces])
        return np.concatenate(
            [self.model.run(None, {"data": f.transpose(2, 0, 1)[None]})[0] for f in x]
        )


def people(part):
    files = sorted(os.listdir(HOME + "people"))
    return [d for d in (json.load(open(f"{HOME}people/{f}")) for f in files) if d["part"] == part]


def photos(part):
    """Photo by photo: path, person, year."""
    return [
        dict(
            path=f"{HOME}photos/{part}/{d['id']:03d}_{k:02d}.jpg", who=d["id"], kind=d["kind"], **p
        )
        for d in people(part)
        for k, p in enumerate(d["photos"])
    ]


def fetch(part):
    os.makedirs(f"{HOME}photos/{part}", exist_ok=True)
    x = photos(part)
    print(part, len(x), "photos, missing", downloader.all_of([(p["url"], p["path"]) for p in x]))


def table(path, size):
    x = np.fromfile(path, np.float32)
    return x.reshape(-1, size) if len(x) else np.zeros((0, size), np.float32)


def mac(paths, out, ready=False):
    listed = out + ".list"
    open(listed, "w").write("\n".join(paths))
    r = subprocess.run(
        "swift test --skip-build --filter ReadFaces".split(),
        cwd=REPO,
        env={**os.environ, "FACES_IN": listed, "FACES_OUT": out, "FACES_READY": str(int(ready))},
        capture_output=True,
        text=True,
    )
    print(*[l for l in r.stdout.splitlines() if l.startswith("READ") or "error" in l], flush=True)
    assert os.path.exists(out), r.stdout[-1500:] + r.stderr[-1500:]


def windows(paths, out):
    listed = out + ".list"
    open(listed, "w").write("\n".join(paths))
    subprocess.run(
        "cargo test --release -q -p verso-core --test faces_windows".split(),
        cwd=WORK + "cores/now",
        env={**os.environ, "FACES_IN": listed, "FACES_OUT": out}
        | {"CARGO_TARGET_DIR": WORK + "cores/target-now"},
        check=True,
        stdout=subprocess.DEVNULL,
    )


def candidate(paths, out, longest=640):
    """Box and AuraFace for each face. Also keeps the straightened faces, for ArcFace."""
    finder, reader = Finder(longest), Faces()
    rows, spent = [], [0, 0]
    os.makedirs(out + ".straight", exist_ok=True)
    for n, path in enumerate(paths):
        picture = Image.open(path).convert("RGB")
        a = time.time()
        boxes, points, sure = finder.find(picture)
        b = time.time()
        for k in range(len(boxes)):
            face = straighten(picture, points[k])
            rows.append(np.r_[n, boxes[k], sure[k], reader.read([face])[0]])
            face.save(f"{out}.straight/{len(rows)-1:05d}.png")
        spent = [spent[0] + b - a, spent[1] + time.time() - b]
    np.array(rows, np.float32).tofile(out)
    print(
        f"YuNet {1000*spent[0]/len(paths):.0f} ms a photo, AuraFace {1000*spent[1]/len(rows):.0f} ms a face, {len(rows)} faces"
    )


def second(part):
    """ArcFace on a PC reads the faces that YuNet straightened."""
    d = f"{HOME}{part}.open.straight/"
    model, a = ArcFace(), time.time()
    x = np.concatenate([model.read([Image.open(d + f)]) for f in sorted(os.listdir(d))])
    print(f"ArcFace 8-bit {1000*(time.time()-a)/len(x):.0f} ms a face, {len(x)} faces")
    x.astype(np.float32).tofile(f"{HOME}{part}.second")


def read(part):
    from concurrent.futures import ThreadPoolExecutor

    paths = [p["path"] for p in photos(part) if os.path.exists(p["path"])]
    json.dump(paths, open(f"{HOME}{part}.paths.json", "w"))
    with ThreadPoolExecutor(3) as ex:
        jobs = [
            ex.submit(mac, paths, f"{HOME}{part}.mac"),
            ex.submit(windows, paths, f"{HOME}{part}.windows"),
            ex.submit(candidate, paths, f"{HOME}{part}.open"),
        ]
        [j.result() for j in jobs]
    d = f"{HOME}{part}.open.straight"
    mac([f"{d}/{f}" for f in sorted(os.listdir(d))], f"{HOME}{part}.straight", ready=True)
    second(part)


def best(box, rows):
    """The face at the same place."""
    s = [shared(box, r[1:5]) for r in rows]
    return rows[int(np.argmax(s))] if s and max(s) > 0.25 else None


def gather(part):
    """One face for each photo where both finders agree, read by each system."""
    paths = json.load(open(f"{HOME}{part}.paths.json"))
    about = {p["path"]: p for p in photos(part)}
    m = np.fromfile(f"{HOME}{part}.mac", np.float32)
    m = m.reshape(-1, next(s for s in (5 + 512 + 768, 5 + 512 + 2048) if len(m) % s == 0))
    # The Mac reads a photo at 1280 pixels at most. Its boxes go back to the size of the file.
    size = np.array([max(Image.open(p).size) for p in paths])
    m[:, 1:5] *= np.maximum(1, size[m[:, 0].astype(int)] / 1280)[:, None]
    w, o = table(f"{HOME}{part}.windows", 5 + 128), table(f"{HOME}{part}.open", 6 + 512)
    z = table(f"{HOME}{part}.straight", 1 + 512)
    o = np.c_[o[:, :6], o[:, 6:], z[:, 1:], table(f"{HOME}{part}.second", 512)]
    big = lambda t, n: t[(t[:, 0] == n) & (t[:, 3:5].min(1) >= SMALLEST)]
    kept, V = [], {s: [] for s in SYSTEMS}
    seen = dict(both=0, vision_only=0, yunet_only=0, none=0, several=0, windows=0)
    for n, path in enumerate(paths):
        a, b = big(m, n), big(o, n)
        seen[
            (
                "both"
                if len(a) and len(b)
                else "vision_only" if len(a) else "yunet_only" if len(b) else "none"
            )
        ] += 1
        if len(a) != 1 or len(b) != 1 or shared(a[0, 1:5], b[0, 1:5]) < 0.25:
            seen["several"] += len(a) > 1 or len(b) > 1
            continue
        c = best(a[0, 1:5], w[w[:, 0] == n])
        seen["windows"] += c is not None
        picture = Image.open(path).convert("RGB")
        picture.thumbnail((400, 400))
        x = np.asarray(picture, np.float32)
        gray = (
            np.abs(
                x - x.mean(-1, keepdims=True) - (x - x.mean(-1, keepdims=True)).mean((0, 1))
            ).mean()
            < 3
        )
        straight = np.where((o[:, 0] == n) & (o[:, 3:5].min(1) >= SMALLEST))[0][0]
        look = np.asarray(
            Image.open(f"{HOME}{part}.open.straight/{straight:05d}.png")
            .convert("L")
            .resize((32, 32)),
            np.float32,
        ).ravel()
        kept.append(dict(about[path], gray=bool(gray), look=unit(look - look.mean())))
        V["Mac today"].append(a[0, 5:517])
        V["Mac without ArcFace"].append(a[0, 517:])
        V["Windows today"].append(c[5:] if c is not None else np.zeros(128, np.float32))
        V["Candidate"].append(b[0, 6:518])
        V["YuNet + ArcFace"].append(b[0, 518:1030])
        V["Candidate 2"].append(b[0, 1030:])
    return kept, {s: unit(np.array(v)) for s, v in V.items()}, seen


class Pairs:
    """All the pairs of photos. The same picture published twice is left out."""

    def __init__(self, kept, V, group=None):
        k = [i for i, p in enumerate(kept) if group is None or p["kind"] == group]
        who = np.array([kept[i]["who"] for i in k])
        self.names, who = np.unique(who, return_inverse=True)
        year = np.array([kept[i]["year"] for i in k])
        gray = np.array([kept[i]["gray"] for i in k])
        look = np.stack([kept[i]["look"] for i in k])
        a, b = np.triu_indices(len(k), 1)
        ok = (look @ look.T)[a, b] < 0.95
        a, b = a[ok], b[ok]
        same = who[a] == who[b]
        self.photos = len(k)
        self.owner = who[a[same]]
        self.gap = np.abs(year[a] - year[b])[same]
        self.gray = (gray[a] | gray[b])[same]
        self.first, self.second = who[a[~same]], who[b[~same]]
        self.other_gap = np.abs(year[a] - year[b])[~same]
        self.same, self.other = {}, {}
        for s, v in V.items():
            x = v[k]
            # A face that a system did not find joins nobody.
            q = np.where(
                (np.abs(x).sum(1) > 0)[a] & (np.abs(x).sum(1) > 0)[b], (x[a] * x[b]).sum(1), -1
            )
            self.same[s], self.other[s] = q[same], q[~same]

    def limit(self, s, spacing=SPACING, D=None):
        """The likeness that one pair of different people out of 1,000 goes over."""
        order = np.argsort(-self.other[s])
        x = self.other[s][order]
        if D is None:
            return x[int(len(x) * spacing)]
        out = []
        for d in D:
            w = np.cumsum((d[self.first] * d[self.second])[order])
            out.append(x[np.searchsorted(w, spacing * w[-1])])
        return np.array(out)

    def found(self, s, limit, D=None, only=True):
        only = np.broadcast_to(only, self.owner.shape)
        if D is None:
            return 100 * (self.same[s] > limit)[only].mean() if only.any() else float("nan")
        n, who, x = len(self.names), self.owner[only], self.same[s][only]
        total = D @ np.bincount(who, minlength=n)
        hits = np.stack([np.bincount(who, x > t, n) for t in limit])
        # A draw without any pair of this kind says nothing.
        return 100 * (D * hits).sum(1) / np.where(total > 0, total, np.nan)


RULES = (
    ("Windows would gain with the candidate", "Candidate", "Windows today", 0),
    ("Windows would gain with ArcFace", "Candidate 2", "Windows today", 0),
    ("On a PC, ArcFace is better than AuraFace", "Candidate 2", "Candidate", 0),
    ("The same engine is possible on a Mac", "Candidate", "Mac today", -3),
    ("ArcFace gains with the five points of YuNet", "YuNet + ArcFace", "Mac today", 0),
)


GAPS = ((0, 10), (10, 20), (20, 30), (30, 99), (20, 99))


def far_apart(p, D):
    """The case of family albums: many years between two photos. Same limit as for all the pairs."""
    print("  By years between the two photos, with the interval:")
    for low, high in GAPS:
        k = (p.gap >= low) & (p.gap < high)
        name = f"{low} or more" if high == 99 else f"{low} to {high - 1}"
        print(f"    {name} years: {k.sum()} pairs of {len(set(p.owner[k]))} people")
        if len(set(p.owner[k])) < 3:
            continue
        drawn = {s: p.found(s, p.limit(s, D=D), D, k) for s in SYSTEMS}
        others = (p.other_gap >= low) & (p.other_gap < high)
        for s in SYSTEMS:
            t, ends = p.limit(s), np.nanpercentile(drawn[s], [2.5, 97.5])
            wrong = 1000 * (p.other[s] > t)[others].mean()
            print(
                f"      {s:20s} {p.found(s, t, only=k):5.1f} % found ({ends[0]:.1f} to {ends[1]:.1f}), {wrong:.1f} wrong in 1,000"
            )
        for new, old in (("Candidate 2", "Candidate"), ("Candidate", "Mac today")):
            a, b = np.nanpercentile(drawn[new] - drawn[old], [2.5, 97.5])
            gain = p.found(new, p.limit(new), only=k) - p.found(old, p.limit(old), only=k)
            print(f"      {new} against {old}: {gain:+.1f} points ({a:+.1f} to {b:+.1f})")


def report(part):
    done = f"{HOME}{part}.opened"
    if part == "exam" and os.path.exists(done):
        sys.exit("The exam was already opened.")
    kept, V, seen = gather(part)
    n = sum(seen[k] for k in ("both", "vision_only", "yunet_only", "none"))
    print(f"{part.upper()}: {n} photos of {len(people(part))} people")
    print("  a face of 40 pixels found by", {k: v for k, v in seen.items()})
    results, held = {}, HOME + "limits.json"
    before = json.load(open(held)) if part == "exam" else {}
    for name, group in (("everybody", None), ("recent", "recent"), ("long life", "long")):
        p = Pairs(kept, V, group)
        m = len(p.names)
        D = np.random.default_rng(0).multinomial(m, np.ones(m) / m, size=10000).astype(float)
        print(
            f"\n{name}: {m} people, {p.photos} photos, {len(p.owner)} pairs of one person, {len(p.first)} of two"
        )
        drawn = {s: p.found(s, p.limit(s, D=D), D) for s in SYSTEMS}
        for s in SYSTEMS:
            t = p.limit(s)
            gain = drawn[s] - drawn["Mac today"]
            ends = lambda v: "%+.1f to %+.1f" % tuple(np.percentile(v, [2.5, 97.5]))
            rest = [
                f"{p.found(s, t, only=(p.gap >= a) & (p.gap < b)):.0f}"
                for a, b in ((0, 5), (5, 15), (15, 30), (30, 99))
            ]
            print(
                f"  {s:20s} {p.found(s, t):5.1f} % found | against the Mac today {p.found(s, t) - results.get((name, 'Mac today'), p.found(s, t)):+.1f} ({ends(gain)})"
                f" | 1 in 10,000: {p.found(s, p.limit(s, 1e-4)):.1f} | years apart 0-4, 5-14, 15-29, 30+: {' '.join(rest)}"
                f" | gray {p.found(s, t, only=p.gray):.0f} | limit {t:.3f}"
            )
            results[name, s] = p.found(s, t)
            if part == "exam":
                wrong = 1000 * (p.other[s] > before[s]).mean()
                print(
                    f"    with the limit of training, {before[s]:.3f}: {p.found(s, before[s]):.1f} % found, {wrong:.1f} wrong in 1,000"
                )
            elif group is None:
                before[s] = float(t)
        far_apart(p, D)
        for text, new, old, least in RULES:
            low, high = np.percentile(drawn[new] - drawn[old], [2.5, 97.5])
            print(
                f"  {text}: {p.found(new, p.limit(new)) - p.found(old, p.limit(old)):+.1f} points ({low:+.1f} to {high:+.1f}), whole interval above {least}: {'YES' if low > least else 'NO'}"
            )
    if part == "train":
        json.dump(before, open(held, "w"))
    else:
        open(done, "w").close()
    return kept, V


if __name__ == "__main__":
    dict(fetch=fetch, read=read, second=second, report=report)[sys.argv[1]](sys.argv[2])
