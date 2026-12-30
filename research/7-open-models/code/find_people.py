"""Finds public figures for the face part: recent ones, and ones with photos over many years.

One JSON file per person. Everybody is 18 or older on every photo, and nobody comes from study 2."""

import csv
import hashlib
import html
import json
import os
import re
import sys
import time

from commons import q
from place import WORK

HOME = WORK + "study7/faces/"
NOT_A_PHOTO = (
    r"(?i)signature|statue|bust|stamp|grave|painting|drawing|poster|logo|coin|book|plaque|medal"
)
WANTED = {"train": 15, "exam": 30}
H = lambda t: int(hashlib.sha256(t.encode()).hexdigest(), 16) / 2**256
used = {
    r["name"]
    for r in csv.DictReader(open(os.path.dirname(__file__) + "/../../2-year-of-a-face/photos.csv"))
}
os.makedirs(HOME + "people", exist_ok=True)
have = [json.load(open(f"{HOME}people/{f}")) for f in sorted(os.listdir(HOME + "people"))]


def part_of(name):
    return "train" if H("open-models|" + name) < 1 / 3 else "exam"


def full(kind, part):
    return sum(d["kind"] == kind and d["part"] == part for d in have) >= WANTED[part]


def born(year):
    r = q(action="query", list="search", srnamespace=14, srlimit=500, srprop="",
          srsearch=f'incategory:"{year} births"')  # fmt: skip
    names = [x["title"][9:] for x in r.get("query", {}).get("search", [])]
    return sorted(
        (n for n in names if n not in used and "|" not in n), key=lambda n: H("order|" + n)
    )


def with_years(names):
    """People whose category is also sorted by year. 50 questions in one."""
    out = []
    for k in range(0, len(names), 50):
        titles = "|".join(f"Category:{n} by year" for n in names[k : k + 50])
        r = q(action="query", titles=titles, prop="categoryinfo")
        for p in r.get("query", {}).get("pages", {}).values():
            if "missing" not in p and p.get("categoryinfo", {}).get("subcats", 0) >= 4:
                out.append(p["title"][9:-8])
    return sorted(out, key=lambda n: H("order|" + n))


def years_of(name):
    r = q(action="query", list="categorymembers", cmtype="subcat", cmlimit=500,
          cmtitle=f"Category:{name} by year")  # fmt: skip
    m = (re.match(re.escape(f"Category:{name} in ") + r"(1[89]\d\d|20\d\d)$", x["title"])
         for x in r.get("query", {}).get("categorymembers", []))  # fmt: skip
    return sorted(int(x[1]) for x in m if x)


def spread(years, n=12):
    if len(years) <= n:
        return years
    return sorted({years[round(k * (len(years) - 1) / (n - 1))] for k in range(n)})


def photos_of(name, years):
    """Up to 14 photos, spread over the years. One question for everything."""
    where = "|".join(f"{name} in {y}" for y in years)
    r = q(action="query", generator="search", gsrnamespace=6, gsrlimit=50,
          gsrsort="random",
          gsrsearch=f'incategory:"{where}" filemime:image/jpeg', prop="imageinfo|categories",
          cllimit=500, iiurlwidth=1280, iiprop="url|size|mime|extmetadata",
          iiextmetadatafilter="LicenseShortName")  # fmt: skip
    found = {y: [] for y in years}
    for p in r.get("query", {}).get("pages", {}).values():
        i = p.get("imageinfo", [{}])[0]
        licence = str(i.get("extmetadata", {}).get("LicenseShortName", {}).get("value", ""))
        at = [
            y
            for y in years
            if any(c["title"] == f"Category:{name} in {y}" for c in p.get("categories", []))
        ]
        if (
            len(at) == 1
            and min(i.get("width", 0), i.get("height", 0)) >= 500
            and i.get("thumburl")
            and re.match(r"CC|Public", licence)
            and not re.search(NOT_A_PHOTO, p["title"])
        ):
            found[at[0]].append(
                dict(title=p["title"], url=i["thumburl"], year=at[0], licence=licence)
            )
    out = []
    for l in found.values():
        l.sort(key=lambda p: H("photo|" + p["title"]))
    while len(out) < 14 and any(found.values()):
        out += [l.pop() for l in found.values() if l]
    return sorted(out[:14], key=lambda p: p["year"])


def look(kind, births, fits):
    for year in births:
        if full(kind, "train") and full(kind, "exam"):
            return
        kept = 0
        for name in with_years(born(year)):
            part = part_of(name)
            if kept >= 8 or full(kind, part) or any(d["name"] == name for d in have):
                continue
            years = fits(year, years_of(name))
            if not years:
                continue
            photos = photos_of(name, spread(years))
            if len(photos) < 7 or len({p["year"] for p in photos}) < 4:
                continue
            kept += 1
            d = dict(id=len(have), name=name, birth=year, kind=kind, part=part, photos=photos)
            have.append(d)
            json.dump(d, open(f"{HOME}people/{d['id']:03d}.json", "w"))
            print(
                len(have),
                kind,
                part,
                len(photos),
                "photos",
                photos[0]["year"],
                photos[-1]["year"],
                flush=True,
            )


def recent(birth, years):
    years = [y for y in years if y >= max(2017, birth + 19)]
    return years if len(years) >= 4 else []


def long_life(birth, years):
    years = [y for y in years if y >= birth + 19]
    return years if len(years) >= 6 and years[-1] - years[0] >= 25 else []


look("recent", range(1996, 2003), recent)
look("long", [1920 + (k * 7) % 46 for k in range(46)], long_life)
open(HOME + "people.done", "w").close()
print("FINISHED", len(have))
