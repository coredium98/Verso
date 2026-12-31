"""Writes what the app needs from this study, next to the model of the Mac.

python3 export_windows.py <crates/verso-core/models>

same-event-siglip2.bin   the frozen candidate for events, in the format of `export.py` of study 5
snow-siglip2.bin         little-endian 32-bit numbers: the limit, the 3 texts of snow, the ordinary ones"""

import hashlib
import json
import pickle
import sys

from words import *

FROZEN = {
    "candidate.pkl": "379e3d98d41a4e6d3ebdb99869150d100ad6f5884e2a5f6b5467c90273b8ae84",
    "words.npz": "8916ae85c8b1620beb3e2cce84afa4d314226e7efecd4907626d43219b71ac7d",
    "limits.json": "94d23ac7510407c46556748f2bdfa00c2ae6f26c7ac39fa9c28618e12bd7e43b",
}

if __name__ == "__main__":
    for name, expected in FROZEN.items():
        content = open(WORK + "study7/" + name, "rb").read()
        assert hashlib.sha256(content).hexdigest() == expected, name

    W, m = pickle.load(open(WORK + "study7/candidate.pkl", "rb"))
    s, g = m.named_steps["standardscaler"], m.named_steps["logisticregression"]
    weights = g.coef_[0] / s.scale_
    constant = g.intercept_[0] - (weights * s.mean_).sum()
    step = np.abs(W).max() / 32767
    whole = np.round(W / step).astype("<i2")
    out = np.concatenate([[step, constant], weights]).astype("<f4").tobytes() + whole.tobytes()
    open(sys.argv[1] + "/same-event-siglip2.bin", "wb").write(out)
    print(len(weights), "weights,", W.shape, len(out), "bytes")

    z, limit = np.load(OUT), json.load(open(WORK + "study7/limits.json"))["snow"]
    out = np.concatenate([[limit], z["snow"].ravel(), z["ordinary"].ravel()]).astype("<f4")
    open(sys.argv[1] + "/snow-siglip2.bin", "wb").write(out.tobytes())
    print(len(z["snow"]), "texts of snow,", len(z["ordinary"]), "ordinary,", out.nbytes, "bytes")
