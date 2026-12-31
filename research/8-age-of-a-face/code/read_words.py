"""The words for the ages, read once by the text part of SigLIP 2.

python3 read_words.py"""

import numpy as np

from models import WORK, Words, unit

AGE_WORDS = {
    "baby": ["a photo of a baby", "a photo of a newborn baby", "the face of a baby"],
    "child": ["a photo of a child", "a photo of a little boy", "a photo of a little girl", "the face of a child"],
    "teenager": ["a photo of a teenager", "a photo of a teenage boy", "a photo of a teenage girl", "the face of a teenager"],
    "young adult": ["a photo of a young adult", "a photo of a young man", "a photo of a young woman", "the face of a young adult"],
    "adult": ["a photo of a middle-aged person", "a photo of a middle-aged man", "a photo of a middle-aged woman", "the face of a middle-aged person"],
    "old": ["a photo of an old person", "a photo of an old man", "a photo of an old woman", "the face of an old person"],
}  # fmt: skip

if __name__ == "__main__":
    reader = Words("fp16")
    out = np.stack(
        [unit(unit(reader.read(t)).mean(0, keepdims=True))[0] for t in AGE_WORDS.values()]
    )
    np.save(WORK + "study8/words.npy", out.astype(np.float32))
    print("FINISHED", out.shape)
