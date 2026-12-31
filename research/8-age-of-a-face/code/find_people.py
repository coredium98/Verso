"""Finds the people of the study. Reads pages only, no photo.

python3 find_people.py years      public figures with a category for each year: people.jsonl
python3 find_people.py old        people for training, young on old photos: training.jsonl
python3 find_people.py children   people under 18 on the photo, adults today: children.jsonl

One question at a time, slowly. What was found is kept, so it can be stopped and started again."""

import csv
import glob
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from place import WORK

HOME = WORK + "study8/"
HERE = os.path.dirname(os.path.abspath(__file__))
AGENT = "photo-dating-evaluation/1.0 (https://github.com/coredium98/Verso)"
PACE = 1.5
LAST_BIRTH = 2007  # Everyone is an adult today.
NOT_A_PHOTO = (
    r"(?i)signature|statue|bust\b|stamp|grave|paint|drawing|poster|logo|coin|book|plaque|medal|"
    r"engraving|litho|sketch|miniature|sculpture|cartoon|caricature|icon\b|fresco|mosaic|relief|"
    r"watercolou?r|\boil\b|canvas|etching|woodcut|before treatment|disease|patient|anorexia|syndrome|"
    r"post.?mortem|deceased|corpse"
)
WANTED = {("long", "validation"): 25, ("long", "exam"): 60, ("short", "exam"): 40}
H = lambda t: int(hashlib.sha256(t.encode()).hexdigest(), 16) / 2**256


def ask(host="commons.wikimedia.org", **k):
    k |= {"format": "json", "maxlag": 5}
    url = f"https://{host}/w/api.php"
    for wait in (PACE, 30, 90, 300):
        time.sleep(wait)
        try:
            request = urllib.request.Request(
                url, urllib.parse.urlencode(k).encode(), {"User-Agent": AGENT}
            )
            answer = json.load(urllib.request.urlopen(request, timeout=60))
        except urllib.error.HTTPError as e:
            print("asked to wait:", e.code, e.headers.get("Retry-After"), host, flush=True)
            time.sleep(int(e.headers.get("Retry-After") or 0))
            continue
        except (OSError, ValueError) as e:
            print("no answer:", type(e).__name__, host, flush=True)
            continue
        if "error" not in answer:
            return answer
        if answer["error"].get("code") not in (
            "maxlag",
            "cirrussearch-too-busy-error",
            "ratelimited",
        ):
            sys.exit(f"refused: {answer['error']}")
        print("asked to wait:", answer["error"]["code"], host, flush=True)
    sys.exit("stopped: the server does not answer")


def part_of(name):
    """Fixed before looking at anything. Children also serve for training."""
    return "validation" if H("age-of-a-face|" + name) < 0.3 else "exam"


def seen_before():
    names = {r["name"] for r in csv.DictReader(open(HERE + "/../../2-year-of-a-face/photos.csv"))}
    return names | {
        json.load(open(f))["name"] for f in glob.glob(WORK + "study7/faces/people/*.json")
    }


def good(page):
    """The address, size and license of a photo that can be used."""
    i = page.get("imageinfo", [{}])[0]
    # An empty answer is a list, not a dictionary.
    licence = str((i.get("extmetadata") or {}).get("LicenseShortName", {}).get("value", ""))
    fits = min(i.get("width", 0), i.get("height", 0)) >= 300 and i.get("mime") == "image/jpeg"
    if (
        fits
        and re.match(r"CC|Public|No restr", licence)
        and not re.search(NOT_A_PHOTO, page["title"])
    ):
        return dict(title=page["title"], url=i.get("thumburl") or i["url"], licence=licence)


PICTURE = dict(iiurlwidth=1280, iiprop="url|size|mime|extmetadata",
               iiextmetadatafilter="LicenseShortName")  # fmt: skip


def with_years(year):
    """People born in `year` whose category is also sorted by year."""
    r = ask(action="query", list="search", srnamespace=14, srlimit=500, srprop="",
            srsearch=f'incategory:"{year} births"')  # fmt: skip
    names = [x["title"][9:] for x in r["query"]["search"] if "|" not in x["title"]]
    out = []
    for k in range(0, len(names), 50):
        titles = "|".join(f"Category:{n} by year" for n in names[k : k + 50])
        r = ask(action="query", titles=titles, prop="categoryinfo")
        out += [p["title"][9:-8] for p in r["query"]["pages"].values()
                if (p.get("categoryinfo") or {}).get("subcats", 0) >= 4]  # fmt: skip
    return sorted(out, key=lambda n: H("order|" + n))


def years_of(name, birth):
    r = ask(action="query", list="categorymembers", cmtype="subcat", cmlimit=500,
            cmtitle=f"Category:{name} by year")  # fmt: skip
    found = (re.fullmatch(re.escape(f"Category:{name} in ") + r"(1[89]\d\d|20\d\d)", x["title"])
             for x in r["query"]["categorymembers"])  # fmt: skip
    return sorted(y for y in (int(m[1]) for m in found if m) if birth <= y <= birth + 95)


def photos_of(name, years, most):
    """One photo for each year, spread over the life. Young years come first: they are rare."""
    if len(years) > 24:
        years = sorted({years[round(k * (len(years) - 1) / 23)] for k in range(24)})
    where = "|".join(f"{name} in {y}" for y in years)
    r = ask(action="query", generator="search", gsrnamespace=6, gsrlimit=50, gsrsort="random",
            gsrsearch=f'incategory:"{where}" filemime:image/jpeg', prop="imageinfo|categories",
            cllimit=500, **PICTURE)  # fmt: skip
    found = {}
    for p in sorted(
        ((r.get("query") or {}).get("pages") or {}).values(), key=lambda p: H(p["title"])
    ):
        at = [
            y
            for y in years
            if any(c["title"] == f"Category:{name} in {y}" for c in p.get("categories", []))
        ]
        photo = good(p)
        if photo and len(at) == 1:
            found.setdefault(at[0], photo | {"year": at[0]})
    kept = sorted(found)
    if len(kept) > most:
        kept = sorted({kept[round(k * (len(kept) - 1) / (most - 1))] for k in range(most)})
    return [found[y] for y in kept]


def years():
    where, used = HOME + "people.jsonl", seen_before()
    have = [json.loads(l) for l in open(where)] if os.path.exists(where) else []
    done = {d["name"] for d in have}
    left = lambda kind, part: WANTED.get((kind, part), 0) - sum(
        d["kind"] == kind and d["part"] == part for d in have
    )
    births = sorted(range(1915, 1999), key=lambda y: H(f"birth|{y}"))
    for birth in births:
        kept = 0
        for name in with_years(birth):
            part = part_of(name)
            open_kinds = [k for k in ("long", "short") if left(k, part) > 0]
            if name in used or name in done or not open_kinds or kept >= 5:
                continue
            y = years_of(name, birth)
            is_long = len(y) >= 12 and y[-1] - y[0] >= 25
            kind = "long" if is_long and "long" in open_kinds else "short"
            if kind not in open_kinds or len(y) < 4:
                continue
            photos = photos_of(name, y, 12 if kind == "long" else 4)
            if len(photos) < (9 if kind == "long" else 3):
                continue
            kept += 1
            have.append(dict(name=name, birth=birth, kind=kind, part=part, photos=photos))
            with open(where, "a") as f:
                f.write(json.dumps(have[-1]) + "\n")
            print(len(have), kind, part, birth, len(photos), flush=True)
        if not any(left(*k) > 0 for k in WANTED):
            break
    print("FINISHED people", len(have))


def old():
    """Asked for in entry 7 of the amendments. Runs after `years`, so that it takes nobody from the exam."""
    where = HOME + "training.jsonl"
    used = seen_before() | {json.loads(l)["name"] for l in open(HOME + "people.jsonl")}
    have = [json.loads(l) for l in open(where)] if os.path.exists(where) else []
    used |= {d["name"] for d in have}
    for birth in sorted(range(1890, 1951), key=lambda y: H(f"old|{y}")):
        kept = 0
        for name in with_years(birth):
            if name in used or kept >= 3 or len(have) >= 60:
                continue
            y = [y for y in years_of(name, birth) if y < 1990 and y < birth + 50]
            photos = photos_of(name, y, 6) if len(y) >= 3 else []
            if len(photos) >= 3:
                kept += 1
                have.append(dict(name=name, birth=birth, kind="old", part="train", photos=photos))
                with open(where, "a") as f:
                    f.write(json.dumps(have[-1]) + "\n")
                print(len(have), "old train", birth, len(photos), flush=True)
    print("FINISHED old", len(have))


def year_in(claims, what):
    for s in claims.get(what, []):
        value = (s["mainsnak"].get("datavalue") or {}).get("value") or {}
        if value.get("precision", 0) >= 9 and value.get("time", "").startswith("+"):
            return int(value["time"][1:5])


def children():
    """From the structured data of Commons: who is on the photo, and when. The birth is on Wikidata."""
    where, used = HOME + "children.jsonl", seen_before()
    births, files, kept = {}, set(), 0
    words = ("portrait", "child", "boy", "girl", "young", "school", "junior", "youth", "family", "prince",
             "princess", "aged", "daughter", "son", "actor", "swimmer", "gymnast", "tennis", "skater", "chess")  # fmt: skip
    for word in words:
        for order in (
            ("create_timestamp_desc", "create_timestamp_asc") if word == "portrait" else ("random",)
        ):
            for offset in range(0, 10000 if word == "portrait" else 3000, 500):
                r = ask(action="query", list="search", srnamespace=6, srlimit=500, sroffset=offset,
                        srsort=order, srprop="",
                        srsearch=f"haswbstatement:P180 haswbstatement:P571 filemime:image/jpeg {word}")  # fmt: skip
                hits = [x for x in r["query"]["search"] if x["title"] not in files]
                files |= {x["title"] for x in hits}
                hits = [x for x in hits if not re.search(NOT_A_PHOTO, x["title"])]
                about = []
                for k in range(0, len(hits), 50):
                    e = ask(
                        action="wbgetentities",
                        ids="|".join(f"M{x['pageid']}" for x in hits[k : k + 50]),
                    )
                    for x in e["entities"].values():
                        c = x.get("statements") or {}
                        who = (
                            [
                                s["mainsnak"]["datavalue"]["value"]["id"]
                                for s in c.get("P180", [])
                                if "datavalue" in s["mainsnak"]
                            ]
                            if c
                            else []
                        )
                        year = year_in(c, "P571") if c else None
                        if who and year:
                            about.append((x["title"], who, year))
                new = sorted({q for _, who, _ in about for q in who} - set(births))
                for k in range(0, len(new), 50):
                    e = ask(
                        "www.wikidata.org",
                        action="wbgetentities",
                        ids="|".join(new[k : k + 50]),
                        props="claims|labels",
                        languages="en",
                    )
                    for q, x in e["entities"].items():
                        label = (x.get("labels") or {}).get("en", {}).get("value", q)
                        births[q] = (year_in(x.get("claims") or {}, "P569"), label)
                young = {}
                for title, who, year in about:
                    known = [(q, *births[q]) for q in who if births.get(q, (None,))[0]]
                    if (
                        len(known) == 1
                        and known[0][1] <= LAST_BIRTH
                        and 0 <= year - known[0][1] < 18
                        and year >= 1850
                    ):
                        young[title] = dict(
                            who=known[0][0], name=known[0][2], birth=known[0][1], year=year
                        )
                for k in range(0, len(young), 50):
                    r = ask(
                        action="query",
                        titles="|".join(list(young)[k : k + 50]),
                        prop="imageinfo",
                        **PICTURE,
                    )
                    for p in r["query"]["pages"].values():
                        photo = good(p)
                        if photo and young[p["title"]]["name"] not in used:
                            kept += 1
                            with open(where, "a") as f:
                                f.write(json.dumps(young[p["title"]] | photo) + "\n")
                print(
                    word, offset, len(files), "files read,", kept, "photos of children", flush=True
                )
                if len(r["query"].get("search", [])) == 0 and not hits:
                    break
    print("FINISHED children", kept)


if __name__ == "__main__":
    {"years": years, "old": old, "children": children}[sys.argv[1]]()
