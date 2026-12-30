"""Writes the frozen model for the app: crates/verso-core/models/same-event.bin.

Little-endian. The step of the projection, the constant and the 54 weights are 32-bit numbers. Then
the projection, 768 rows of 768 whole numbers of 16 bits, to multiply by the step.
"""

from exam import *

if __name__ == "__main__":
    assert fingerprint(MODEL) == "1e4847d5e4205b42d38e0ecb7d03a5ebb011f43d3f244c226a400b515fa7f4fd"
    W, m = pickle.load(open(MODEL, "rb"))
    s, g = m.named_steps["standardscaler"], m.named_steps["logisticregression"]
    weights = g.coef_[0] / s.scale_
    constant = g.intercept_[0] - (weights * s.mean_).sum()
    step = np.abs(W).max() / 32767
    whole = np.round(W / step).astype("<i2")
    out = np.concatenate([[step, constant], weights]).astype("<f4").tobytes() + whole.tobytes()
    open(sys.argv[1], "wb").write(out)
    print(len(weights), "weights,", W.shape, len(out), "bytes")
