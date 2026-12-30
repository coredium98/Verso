from core import *
import random, shutil, sqlite3

# One pile of 10 000 photos: the training photos, repeated with small random changes.
src = S + "study/work/perf"
os.makedirs(src + "/Support", exist_ok=True)
shutil.copy(S + "pool_work/all/Support/verso-index.sqlite", src + "/Support/verso-index.sqlite")
