"""Clear signs of a season: SigLIP 2 with fixed words, against the labels of Vision that the app uses.

python3 signs.py <g81.pkl|exam file> [limits.json]    without limits, looks for them"""

import datetime
import json
import pickle
import sys

from words import *

HERE = WORK + "study2/"
NAMES = [x.strip() for x in open(HERE + "prints/classes.txt")]
LABELS = {
    "Christmas": (("christmas_tree", "christmas_decoration", "santa_claus"), 0.22),
    "Halloween": (("jack_o_lantern",), 0.22),
    "snow": (("snow",), 0.7),
}
SEASONS = ("winter", "spring", "summer", "autumn")


def right(sign, day, south):
    month = (day.month + 5) % 12 + 1 if south else day.month
    if sign == "snow":
        return month in (11, 12, 1, 2, 3, 4)
    if sign == "Christmas":
        return day.month in (12, 1)
    if sign == "Halloween":
        return day.month == 10 or (day.month == 11 and day.day <= 7)
    return SEASONS[month % 12 // 3] == sign


def collect(path):
    """One line for each photo: owner, day, south, vector, labels of Vision."""
    out = []
    for l in pickle.load(open(path, "rb")):
        z = np.load(f"{WORK}study7/vectors/{l['name']}.int8.npz")
        at = {n: i for i, n in enumerate(z["names"])}
        for i, f in enumerate(l["files"]):
            gps = l["gps"][i]
            day = datetime.date.fromordinal(int(l["day"][i]))
            v = z["whole"][at[os.path.basename(f)[:-4]]]
            out.append((l["name"], day, bool(gps and gps[0] < 0), v, l["classes"][i], f))
    return out


def count(name, chosen, photos, sign):
    ok = [right(sign, photos[i][1], photos[i][2]) for i in chosen]
    owners = {photos[i][0] for i in chosen}
    usual = np.mean([right(sign, p[1], p[2]) for p in photos])
    print(
        f"  {name:9s} {sum(ok):4d} right of {len(ok):4d} ({100*np.mean(ok) if ok else 0:.0f} %), {len(owners)} people. Any photo: {100*usual:.0f} %"
    )


if __name__ == "__main__":
    photos = collect(sys.argv[1])
    limits = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
    look = not limits
    s = scores(np.stack([p[3] for p in photos]))
    top = {k: np.max([s[x] for x in SEASONS], 0) for k in ("season",)}["season"]
    print(len(photos), "photos,", len({p[0] for p in photos}), "people")
    for sign in ("Christmas", "Halloween", "snow", *SEASONS):
        x = s[sign].copy()
        if sign in SEASONS:
            x[x < top] = -1
        if look:
            order = np.argsort(-x)
            ok = np.array([right(sign, photos[i][1], photos[i][2]) for i in order])
            share = np.cumsum(ok) / np.arange(1, len(ok) + 1)
            good = np.flatnonzero((share >= 0.95) & (np.arange(len(ok)) >= 4) & (x[order] >= 0))
            # The lowest limit with 95 % right, and at least five photos. Never below the ordinary things.
            limits[sign] = float(x[order[good[-1]]]) if len(good) else None
        print(sign, "limit", limits[sign])
        if limits[sign] is not None:
            count("SigLIP 2", np.flatnonzero(x >= limits[sign]), photos, sign)
        for t in (0.0, 0.01, 0.02, 0.03, 0.04) if look else ():
            count(f"  > {t}", np.flatnonzero(x > t), photos, sign)
        if sign in LABELS:
            names, sure = LABELS[sign]
            k = [NAMES.index(n) for n in names]
            count(
                "Vision", [i for i, p in enumerate(photos) if p[4][k].max() >= sure], photos, sign
            )
    if look:
        json.dump(limits, open(WORK + "study7/limits.json", "w"))
