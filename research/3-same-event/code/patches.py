"""Mutual nearest patches between two photos (DINOv2, 24 x 24), and whether they keep one layout."""

import sys, os, glob, numpy as np
from dinoread import *
from concurrent.futures import ThreadPoolExecutor

YX = (
    np.stack(np.meshgrid(np.arange(24), np.arange(24), indexing="ij"), -1)
    .reshape(-1, 2)
    .astype(np.float32)
)


def pair(A, B):
    S = A @ B.T
    a = S.argmax(1)
    b = S.argmax(0)
    i = np.flatnonzero(b[a] == np.arange(len(a)))
    j = a[i]
    s = S[i, j]
    good = s > 0.6
    n = good.sum()
    if n < 4:
        return s.size / 576, float(np.sort(s)[-20:].mean()) if len(s) else 0, n / 576, 0
    p, q = YX[i[good]], YX[j[good]]
    best = 0
    for k in np.linspace(0, n - 1, min(12, n)).astype(int):  # one shift, and three sizes
        for z in (0.75, 1, 1.33):
            best = max(best, (np.abs((q - q[k]) - z * (p - p[k])).max(1) <= 1.5).sum())
    return s.size / 576, float(np.sort(s)[-20:].mean()), n / 576, best / 576


def one(d, out):
    F = sorted(glob.glob(d + "/*.jpg"))
    X = np.stack([pic(f) for f in F])
    H = np.concatenate(
        [s.run(None, {"pixel_values": X[k : k + 8]})[0][:, 1:] for k in range(0, len(F), 8)]
    )
    H = H - H.mean((0, 1))
    H /= np.linalg.norm(H, axis=-1, keepdims=True)
    n = len(F)
    R = np.zeros((n, n, 4), np.float32)
    todo = [(a, b) for a in range(n) for b in range(a + 1, n)]
    with ThreadPoolExecutor(4) as ex:
        for (a, b), v in zip(todo, ex.map(lambda t: pair(H[t[0]], H[t[1]]), todo)):
            R[a, b] = R[b, a] = v
    np.savez(out + f".{os.getpid()}.npz", names=[os.path.basename(f)[:-4] for f in F], v=R)
    os.replace(out + f".{os.getpid()}.npz", out)


if __name__ == "__main__":
    part, k, m = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    for d in sorted(glob.glob(f"{HERE if False else H}photos/{part}/*.done"))[k::m]:
        out = f"{H}seen/{part}{os.path.basename(d)[:2]}.patches.npz"
        if not os.path.exists(out):
            one(d[:-5], out)
