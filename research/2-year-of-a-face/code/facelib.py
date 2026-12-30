"""Loads the portraits, keeps the face of the person, builds the libraries and asks the real core."""

from place import WORK
import json, glob, os, sqlite3, random, subprocess, hashlib, sys, numpy as np

S = WORK
R = S + "faces/"
F = lambda b: np.frombuffer(b, dtype="<f4")


def own_faces(ph):
    """For each photo: which face is the person, and its best likeness to the ones of the other photos."""
    E = [np.stack([e for _, e in p["faces"]]) for p in ph]
    n = len(ph)
    if n < 2:
        return [(0, -1.0)] * n
    seeds = [
        (np.mean([(E[j] @ e).max() for j in range(n) if j != i]), i, k)
        for i in range(n)
        for k, e in enumerate(E[i])
    ]
    _, i, k = max(seeds)
    chosen = [int((E[j] @ E[i][k]).argmax()) for j in range(n)]
    chosen[i] = k
    for _ in range(5):
        G = np.stack([E[j][c] for j, c in enumerate(chosen)])
        new = []
        for j in range(n):
            s = E[j] @ np.delete(G, j, 0).T
            top = np.sort(s, 1)[:, -3:].mean(1)
            new.append(int(top.argmax()))
        if new == chosen:
            break
        chosen = new
    G = np.stack([E[j][c] for j, c in enumerate(chosen)])
    S_ = G @ G.T
    np.fill_diagonal(S_, -1)
    return [(c, float(S_[j].max())) for j, c in enumerate(chosen)]


def people(part, kind="mac"):
    """One index per part. Photos with one face only, and a face that looks like another one of the person."""
    base = f"{R}work/{part}"
    index = f"{base}/{'Support' if kind=='mac' else 'Windows'}/verso-index.sqlite"
    db = sqlite3.connect(f"file:{index}?mode=ro", uri=True)
    files = [l.strip() for l in open(f"{base}/files.txt")]
    faces = {}
    for path, *f in db.execute(
        "select p.path,f.x,f.y,f.width,f.height,f.embedding from photos p left join faces f on f.photo_id=p.id order by p.path,f.position"
    ):
        k = int(os.path.basename(path)[:5]) - 1
        faces.setdefault(k, (path, []))
        if f[0] is not None:
            faces[k][1].append((*f[:4], F(f[4])))
    D = {d["id"]: d for d in (json.load(open(f)) for f in glob.glob(R + "people/*.json"))}
    out = {}
    lost = dict(no_face=0, several=0, other=0)
    who = {}
    for k, (path, f) in sorted(faces.items()):
        pid, year = files[k].split("/")[-2:]
        if not f:
            lost["no_face"] += 1
            continue
        who.setdefault(int(pid), []).append(
            dict(
                path=path,
                year=int(year[:4]),
                faces=[(x[:4], x[4] / max(1e-9, np.linalg.norm(x[4]))) for x in f],
            )
        )
    P = []
    for pid, ph in sorted(who.items()):
        own = own_faces(ph)
        keep = []
        for p, (k, score) in zip(ph, own):
            if score < (0.15 if len(p["faces"]) == 1 else 0.35):
                lost["several" if len(p["faces"]) > 1 else "other"] += 1
                continue
            keep.append(
                dict(
                    path=p["path"],
                    year=p["year"],
                    face=[float(v) for v in p["faces"][k][0]],
                    e=p["faces"][k][1],
                )
            )
        if len(keep) >= 6:
            P.append(dict(id=pid, name=f"Person {pid}", birth=D[pid]["birth"], photos=keep))
    return dict(part=part, kind=kind, index=index, album=base + "/Album", people=P, lost=lost)


def cases(L, dated=10, birth=False, seed=0, with_faces=True):
    """Each photo loses its date in turn, inside a library of four people."""
    rng = random.Random(f"{L['part']}|{seed}")
    P = L["people"][:]
    rng.shuffle(P)
    out = []
    groups = [P[k : k + 4] for k in range(0, len(P), 4)]
    if len(groups) > 1 and len(groups[-1]) < 3:
        last = groups.pop()
        groups[-1] = groups[-1] + last
    for g in groups:
        for p in g:
            for t in p["photos"]:
                known = []
                for q in g:
                    c = [x for x in q["photos"] if x is not t]
                    r = random.Random(f"{q['id']}|{t['path']}|{seed}")
                    known += [(q, x) for x in (r.sample(c, min(dated, len(c))) if dated else c)]
                item = lambda q, x, y: dict(
                    path=x["path"], year=y, name=q["name"], face=x["face"] if with_faces else None
                )
                out.append(
                    dict(
                        target=t["path"],
                        year=t["year"],
                        person=p["id"],
                        births={q["name"].lower(): q["birth"] for q in g if birth and q["birth"]},
                        photos=[item(p, t, None)] + [item(q, x, x["year"]) for q, x in known],
                    )
                )
    return out


def ask(L, cs, core="dev"):
    tag = hashlib.md5((L["index"] + json.dumps(cs)).encode()).hexdigest()[:10]
    a, b = f"{R}cases-{core}-{tag}.json", f"{R}out-{core}-{tag}.json"
    json.dump(dict(index=L["index"], album=L["album"], cases=cs), open(a, "w"))
    r = subprocess.run(
        ["cargo", "test", "--release", "-q", "-p", "verso-core", "--test", "dating_cases"],
        cwd=f"{S}cores/{core}",
        env={**os.environ, "CASES": a, "OUT": b, "CARGO_TARGET_DIR": f"{S}cores/target-{core}"},
        capture_output=True,
        text=True,
    )
    if r.returncode:
        raise SystemExit(r.stdout[-1500:] + r.stderr[-3000:])
    return json.load(open(b))


def measure(cs, periods):
    """Interval score at 80 %. No answer = the whole possible range (from 10 years before the oldest dated photo)."""
    out = []
    for c, p in zip(cs, periods):
        y = c["year"]
        if p is None:
            lo = min(x["year"] for x in c["photos"] if x["year"]) - 10
            out.append(
                dict(person=c["person"], answer=0, score=2026 - lo + 1 + 10 * max(0, lo - y))
            )
        else:
            a, b = p["earliestYear"], p["latestYear"]
            out.append(
                dict(
                    person=c["person"],
                    answer=1,
                    right=int(a <= y <= b),
                    length=b - a + 1,
                    error=abs(p["bestYear"] - y),
                    score=b - a + 1 + 10 * max(0, a - y, y - b),
                )
            )
    return out


def show(name, m):
    A = [x for x in m if x["answer"]]
    g = lambda k: np.array([x[k] for x in A])
    print(
        (
            f"{name:34s} answers {100*len(A)/len(m):4.0f} %  right {100*g('right').mean():4.0f} %  length {np.median(g('length')):4.0f}  error {np.median(g('error')):4.1f}  score {np.mean([x['score'] for x in m]):5.1f}  (n={len(m)})"
            if A
            else f"{name}: no answer"
        ),
        flush=True,
    )
