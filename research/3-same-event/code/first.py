from forward import *

if __name__ == "__main__":
    L = data()
    D = table(L)
    print(len(L), "photographers, chance %.3f" % np.mean([y.mean() for _, y in D]))
    g = lambda *a: cv("logistic", D, cols(a))
    P = g("picture")
    say = lambda n, x, b: print(
        f"{n:44s} {x.mean():.3f}   {(x-b).mean():+.3f} ({interval(x-b)[0]:+.3f} to {interval(x-b)[1]:+.3f}) helps {((x-b)>0).sum()} of {len(b)}",
        flush=True,
    )
    say("Apple picture", P, P)
    say("DINOv2 picture", g("dino"), P)
    say("both pictures", g("picture", "dino"), P)
    apple = [k for k in G if not k.startswith("dino")]
    A = g(*apple)
    say("all the clues without DINOv2", A, P)
    say("all the clues with DINOv2", g(*G), A)
