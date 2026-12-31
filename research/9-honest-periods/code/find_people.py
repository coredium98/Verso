"""Finds the 60 people of the exam. Reads pages only, no photo. The functions are the ones of study 8."""

import csv
import importlib.util
import json
import os

from place import WORK

HERE = os.path.dirname(os.path.abspath(__file__))
WANTED = 60
spec = importlib.util.spec_from_file_location(
    "eight", HERE + "/../../8-age-of-a-face/code/find_people.py"
)
eight = importlib.util.module_from_spec(spec)
spec.loader.exec_module(eight)


def already_used():
    names = eight.seen_before()
    for part in ("people", "training", "children"):
        names |= {json.loads(l)["name"] for l in open(f"{WORK}study8/{part}.jsonl")}
    return names


def with_many_years(birth, page):
    """`with_years` of study 8, without the people who cannot have 12 years: it saves most of the questions."""
    ask = eight.ask
    r = ask(action="query", list="search", srnamespace=14, srlimit=500, sroffset=500 * page, srprop="", srsearch=f'incategory:"{birth} births"')  # fmt: skip
    names = [x["title"][9:] for x in r["query"]["search"] if "|" not in x["title"]]
    out = []
    for k in range(0, len(names), 50):
        titles = "|".join(f"Category:{n} by year" for n in names[k : k + 50])
        r = ask(action="query", titles=titles, prop="categoryinfo")
        out += [p["title"][9:-8] for p in r["query"]["pages"].values() if (p.get("categoryinfo") or {}).get("subcats", 0) >= 12]  # fmt: skip
    return sorted(out, key=lambda n: eight.H("order|" + n))


if __name__ == "__main__":
    eight.PACE = 1.0
    where, used = WORK + "study9/people.jsonl", already_used()
    have = [json.loads(l) for l in open(where)] if os.path.exists(where) else []
    used |= {d["name"] for d in have}
    births = sorted(range(1870, 1996), key=lambda y: eight.H(f"honest|{y}"))
    for page, birth in [(page, birth) for page in (0, 1) for birth in births]:
        kept = 0
        print("born in", birth, "page", page, flush=True)
        for name in with_many_years(birth, page) if len(have) < WANTED else []:
            if name in used or kept >= 4 or len(have) >= WANTED:
                continue
            years = eight.years_of(name, birth)
            if len(years) < 12 or years[-1] - years[0] < 25:
                continue
            photos = eight.photos_of(name, years, 12)
            if len(photos) < 9:
                continue
            kept += 1
            have.append(dict(name=name, birth=birth, kind="long", part="exam", photos=photos))
            with open(where, "a") as f:
                f.write(json.dumps(have[-1]) + "\n")
            print(len(have), birth, len(photos), photos[0]["year"], photos[-1]["year"], flush=True)
    print("FINISHED", len(have))
