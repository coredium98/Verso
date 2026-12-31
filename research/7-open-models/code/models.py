"""The open models, read with ONNX Runtime and nothing else.

Each class does what the app would have to do: prepare the picture, run the model, read the answer."""

import json
import os

os.environ["ORT_DISABLE_TELEMETRY"] = "1"  # Before the import, or a message is sent.
import numpy as np
import onnxruntime as ort
from PIL import Image

from place import WORK

MODELS = WORK + "models/"
ort.set_default_logger_severity(3)


def session(name, threads=None):
    o = ort.SessionOptions()
    o.intra_op_num_threads = threads or int(os.environ.get("THREADS", "4"))
    return ort.InferenceSession(f"{MODELS}{name}.onnx", o, providers=["CPUExecutionProvider"])


def unit(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-9)


class Pictures:
    """SigLIP 2: one vector for the photo, and one for each of nine tiles, from the same reading."""

    def __init__(self, size="int8"):
        self.model = session(f"siglip2/vision_{size}")

    @staticmethod
    def prepare(picture):
        small = picture.convert("RGB").resize((224, 224), Image.BILINEAR)
        return (np.asarray(small, np.float32) / 127.5 - 1).transpose(2, 0, 1)

    def read(self, pictures):
        patches, whole = self.model.run(None, {"pixel_values": np.stack(pictures)})
        grid = patches.reshape(-1, 14, 14, 768)
        edges = ((0, 5), (5, 9), (9, 14))
        tiles = [grid[:, a:b, c:d].mean((1, 2)) for a, b in edges for c, d in edges]
        return whole, np.stack(tiles, 1)


class Words:
    """The text part of SigLIP 2, with its byte-pair tokenizer."""

    def __init__(self, size="int8"):
        self.model = session(f"siglip2/text_{size}")
        t = json.load(open(MODELS + "siglip2/tokenizer.json"))["model"]
        self.ids = t["vocab"]
        self.rank = {tuple(pair): k for k, pair in enumerate(t["merges"])}

    def tokens(self, text):
        parts = list(text.lower().replace(" ", "▁"))
        while len(parts) > 1:
            ranks = [self.rank.get(p, 1 << 30) for p in zip(parts, parts[1:])]
            best = min(ranks)
            if best == 1 << 30:
                break
            k = ranks.index(best)
            parts[k : k + 2] = [parts[k] + parts[k + 1]]
        out = []
        for p in parts:
            known = self.ids.get(p)
            out += [known] if known is not None else [self.ids[f"<0x{b:02X}>"] for b in p.encode()]
        return (out[:63] + [1] + [0] * 64)[:64]

    def read(self, texts):
        return self.model.run(None, {"input_ids": np.array([self.tokens(t) for t in texts])})[1]


# Where the eyes, the nose and the corners of the mouth go in a face of 112 pixels.
PLACES = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ]
)


def straighten(picture, points, size=112):
    """Turns, scales and moves the face so that its five points are at the usual places."""
    a, b = points - points.mean(0), PLACES - PLACES.mean(0)
    u, s, v = np.linalg.svd(b.T @ a / 5)
    d = np.array([1, np.sign(np.linalg.det(u @ v))])
    turn = (u * d) @ v
    scale = (s * d).sum() / a.var(0).sum()
    move = PLACES.mean(0) - scale * turn @ points.mean(0)
    back = np.linalg.inv(np.vstack([np.c_[scale * turn, move], [0, 0, 1]]))
    # A face much larger than 112 pixels is reduced first, or every second pixel would be lost.
    shrink = max(1, int(1 / scale / 1.5))
    if shrink > 1:
        picture = picture.reduce(shrink)
        back[:2] = back[:2] / shrink
    return picture.transform((size, size), Image.AFFINE, back[:2].ravel(), Image.BILINEAR)


class Finder:
    """YuNet. The calculation is the one of FaceDetectorYN in OpenCV."""

    def __init__(self, longest=640, sure=0.6):
        self.model, self.longest, self.sure = session("yunet/2026may"), longest, sure

    def find(self, picture):
        """Boxes (left, top, width, height), five points, how sure."""
        scale = min(1, self.longest / max(picture.size))
        w, h = (max(1, round(x * scale)) for x in picture.size)
        seen = np.asarray(picture.convert("RGB").resize((w, h), Image.BILINEAR), np.float32)
        x = np.zeros((-(-h // 32) * 32, -(-w // 32) * 32, 3), np.float32)
        x[:h, :w] = seen[..., ::-1]
        names = [f"{n}_{s}" for n in ("cls", "obj", "bbox", "kps") for s in (8, 16, 32)]
        out = dict(zip(names, self.model.run(names, {"input": x.transpose(2, 0, 1)[None]})))
        boxes, points, sure = [], [], []
        for s in (8, 16, 32):
            rows, cols = x.shape[0] // s, x.shape[1] // s
            at = np.stack(np.meshgrid(np.arange(cols), np.arange(rows)), -1).reshape(-1, 2)
            score = np.sqrt(
                out[f"cls_{s}"][0, :, 0].clip(0, 1) * out[f"obj_{s}"][0, :, 0].clip(0, 1)
            )
            k = score >= self.sure
            b, p = out[f"bbox_{s}"][0][k], out[f"kps_{s}"][0][k].reshape(-1, 5, 2)
            size = np.exp(b[:, 2:]) * s
            boxes.append(np.c_[(at[k] + b[:, :2]) * s - size / 2, size])
            points.append((p + at[k][:, None]) * s)
            sure.append(score[k])
        boxes, points, sure = map(np.concatenate, (boxes, points, sure))
        keep = []
        for i in np.argsort(-sure):
            if all(shared(boxes[i], boxes[j]) <= 0.3 for j in keep):
                keep.append(i)
        return boxes[keep] / scale, points[keep] / scale, sure[keep]


def shared(a, b):
    w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    both = max(w, 0) * max(h, 0)
    return both / (a[2] * a[3] + b[2] * b[3] - both)


class Faces:
    """AuraFace."""

    def __init__(self):
        self.model = session("auraface/glintr100")

    def read(self, faces):
        x = np.stack([np.asarray(f.convert("RGB"), np.float32) for f in faces])
        return self.model.run(None, {"data": (x.transpose(0, 3, 1, 2) - 127.5) / 127.5})[0]
