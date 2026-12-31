"""DINOv2 small, frozen: one vector for the photo, one for its patches, and one for each of 9 tiles."""

from place import WORK
import sys, os, glob, numpy as np

os.environ["ORT_DISABLE_TELEMETRY"] = "1"  # Before the import, or a message is sent.
import onnxruntime as o
from PIL import Image
from concurrent.futures import ThreadPoolExecutor

H = WORK + "study2/"
opt = o.SessionOptions()
opt.intra_op_num_threads = int(os.environ.get("DT", "5"))
o.set_default_logger_severity(3)
s = o.InferenceSession(H + "dino/model.onnx", opt, providers=["CPUExecutionProvider"])
N = 336


def pic(f):
    a = np.asarray(Image.open(f).convert("RGB").resize((N, N), Image.BICUBIC), np.float32) / 255
    return (
        ((a - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1).astype(np.float32)
    )


def read(folder, out):
    F = sorted(glob.glob(folder + "/*.jpg"))
    R = []
    with ThreadPoolExecutor(4) as ex:
        X = list(ex.map(pic, F))
    for k in range(0, len(F), 8):
        h = s.run(None, {"pixel_values": np.stack(X[k : k + 8])})[0]
        g = h[:, 1:].reshape(-1, 24, 24, 384)
        R.append(
            np.concatenate(
                [
                    h[:, :1],
                    g.mean((1, 2))[:, None],
                    g.reshape(-1, 3, 8, 3, 8, 384).mean((2, 4)).reshape(-1, 9, 384),
                ],
                1,
            )
        )
    tmp = f"{out}.{os.getpid()}.npz"
    np.savez(
        tmp, names=[os.path.basename(f)[:-4] for f in F], v=np.concatenate(R).astype(np.float16)
    )
    os.replace(tmp, out)


if __name__ == "__main__":
    for part in sys.argv[1:]:
        for d in sorted(glob.glob(f"{H}photos/{part}/*.done")):
            out = f"{H}seen/{part}{os.path.basename(d)[:2]}.dino.npz"
            if not os.path.exists(out):
                read(d[:-5], out)
