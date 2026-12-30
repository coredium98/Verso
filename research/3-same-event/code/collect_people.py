"""More training photographers, whose photos mostly show people. See amendment 10.
Finds new photographers. Writes one JSON file per photographer, so the download can follow."""

from place import WORK
import sys, os, re, html, hashlib, random, datetime, json, collections

os.chdir(WORK + "study2")
from commons import q

clean = (
    lambda t: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t or ""))).strip().lower()
)
os.makedirs("people_extra", exist_ok=True)
os.makedirs("sample", exist_ok=True)
os.makedirs("photos/people", exist_ok=True)
used_accounts = {
    u.lower()
    for u in json.load(open("../used_photographers.json"))
    + json.load(open("../new_photographers.json"))
}
# Authors behind the photos that were already used (some came through bots).
import glob, math

used = set(json.load(open("../study/used_authors.json")))
for f in glob.glob("../study/people/*.json"):
    d = json.load(open(f))
    used |= {d["author"]}
    used_accounts.add(d["account"].lower())
for f in glob.glob("people/*.json"):
    d = json.load(open(f))
    used |= {d["author"]}
    used_accounts.add(d["account"].lower())
import subprocess, numpy as np, downloader as DL


def shows_people(d):
    """Eight photos drawn at random: at least four must show a person."""
    ph = [
        (p, f"{m:02d}_{k:02d}")
        for m, e in enumerate(d["events"] + [[p] for p in d["alone"]])
        for k, p in enumerate(e)
    ]
    pick = random.Random("people|" + d["author"]).sample(ph, min(8, len(ph)))
    w = f"sample/{len(os.listdir('sample')):04d}"
    os.makedirs(w)
    DL.all_of([(p["url"], f"{w}/{n}.jpg") for p, n in pick])
    subprocess.run([WORK + "extract", w, w + ".seen"], capture_output=True)
    v = [np.fromfile(x, np.float32)[-4104:-4096] for x in glob.glob(w + ".seen/*.f32")]
    os.makedirs(w + ".seen", exist_ok=True)
    return sum(x[0] > 0 or x[4] > 0 for x in v)


print("authors already used", len(used), flush=True)
P = dict(
    prop="imageinfo",
    iiprop="url|size|mime|user|timestamp|extmetadata",
    iiurlwidth=1280,
    iiextmetadatafilter="DateTimeOriginal|LicenseShortName|Artist|GPSLatitude|GPSLongitude",
)
photos = collections.defaultdict(dict)
stamps = {}


def place(m):
    try:
        return [
            round(float(m["GPSLatitude"]["value"]), 5),
            round(float(m["GPSLongitude"]["value"]), 5),
        ]
    except (KeyError, ValueError, TypeError):
        return None


def km(a, b):
    return 111.2 * math.hypot(a[0] - b[0], (a[1] - b[1]) * math.cos(math.radians(a[0])))


def spot(x):
    g = [p["gps"] for p in x if p.get("gps")]
    return sorted(g)[len(g) // 2] if g else None


def returns(big):
    """Sessions at a place where the photographer came back on another day."""
    S = [(spot(x), datetime.date.fromisoformat(x[0]["at"][:10])) for x in big]
    out = []
    for i, (a, d) in enumerate(S):
        if a:
            out += [
                (i, j)
                for j, (b, e) in enumerate(S)
                if j > i and b and abs((d - e).days) >= 2 and km(a, b) < 1
            ]
    return out


def read(r):
    n = 0
    for p in r.get("query", {}).get("pages", {}).values():
        for i in p.get("imageinfo", []):
            n += 1
            m = i["extmetadata"]
            g = lambda k: str(m.get(k, {}).get("value", ""))
            u = i["user"]
            d = g("DateTimeOriginal")
            a = clean(g("Artist")) or u.lower()
            if (
                "bot" in u.lower()
                or u.lower() in used_accounts | used
                or a in used
                or a in used_accounts
            ):
                continue
            if (
                i.get("width", 0) <= 1400
                or i.get("mime") != "image/jpeg"
                or not re.match(r"CC|Public", g("LicenseShortName"))
                or not i.get("thumburl")
            ):
                continue
            if not re.match(r"(19|20)\d\d-\d\d-\d\d \d\d:\d\d:\d\d$", d) or d.endswith("00:00:00"):
                continue
            try:
                datetime.datetime.fromisoformat(d)
            except ValueError:
                continue
            photos[u][p["title"]] = dict(
                at=d,
                author=a,
                url=i["thumburl"],
                licence=g("LicenseShortName"),
                title=p["title"],
                gps=place(m),
            )
            stamps.setdefault(u, i["timestamp"])
    return n


def listing(u, start, limit=500):
    """Many photos of one account with a single request."""
    r = q(
        action="query",
        list="allimages",
        aisort="timestamp",
        aiuser=u,
        aistart=start,
        ailimit=limit,
        aiprop="timestamp|user|mime|size|url|extmetadata",
    )
    pages = {}
    for x in r.get("query", {}).get("allimages", []):
        url = x["url"].split("?")[0]
        name = url.rsplit("/", 1)[1]
        if len(name) > 150 or "/commons/" not in url:
            continue
        x["thumburl"] = (
            url.replace(
                "https://upload.wikimedia.org/wikipedia/commons/",
                "https://thumb.wikimedia.org/wikipedia/commons/thumb/",
            )
            + "/1280px-"
            + name
        )
        x.setdefault("extmetadata", {})
        pages[x["title"]] = dict(title=x["title"], imageinfo=[x])
    read(dict(query=dict(pages=pages)))
    return len(r.get("query", {}).get("allimages", []))


def sessions(items):
    out = []
    last = None
    for p in sorted(items, key=lambda p: (p["at"], p["title"])):
        t = datetime.datetime.fromisoformat(p["at"])
        if last is None or t - last > datetime.timedelta(hours=3):
            out.append([])
        out[-1].append(p)
        last = t
    return out


def own(u):
    """Only the photos of the main author of this account."""
    c = collections.Counter(p["author"] for p in photos[u].values())
    a = c.most_common(1)[0][0]
    return a, [p for p in photos[u].values() if p["author"] == a]


def ready(u):
    if not photos[u]:
        return 0, 0
    s = sessions(own(u)[1])
    return sum(len(x) >= 4 for x in s), len({x[0]["at"][:10] for x in s if len(x) < 4})


def enough():
    return len(done) >= 20


terms = """wedding guests dancing|wedding family photo|birthday party family|birthday party friends|family reunion|family picnic|family dinner table|grandparents grandchildren|children playing home|kids birthday cake|christmas family|christmas dinner|new year party friends|graduation ceremony family|baptism family|first communion children|bar mitzvah|quinceanera|bride and groom|bridesmaids|baby shower|summer camp children|scouts camp group|school trip students|classroom children|prom students|friends beach|friends camping|barbecue friends|party friends night|house party|costume party|cosplay group|carnival costume people|folk dance group|amateur theatre actors|choir members|band members concert|youth football team|judo children|marathon runners finish|cycling group ride|hiking group summit|yoga class|cooking workshop participants|workshop participants group photo|meetup participants|conference speakers portrait|volunteers group|wikimania participants|wiki loves meetup people|students graduation caps|nurses hospital staff|farm family|village festival people|holi people|diwali family|eid family|ramadan iftar people|thanksgiving dinner|halloween kids|easter egg hunt children|mother and child|father and son|sisters|twins|toddler|elderly couple|couple portrait|selfie friends|group portrait|reception guests|award ceremony winners|parade children|street party neighbours""".split(
    "|"
)
done = [
    json.load(open("people_extra/" + f))
    for f in sorted(x for x in os.listdir("people_extra") if x.endswith(".json"))
]
authors = {d["author"] for d in done}
tried = {d["account"] for d in done} | set(
    json.load(open("tried.json")) if os.path.exists("tried.json") else []
)
for t in terms:
    if enough():
        break
    seen = {}
    r = q(
        action="query",
        generator="search",
        gsrsearch=f"{t} filetype:bitmap filemime:image/jpeg filew:>1400",
        gsrnamespace=6,
        gsrlimit=50,
        **P,
    )
    before = set(photos)
    read(r)
    fresh = [u for u in photos if u not in tried and photos[u]]
    for u in fresh:
        if enough():
            break
        tried.add(u)
        base = datetime.datetime.fromisoformat(stamps[u].replace("Z", "+00:00"))
        for n, days in enumerate((-30, 365, -730)):
            start = (base + datetime.timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
            listing(u, start)
            e, o = ready(u)
            if n == 0 and e < 2:
                break
            if e >= 8 and o >= 10:
                break
        a, items = own(u)
        e, o = ready(u)
        if e < 5 or o < 5 or a in authors:
            continue
        part = "people"
        rng = random.Random(a)
        s = sessions(items)
        big = [x for x in s if len(x) >= 4]
        rng.shuffle(big)
        pairs = returns(big)
        rng.shuffle(pairs)
        first = []
        for i, j in pairs:
            if len(set(first) | {i, j}) <= 4:
                first += [k for k in (i, j) if k not in first]
        big = ([big[k] for k in first] + [x for k, x in enumerate(big) if k not in first])[:8]

        def some(x):
            return sorted(rng.sample(x, min(len(x), rng.randint(4, 12))), key=lambda p: p["at"])

        events = [some(x) for x in big]
        days = {p["at"][:10] for x in big for p in x}
        alone = {}
        for x in s:
            if len(x) < 4 and x[0]["at"][:10] not in days:
                alone.setdefault(x[0]["at"][:10], rng.choice(x))
        alone = sorted(alone.values(), key=lambda p: p["at"])
        alone = rng.sample(alone, min(24, len(alone)))
        d = dict(
            id=len(done),
            author=a,
            account=u,
            part=part,
            events=events,
            alone=alone,
            returns=len(first),
        )
        v = shows_people(d)
        authors.add(a)
        print(f"{v} of 8 show people, tried {len(tried)}, kept {len(done)+(v>=4)}", flush=True)
        if v < 4:
            continue
        done.append(d)
        n = f'{d["id"]:02d}'
        json.dump(d, open(f"people_extra/{n}.json", "w"))
        w = f"photos/people/{n}"
        os.makedirs(w, exist_ok=True)
        miss = DL.all_of(
            [
                (p["url"], f"{w}/{m:02d}_{k:02d}.jpg")
                for m, e in enumerate(events + [[p] for p in alone])
                for k, p in enumerate(e)
            ]
        )
        open(w + ".done", "w").close()
        print(
            "  photos",
            sum(map(len, events)) + len(alone),
            "events",
            len(events),
            "missing",
            miss,
            flush=True,
        )
print("FINISHED", len(done), flush=True)
