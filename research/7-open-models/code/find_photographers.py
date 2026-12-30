"""Finds the photographers of the exam. Same way as study 3, with new words. Nobody was used before."""

from place import WORK
import sys, os, re, html, hashlib, random, datetime, json, collections

os.chdir(WORK + "study7")
from commons import q

clean = (
    lambda t: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", t or ""))).strip().lower()
)
os.makedirs("people", exist_ok=True)
used_accounts = {
    u.lower()
    for u in json.load(open("../used_photographers.json"))
    + json.load(open("../new_photographers.json"))
}
# Authors behind the photos that were already used (some came through bots).
import glob, math

used = set(json.load(open("../study/used_authors.json")))
for f in glob.glob("../study/people/*.json") + glob.glob("../study2/people*/*.json"):
    d = json.load(open(f))
    used |= {d["author"]}
    used_accounts.add(d["account"].lower())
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
    return len(done) >= 40


terms = """family picnic park|grandparents garden|village fair people|birthday party family|christmas tree living room|christmas market people|snow winter walk|sledding children|pumpkin halloween porch|carnival costume people|camping tent family|lake swimming people|road trip roadside|farm animals visit|apple picking orchard|graduation ceremony students|wedding guests|baptism family|retirement party|school reunion|train station travellers|harbour walk people|old town tourists|museum visitors hall|waterfall hikers|mountain summit group|forest mushroom picking|river boat trip|bicycle tour group|marathon runners local|football match amateur|ice hockey children|horse riding lesson|dog walking beach|cat window home|house renovation|garden spring flowers|autumn leaves park|winter village snow|fireworks crowd|street musicians|open air theatre|folk dance group|craft fair stall|vegetable market stall|street food vendor|restaurant dinner table|bakery shop window|library reading room|science fair students|scout camp|volunteers cleaning beach|tree planting volunteers|fire station open day|airshow spectators|vintage tractor meeting|railway museum visit|ferry deck passengers|desert trip group|temple visitors|pilgrimage walkers|church choir|new year celebration people|lantern parade|kite festival|balloon festival|sand castle beach|zoo family|aquarium visitors|playground park|canal boats|bridge walk city|rainy street umbrellas|sunrise mountain camp|vineyard harvest people|cheese maker|fishing pier|harbour fishermen nets|glass blower|blacksmith forge|knitting circle|quilting exhibition|flea market|antique fair|chess players park|petanque players|tai chi park|yoga outdoors|street art painting mural|community garden|bird ringing|butterfly garden|botanical excursion|geology excursion|cave visitors|archaeological dig volunteers|reenactment camp|medieval fair|harvest thanksgiving parade|st patrick parade|chinese new year parade|holi festival people|songkran people|ramadan market""".split(
    "|"
)
done = [json.load(open("people/" + f)) for f in sorted(os.listdir("people"))]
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
        part = "exam"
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
        authors.add(a)
        done.append(d)
        json.dump(d, open(f"people/{len(done)-1:02d}.tmp", "w"))
        os.rename(f"people/{len(done)-1:02d}.tmp", f"people/{len(done)-1:02d}.json")
        print(
            f"{len(done)} {part} events {len(events)} photos {sum(map(len,events))+len(alone)} tried {len(tried)}",
            flush=True,
        )
open("people.done", "w").write(str(len(done)))
print("FINISHED", collections.Counter(d["part"] for d in done), flush=True)
