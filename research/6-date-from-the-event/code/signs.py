"""How often the signs of a season are right: the rules of the app, and the month that the camera gave.

    python signs.py <g81.pkl|exam.pkl>"""

import datetime, pickle, sys
import numpy as np

NAMES = [x.strip() for x in open("prints/classes.txt")]
KEPT, SURE = 0.22, 0.7
SIGNS = {
    "snow": (("snow",), SURE, "December to March"),
    "Christmas": (
        ("christmas_tree", "christmas_decoration", "santa_claus"),
        KEPT,
        "December, January",
    ),
    "Halloween": (("jack_o_lantern",), KEPT, "October to November 7"),
}


def is_right(sign, day, south):
    if sign == "snow":
        return ((day.month + 5) % 12 + 1 if south else day.month) in (12, 1, 2, 3)
    if sign == "Christmas":
        return day.month in (12, 1)
    return day.month == 10 or (day.month == 11 and day.day <= 7)


found = {sign: [] for sign in SIGNS}
usual = {sign: [] for sign in SIGNS}
for l in pickle.load(open(sys.argv[1], "rb")):
    for i, number in enumerate(l["day"]):
        day, gps, sure = datetime.date.fromordinal(int(number)), l["gps"][i], l["classes"][i]
        # The app keeps the 14 surest labels.
        kept = {NAMES[k] for k in np.argsort(-sure)[:14] if sure[k] >= KEPT}
        for sign, (labels, limit, _) in SIGNS.items():
            right = is_right(sign, day, bool(gps and gps[0] < 0))
            usual[sign].append(right)
            if any(sure[NAMES.index(x)] >= limit and (x in kept or limit > KEPT) for x in labels):
                found[sign].append((l["name"], right, str(day)))
for sign, seen in found.items():
    right = sum(ok for _, ok, _ in seen)
    print(
        f"{sign:10s} {len(seen):3d} photos of {len({w for w, _, _ in seen}):2d} people, {right} in {SIGNS[sign][2]}"
        f" ({100 * right / max(1, len(seen)):.0f} %; all photos: {100 * np.mean(usual[sign]):.0f} %)"
    )
    print("   elsewhere:", ", ".join(f"{w} {d}" for w, ok, d in seen if not ok) or "none")
