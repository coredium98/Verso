"""Loads collections, makes the conditions, compares pairs, groups and scores."""

from place import WORK
import json, glob, os, random, sqlite3, datetime, numpy as np

S = WORK


def session_labels(stamps):
    """Same session = photos with less than 3 hours between two of them."""
    order = sorted(range(len(stamps)), key=lambda k: stamps[k])
    label = [0] * len(stamps)
    last = None
    n = -1
    for k in order:
        t = datetime.datetime.fromisoformat(stamps[k])
        if last is None or t - last > datetime.timedelta(hours=3):
            n += 1
        label[k] = n
        last = t
    return np.array(label), np.array(
        [datetime.date.fromisoformat(s[:10]).toordinal() for s in stamps]
    )


def truth(label, day):
    """1 same event, 0 another event, -1 nobody can say."""
    t = np.where(np.abs(day[:, None] - day[None]) >= 2, 0, -1)
    t[label[:, None] == label[None]] = 1
    return t


def old_libraries():
    for n, l in enumerate(json.load(open(S + "libraries.json"))):
        files = {os.path.basename(f) for f in glob.glob(f"{S}fresh/{n:02d}/*.jpg")}
        st = [
            p[0]
            for m, e in enumerate(l)
            for k, p in enumerate(e)
            if f"{m:02d}_{k:02d}.jpg" in files
        ]
        yield f"old{n:02d}", f"{S}fresh_work/{n:02d}", st


def new_libraries(part):
    for f in sorted(glob.glob(S + "study/people/*.json")):
        d = json.load(open(f))
        if d["part"] != part:
            continue
        folder = f"{S}study/photos/{part}/{d['id']:02d}"
        if not os.path.isdir(folder):
            continue
        files = set(os.listdir(folder))
        st = [
            p["at"]
            for m, e in enumerate(d["events"] + [[p] for p in d["alone"]])
            for k, p in enumerate(e)
            if f"{m:02d}_{k:02d}.jpg" in files
        ]
        yield f"{part}{d['id']:02d}", f"{S}study/work/{part}/{d['id']:02d}", st


F = lambda b: np.frombuffer(b, dtype="<f4")


def load(name, work, stamps, kind="mac"):
    db = sqlite3.connect(
        f"file:{work}/{'Support' if kind=='mac' else 'Windows'}/verso-index.sqlite?mode=ro",
        uri=True,
    )
    rows = db.execute(
        "select p.id,p.path,p.dhash,p.color_cast,p.sharpness,p.scene_tags,p.feature_print,l.border,l.is_monochrome,l.clothes,m.summary,p.rotation_deg,l.palette,l.restored_palette from photos p join looks l on l.photo_id=p.id join metadata m on m.path=p.path order by p.path"
    ).fetchall()
    n = len(stamps)
    at = [int(os.path.basename(r[1])[:5]) - 1 for r in rows]
    assert len(rows) >= n - 2, (name, len(rows), n)
    stamps = [stamps[k] for k in at]
    faces = {}
    for pid, emb in db.execute("select photo_id,embedding from faces order by photo_id,position"):
        faces.setdefault(pid, []).append(F(emb))
    label, day = session_labels(stamps)
    meta = [json.loads(r[10]) for r in rows]
    side = lambda m, k: max(1, m.get(k) or 1)
    lib = dict(
        name=name,
        kind=kind,
        work=work,
        paths=[r[1] for r in rows],
        label=label,
        day=day,
        truth=truth(label, day),
        fp=np.stack([F(r[6]) for r in rows]),
        cast=[r[3] for r in rows],
        sharp=np.array([r[4] or 0 for r in rows]),
        tags=[set(json.loads(r[5])) for r in rows],
        border=np.array([r[7] for r in rows]),
        mono=np.array([bool(r[8]) for r in rows]),
        rot=np.array([r[11] for r in rows]),
        palette=np.stack([F(r[12]) for r in rows]),
        restored=np.stack([F(r[13]) for r in rows]),
        shape=np.array(
            [
                max(side(m, "pixelWidth"), side(m, "pixelHeight"))
                / min(side(m, "pixelWidth"), side(m, "pixelHeight"))
                for m in meta
            ]
        ),
        clothes=[F(r[9]).reshape(-1, 28) for r in rows],
        faces=[faces.get(r[0], []) for r in rows],
    )
    return lib


def order(lib, cond, seed=0):
    """Place of each photo in the single folder."""
    n = len(lib["label"])
    rng = random.Random(f"{lib['name']}|{cond}|{seed}")
    base = list(range(n))
    if cond == "mixed":
        rng.shuffle(base)
    elif cond == "mostly":
        blocks = {}
        for k in range(n):
            blocks.setdefault(lib["label"][k], []).append(k)
        b = list(blocks.values())
        rng.shuffle(b)
        base = [k for x in b for k in x]
        moved = rng.sample(base, n // 5)
        base = [k for k in base if k not in set(moved)]
        for k in moved:
            base.insert(rng.randrange(len(base) + 1), k)
    elif cond == "date":  # Added for study 3. Sessions are numbered in the order of time.
        base.sort(key=lambda k: (lib["label"][k], k))
    rank = np.empty(n, int)
    rank[base] = np.arange(n)
    return rank


def score(lib, groups):
    t = lib["truth"]
    iu = np.triu_indices(len(t), 1)
    g = np.full(len(t), -1)
    for k, m in enumerate(groups):
        g[list(m)] = k
    same = (g[:, None] == g[None]) & (g[:, None] >= 0)
    T, P = t[iu], same[iu]
    wrongp = 0
    for m in groups:
        c = np.bincount(lib["label"][list(m)])
        best = c.argmax()
        wrongp += sum(1 for k in m if t[k][[j for j in m if lib["label"][j] == best][0]] == 0)
    pure = sum(not (t[np.ix_(list(m), list(m))] == 0).any() for m in groups)
    return dict(
        wanted=int((T == 1).sum()),
        right=int((P & (T == 1)).sum()),
        wrong=int((P & (T == 0)).sum()),
        groups=len(groups),
        pure=pure,
        grouped=sum(map(len, groups)),
        misplaced=wrongp,
    )


def total(rows):
    s = {k: sum(r[k] for r in rows) for k in rows[0]}
    s["found%"] = 100 * s["right"] / max(1, s["wanted"])
    s["wrong%"] = 100 * s["wrong"] / max(1, s["wrong"] + s["right"])
    return s


def show(name, rows):
    s = total(rows)
    print(
        f"{name:34s} found {s['found%']:5.1f}%  wrong {s['wrong%']:5.1f}%  groups {s['pure']}/{s['groups']} without error  photos misplaced {s['misplaced']}/{s['grouped']}",
        flush=True,
    )
