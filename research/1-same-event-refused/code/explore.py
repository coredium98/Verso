from feats import *
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, average_precision_score

for kind in ("mac", "win"):
    L = [load(n, w, s, kind) for n, w, s in old_libraries()]
    X = []
    Y = []
    for l in L:
        f = features(l, "mixed")
        iu = np.triu_indices(len(l["label"]), 1)
        t = l["truth"][iu]
        X.append(f[iu][t >= 0])
        Y.append(t[t >= 0])
    print(kind, "share of same", np.concatenate(Y).mean().round(3))
    for k, n in enumerate(NAMES):
        a = np.array(
            [(roc_auc_score(y, x[:, k]), average_precision_score(y, x[:, k])) for x, y in zip(X, Y)]
        )
        print(f"  {n:20s} auc {a[:,0].mean():.2f} ap {a[:,1].mean():.2f}")
