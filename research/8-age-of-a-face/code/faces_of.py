"""Cuts the faces the way FairFace does, so that every source shows the same thing to the models.

In FairFace the side of the picture is 1.03 times the longest side of the box of YuNet (median of
250 photos). WIDE also shows the hair, and exists only for our own photos."""

from models import Image, shared

NEAR, WIDE = 1.03, 2.2


def cut(picture, box, scale=NEAR, size=224):
    """A square around the face. What is outside of the photo is black, as in FairFace."""
    x, y, side = box[0] + box[2] / 2, box[1] + box[3] / 2, max(box[2:4]) * scale / 2
    square = [int(round(v)) for v in (x - side, y - side, x + side, y + side)]
    return picture.crop(square).resize((size, size), Image.LANCZOS)
