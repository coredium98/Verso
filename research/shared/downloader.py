"""One public image at a time. Obeys Retry-After. An image the server cannot make is set aside."""

import subprocess, os, time, sys, re

PACE = float(os.environ.get("PACE", 1.2))
row = 0
got = 0


def get(url, f):
    global row, got
    time.sleep(PACE if row < 8 else 60)
    if row >= 40:
        sys.exit("STOPPED server busy")
    r = subprocess.run(
        [
            "curl",
            "-s",
            "--max-time",
            "40",
            "--proto",
            "=https",
            "-A",
            "photo-grouping-evaluation/1.0 (https://github.com/coredium98/Verso)",
            "-D",
            f + ".head",
            "-o",
            f + ".part",
            "-w",
            "%{http_code}",
            url,
        ],
        capture_output=True,
        text=True,
    ).stdout
    head = open(f + ".head").read() if os.path.exists(f + ".head") else ""
    if os.path.exists(f + ".head"):
        os.remove(f + ".head")
    if r == "200":
        os.rename(f + ".part", f)
        got += 1
        row = 0
        return True
    if os.path.exists(f + ".part"):
        os.remove(f + ".part")
    row += 1
    wait = re.search(r"(?im)^retry-after:\s*(\d+)", head)
    if r == "429" or wait:
        w = int(wait[1]) if wait else 600
        print("asked to wait", w, "s", flush=True)
        time.sleep(w + 5)
    return False


def all_of(left):
    """Tries each image three times, never the same one twice in a row. Returns how many are missing."""
    for pause in (0, 20, 60):
        left = [x for x in left if not os.path.exists(x[1])]
        if left:
            time.sleep(pause)
        left = [x for x in left if not get(*x)]
    return len(left)
