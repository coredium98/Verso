"""Does what is seen tell the time of year? Training photographers only; the true month comes from the camera."""

from pairs import *
import datetime

names = [x.strip() for x in open(HERE + "seen/classes.txt")]
M = []
C = []
W = []
LT = []
for part in ("dev", "train", "people"):
    for name, root, f in people_of(part):
        l = load(name, root, f)
        if not l:
            continue
        d = json.load(open(f))
        at = {
            f"{m:02d}_{k:02d}": p
            for m, e in enumerate(d["events"] + [[p] for p in d["alone"]])
            for k, p in enumerate(e)
        }
        for i, x in enumerate(l["files"]):
            p = at[os.path.basename(x)[:-4]]
            g = p.get("gps")
            mo = int(p["at"][5:7])
            if g and g[0] < 0:
                mo = (mo + 5) % 12 + 1
            M.append(mo)
            C.append(l["classes"][i])
            W.append(name)
            LT.append(l["light"][i])
M = np.array(M)
C = np.stack(C)
W = np.array(W)
LT = np.stack(LT)
print(
    len(M),
    "photos,",
    len(set(W)),
    "photographers; share of each month",
    np.round(np.bincount(M, minlength=13)[1:] / len(M) * 100).astype(int),
)
S = {
    "winter (Dec-Mar)": (12, 1, 2, 3),
    "summer (Jun-Sep)": (6, 7, 8, 9),
    "December-January": (12, 1),
    "October-November": (10, 11),
}
for tags, s in (
    (["snow"], "winter (Dec-Mar)"),
    (["snowman", "skiing", "snowboarding"], "winter (Dec-Mar)"),
    (["christmas_tree", "christmas_decoration", "santa_claus"], "December-January"),
    (["jack_o_lantern", "pumpkin"], "October-November"),
    (["swimming", "swimsuit"], "summer (Jun-Sep)"),
    (["beach"], "summer (Jun-Sep)"),
    (["blossom"], "summer (Jun-Sep)"),
):
    c = C[:, [names.index(t) for t in tags]].max(1)
    for q in (0.3, 0.7):
        k = c >= q
        if k.sum():
            print(
                f'{"/".join(tags)[:38]:38s} sure {q}: {k.sum():3d} photos of {len(set(W[k])):2d} people, {100*np.isin(M[k],S[s]).mean():.0f}% in {s}; months',
                np.bincount(M[k], minlength=13)[1:],
            )
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

people = sorted(set(W))
F = np.array([people.index(w) % 5 for w in W])
X = np.c_[np.sqrt(np.clip(C, 0, 1)), LT]
season = np.array(
    [{12: 0, 1: 0, 2: 0, 3: 1, 4: 1, 5: 1, 6: 2, 7: 2, 8: 2, 9: 3, 10: 3, 11: 3}[m] for m in M]
)
P = np.zeros((len(M), 4))
from concurrent.futures import ProcessPoolExecutor


def one(f):
    m = make_pipeline(
        StandardScaler(), LogisticRegression(C=0.0005, max_iter=400, class_weight="balanced")
    )
    m.fit(X[F != f], season[F != f])
    return f, m.predict_proba(X[F == f])


for f in range(5):
    P[F == f] = one(f)[1]
top = P.max(1)
ok = P.argmax(1) == season
print(
    "season among four, photographers never seen: right %.0f%% (chance 25%%, always the most common %.0f%%)"
    % (100 * ok.mean(), 100 * np.bincount(season).max() / len(season))
)
for q in (0.5, 0.6, 0.7, 0.8):
    k = top >= q
    print(
        f"  when it is {q:.0%} sure or more: answers {100*k.mean():.0f}% of photos, right {100*ok[k].mean():.0f}%"
    )
