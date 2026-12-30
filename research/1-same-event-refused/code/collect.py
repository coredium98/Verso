"""Finds new photographers. Writes one JSON file per photographer, so the download can follow."""

from place import WORK
import sys, os, re, html, hashlib, random, datetime, json, collections

os.chdir(WORK + "study")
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
if os.path.exists("used_authors.json"):
    used = set(json.load(open("used_authors.json")))
else:
    titles = [p[3] for e in json.load(open("../events.json")) for p in e["photos"]] + [
        p[3] for l in json.load(open("../libraries.json")) for e in l for p in e
    ]
    used = set()
    for k in range(0, len(titles), 50):
        r = q(
            action="query",
            titles="|".join(titles[k : k + 50]),
            prop="imageinfo",
            iiprop="user|extmetadata",
            iiextmetadatafilter="Artist",
        )
        for p in r.get("query", {}).get("pages", {}).values():
            for i in p.get("imageinfo", []):
                used |= {
                    clean(i["extmetadata"].get("Artist", {}).get("value", "")),
                    i["user"].lower(),
                }
    used.discard("")
    json.dump(sorted(used), open("used_authors.json", "w"))
print("authors already used", len(used), flush=True)
P = dict(
    prop="imageinfo",
    iiprop="url|size|mime|user|timestamp|extmetadata",
    iiurlwidth=1280,
    iiextmetadatafilter="DateTimeOriginal|LicenseShortName|Artist",
)
photos = collections.defaultdict(dict)
stamps = {}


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
                at=d, author=a, url=i["thumburl"], licence=g("LicenseShortName"), title=p["title"]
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


terms = """family picnic|birthday party|wedding guests|children playground|christmas market people|people at the beach|hiking friends|school trip|garden party|people on boat trip|village festival|carnival parade people|grandfather portrait|baby portrait|dinner with friends|camping tent|cycling tour people|dog walking owner|farm family|wikipedia meetup|concert crowd|street food vendor|people in snow|fishing people|market women|university students|church ceremony people|horse riding people|sports club team|people workshop crafts|museum visitors|dance performance|marathon runners|family house garden|people swimming pool|train trip passengers|tourists temple|old man portrait street|cooking class|easter celebration people""".split(
    "|"
)
done = [json.load(open("people/" + f)) for f in sorted(os.listdir("people"))]
authors = {d["author"] for d in done}
tried = {d["account"] for d in done}
for t in terms:
    if len(done) >= 40:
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
        if len(done) >= 40:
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
        h = int(hashlib.sha256(("verso-2026-12-29|" + a).encode()).hexdigest(), 16) / 2**256
        part = "train" if h < 0.35 else "validation" if h < 0.60 else "test"
        rng = random.Random(a)
        s = sessions(items)
        big = [x for x in s if len(x) >= 4]
        rng.shuffle(big)
        big = big[:8]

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
        d = dict(id=len(done), author=a, account=u, part=part, events=events, alone=alone)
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
