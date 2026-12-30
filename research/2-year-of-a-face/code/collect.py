"""Finds public figures with photos over many years. One JSON file per person."""

from place import WORK
import sys, os, re, json, hashlib, html

os.chdir(WORK + "faces")
from commons import q as ask
import time


def q(**k):
    """The search is sometimes too busy: wait, then ask again."""
    for pause in (0, 60, 120, 300, 600):
        time.sleep(pause)
        r = ask(**k)
        if "error" not in r:
            return r
        print("server said", r["error"].get("code"), flush=True)
    raise SystemExit("STOPPED server busy")


H = lambda t: int(hashlib.sha256(t.encode()).hexdigest(), 16) / 2**256
metas = {x["title"] for x in json.load(open("metas.json"))["query"]["search"]}
for off in (500, 1000):
    if not os.path.exists(f"metas-{off}.json"):
        json.dump(
            q(
                action="query",
                list="search",
                srnamespace=14,
                srlimit=500,
                sroffset=off,
                srprop="",
                srsearch='intitle:"by year by name"',
            ),
            open(f"metas-{off}.json", "w"),
        )
    metas |= {x["title"] for x in json.load(open(f"metas-{off}.json"))["query"]["search"]}
metas = sorted(
    (m for m in metas if re.match(r"Category:(Women|Men) of .* by year by name$", m)),
    key=lambda m: H("list|" + m),
)
print("lists", len(metas), flush=True)
done = [json.load(open("people/" + f)) for f in sorted(os.listdir("people"))]
names = {d["name"] for d in done}
lists = {d["list"] for d in done}


def part(n):
    h = H("part|" + n)
    return "train" if h < 0.35 else "validation" if h < 0.55 else "test"


def years_of(n):
    out = {}
    for x in (
        q(
            action="query",
            list="categorymembers",
            cmtype="subcat",
            cmlimit=500,
            cmtitle=f"Category:{n} by year",
        )
        .get("query", {})
        .get("categorymembers", [])
    ):
        m = re.match(re.escape(f"Category:{n} in ") + r"(1[89]\d\d|20\d\d)$", x["title"])
        if m:
            out[int(m[1])] = x["title"]
    return out


def photos_of(n, years):
    found = {}
    ys = sorted(years)
    if len(ys) > 24:
        ys = sorted(ys, key=lambda y: H(f"{n}|{y}"))[:24]
        ys.sort()
    for k in range(0, len(ys), 8):
        part_ = ys[k : k + 8]
        r = q(
            action="query",
            generator="search",
            gsrnamespace=6,
            gsrlimit=50,
            gsrsearch='incategory:"' + "|".join(years[y][9:] for y in part_) + '" filemime:jpeg',
            prop="imageinfo|categories",
            cllimit=500,
            clcategories="|".join(years[y] for y in part_),
            iiprop="url|size|mime|extmetadata",
            iiurlwidth=1280,
            iiextmetadatafilter="DateTimeOriginal|LicenseShortName",
        )
        for p in r.get("query", {}).get("pages", {}).values():
            c = [y for y in part_ if any(x["title"] == years[y] for x in p.get("categories", []))]
            for i in p.get("imageinfo", []):
                g = lambda key: str(i.get("extmetadata", {}).get(key, {}).get("value", ""))
                own = re.search(
                    r"\b(1[89]\d\d|20\d\d)\b", re.sub("<[^>]+>", " ", g("DateTimeOriginal"))
                )
                if (
                    len(c) != 1
                    or i.get("mime") != "image/jpeg"
                    or i.get("width", 0) < 500
                    or not re.match(r"CC|Public", g("LicenseShortName"))
                ):
                    continue
                if own and int(own[1]) != c[0]:
                    continue
                if re.search(
                    r"statue|bust|stamp|grave|signature|poster|book|painting|drawing|letter|monument|cartoon",
                    p["title"],
                    re.I,
                ):
                    continue
                found.setdefault(c[0], []).append(
                    dict(
                        year=c[0],
                        title=p["title"],
                        url=i.get("thumburl") or i["url"],
                        licence=g("LicenseShortName"),
                    )
                )
    return [min(v, key=lambda p: H(p["title"])) for y, v in sorted(found.items())]


for m in metas:
    if len(done) >= 48:
        break
    if m in lists:
        continue
    who = [
        x["title"][9:-8]
        for x in q(action="query", list="categorymembers", cmtype="subcat", cmlimit=500, cmtitle=m)
        .get("query", {})
        .get("categorymembers", [])
        if x["title"].endswith(" by year")
    ]
    who = sorted((n for n in who if n not in names), key=lambda n: H("person|" + n))[:100]
    big = []
    for k in range(0, len(who), 50):
        r = (
            q(
                action="query",
                titles="|".join(f"Category:{n} by year" for n in who[k : k + 50]),
                prop="categoryinfo",
            )
            .get("query", {})
            .get("pages", {})
            .values()
        )
        big += [p["title"][9:-8] for p in r if p.get("categoryinfo", {}).get("subcats", 0) >= 12]
    tried = 0
    for n in sorted(big, key=lambda n: H("person|" + n))[:5]:
        tried += 1
        years = years_of(n)
        if len(years) < 12 or max(years) - min(years) < 25:
            continue
        ph = photos_of(n, years)
        if len(ph) < 12 or ph[-1]["year"] - ph[0]["year"] < 25:
            continue
        b = [
            int(x["title"][9:13])
            for p in q(action="query", titles=f"Category:{n}", prop="categories", cllimit=500)
            .get("query", {})
            .get("pages", {})
            .values()
            for x in p.get("categories", [])
            if re.match(r"Category:\d{4} births$", x["title"])
        ]
        d = dict(id=len(done), name=n, list=m, part=part(n), birth=b[0] if b else None, photos=ph)
        json.dump(d, open(f"people/{d['id']:02d}.json", "w"))
        done.append(d)
        names.add(n)
        print(
            d["id"],
            d["part"],
            "photos",
            len(ph),
            ph[0]["year"],
            ph[-1]["year"],
            "birth known",
            bool(b),
            flush=True,
        )
        break
    else:
        print("  none in", m[9:-16], len(who), len(big), flush=True)
open("people.done", "w").write(str(len(done)))
print("FINISHED", len(done), flush=True)
