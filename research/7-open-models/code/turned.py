"""Which way is up, from the places of the eyes and the mouth. Training only.

python3 turned.py <list of upright photos> [<other list> ...]"""

import sys
from concurrent.futures import ThreadPoolExecutor

from models import *


def upright(points):
    """The mouth is under the eyes, not beside them."""
    x, y = points[3:].mean(0) - points[:2].mean(0)
    return y > abs(x)


def scores(finder, picture):
    """The surest upright face: as it is, then turned by 90 and by 270 degrees clockwise."""
    out = []
    for turn in (None, Image.ROTATE_270, Image.ROTATE_90):
        _, points, sure = finder.find(picture if turn is None else picture.transpose(turn))
        out.append(max([s for p, s in zip(points, sure) if upright(p)], default=0))
    return out


def answer(s, least, ahead):
    k = 1 + int(s[2] > s[1])
    return (90, 270)[k - 1] if s[k] >= least and s[k] >= s[0] + ahead else 0


os.environ["THREADS"] = "1"
for listed in sys.argv[1:]:
    finder = Finder()

    def one(path):
        picture = Image.open(path).convert("RGB")
        picture.thumbnail((640, 640))
        views = picture, picture.transpose(Image.ROTATE_90), picture.transpose(Image.ROTATE_270)
        return [scores(finder, v) for v in views]

    with ThreadPoolExecutor(6) as ex:
        S = np.array(list(ex.map(one, open(listed).read().split())))
    print(f"\n{listed.split('/')[-1]}: {len(S)} photos")
    for least in (0.6, 0.7, 0.8):
        for ahead in (0, 0.1, 0.2):
            a = np.array([[answer(v, least, ahead) for v in photo] for photo in S])
            print(
                f"  at least {least}, ahead by {ahead}: upright photos turned for nothing {(a[:, 0] != 0).sum()}, turned photos put right {(a[:, 1] == 90).sum()} and {(a[:, 2] == 270).sum()}, put wrong {np.isin(a[:, 1], [270]).sum() + np.isin(a[:, 2], [90]).sum()}"
            )
