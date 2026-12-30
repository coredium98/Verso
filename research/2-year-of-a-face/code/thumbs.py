"""Small portraits: asks for the reduced image (500 px) instead of the original."""

import sys, json, glob
from commons import q

F = {f: json.load(open(f)) for f in sorted(glob.glob("people/*.json"))}
T = {p["title"]: p for d in F.values() for p in d["photos"] if "thumb." not in p["url"]}
for width in (960, 500):
    t = [k for k, p in T.items() if "thumb." not in p["url"]]
    for k in range(0, len(t), 50):
        for p in (
            q(
                action="query",
                titles="|".join(t[k : k + 50]),
                prop="imageinfo",
                iiprop="url|size",
                iiurlwidth=width,
            )
            .get("query", {})
            .get("pages", {})
            .values()
        ):
            for i in p.get("imageinfo", []):
                if i["width"] > width and p["title"] in T:
                    T[p["title"]]["url"] = i["thumburl"]
for f, d in F.items():
    json.dump(d, open(f, "w"))
print(
    "small",
    len(T),
    "still original",
    sum("thumb." not in p["url"] for p in T.values()),
    next(iter(T.values()))["url"][:60],
)
