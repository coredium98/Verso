"""Adds the labels of Vision to the opened exam, so that signs.py can read it.

python3 signs_exam.py labels    reads the photos with extract.swift of study 3, built as $S/study2/extract
python3 signs_exam.py join      after the exam of the events: writes exam-signs.pkl"""

import os
import pickle
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from models import *

OUT = WORK + "study7/"
SEEN = OUT + "seen/"
# whole 768, without people 768, nine tiles, then the labels: see extract.swift.
START = 11 * 768


def labels(number):
    folder = f"{OUT}photos/exam/{number}"
    subprocess.run([WORK + "study2/extract", folder, SEEN + number], check=True)
    missing = {f[:-4] for f in os.listdir(folder)} - {f[:-4] for f in os.listdir(SEEN + number)}
    print(number, "read, missing", len(missing), flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "labels":
        os.makedirs(SEEN, exist_ok=True)
        ready = sorted(f[:-5] for f in os.listdir(OUT + "photos/exam") if f.endswith(".done"))
        with ThreadPoolExecutor(3) as ex:
            list(ex.map(labels, ready))
        same = open(SEEN + "classes.txt").read() == open(WORK + "study2/prints/classes.txt").read()
        print("same list of labels as in training:", same)
    else:
        n = len(open(SEEN + "classes.txt").read().splitlines())
        E = pickle.load(open(OUT + "exam.pkl", "rb"))
        for l in E:
            l["classes"] = np.stack(
                [
                    np.fromfile(
                        f"{SEEN}{l['name'][4:]}/{os.path.basename(f)[:-4]}.f32", np.float32
                    )[START : START + n]
                    for f in l["files"]
                ]
            )
        pickle.dump(E, open(OUT + "exam-signs.pkl", "wb"))
        print(len(E), "photographers", sum(len(l["files"]) for l in E), "photos")
