import json, subprocess, sys, collections

U = "https://commons.wikimedia.org/w/api.php"


def q(**k):
    a = [
        "curl",
        "-sG",
        "-A",
        "photo-grouping-evaluation/1.0 (https://github.com/coredium98/Verso)",
        U,
    ]
    for x, y in {**k, "format": "json"}.items():
        a += ["--data-urlencode", f"{x}={y}"]
    import time

    for wait in (7, 65, 120):
        time.sleep(wait)
        out = subprocess.run(a, capture_output=True, text=True).stdout
        if out.startswith("{"):
            return json.loads(out)
        print("server said:", out[:160].replace(chr(10), " "), file=sys.stderr)
    raise SystemExit("stopped: the server does not answer")


def subcats(c):
    return [
        x["title"]
        for x in q(action="query", list="categorymembers", cmtype="subcat", cmlimit=500, cmtitle=c)
        .get("query", {})
        .get("categorymembers", [])
    ]


def files(c, limit=100):
    r = q(
        action="query",
        generator="categorymembers",
        gcmtype="file",
        gcmlimit=limit,
        gcmtitle=c,
        prop="imageinfo",
        iiprop="url|size|mime|user|extmetadata",
        iiurlwidth=1280,
        iiextmetadatafilter="DateTimeOriginal|LicenseShortName|Artist",
    )
    return list(r.get("query", {}).get("pages", {}).values())
