"""Speed and memory of one model, alone in its own process.

python3 speed.py <vision_int8|vision_fp16|text_int8|text_fp16|faces|arcface|finder> [threads]"""

import glob
import resource
import sys
import time

import models
from faces import ArcFace
from models import *

what, threads = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "4"
os.environ["THREADS"] = threads
memory = lambda: resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6
before, a = memory(), time.time()
files = sorted(glob.glob(WORK + "study2/photos/train/*/00_00.jpg"))[:16]
if what.startswith("vision"):
    m = Pictures(what[7:])
    ready = [Pictures.prepare(Image.open(f)) for f in files]
    run = lambda k: m.read([ready[k % len(ready)]])
elif what.startswith("text"):
    m = Words(what[5:])
    run = lambda k: m.read(["une photo de famille au bord d'un lac"])
elif what in ("faces", "arcface"):
    m = Faces() if what == "faces" else ArcFace()
    run = lambda k: m.read([Image.new("RGB", (112, 112))])
else:
    m = Finder()
    ready = [Image.open(f).convert("RGB") for f in files]
    run = lambda k: m.find(ready[k % len(ready)])
run(0)
b = time.time()
for k in range(30):
    run(k)
print(
    f"{what:12s} {threads} threads: ready in {b-a:.1f} s, then {1000*(time.time()-b)/30:.0f} ms each, {memory()-before:.0f} MB more"
)
