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


def children():
    """People under 18 on the photo, adults today. See entry 10 of the amendments."""
    where = HOME + "children.jsonl"
    used = seen_before()
    for other in ("people-frozen", "training", "children"):
        if os.path.exists(f"{HOME}{other}.jsonl"):
            used |= {json.loads(l)["name"] for l in open(f"{HOME}{other}.jsonl")}
    found = sum(len(json.loads(l)["photos"]) for l in open(where)) if os.path.exists(where) else 0
    for birth in sorted(range(1900, LAST_BIRTH + 1), key=lambda y: H(f"child|{y}")):
        for name in with_years(birth):
            y = (
                [y for y in years_of(name, birth) if birth + 1 <= y < birth + 18]
                if name not in used
                else []
            )
            photos = photos_of(name, y, 4) if y else []
            if photos:
                h = H("children|" + name)
                part = "train" if h < 0.4 else "validation" if h < 0.55 else "exam"
                found += len(photos)
                with open(where, "a") as f:
                    f.write(
                        json.dumps(
                            dict(name=name, birth=birth, kind="child", part=part, photos=photos)
                        )
                        + "\n"
                    )
                print(found, part, birth, [p["year"] - birth for p in photos], flush=True)
        if found >= 260:
            break
    print("FINISHED children", found)


if __name__ == "__main__":
    {"years": years, "old": old, "children": children}[sys.argv[1]]()
