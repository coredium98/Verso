from groups import *

if __name__ == "__main__":
    from PIL import ImageDraw

    L = [full(l) for l in data()]
    P = oof("logistic", L, list(range(len(NAMES))))
    import pickle

    pickle.dump((L, P), open("errors.pkl", "wb"))
    c = 0.8
    J = [judge(l, cut(p, c)) for l, p in zip(L, P)]
    print("threshold", c, "%.1f found %.1f wrong" % rates(np.array(J))[:2])
    print("per photographer: right/wrong/wanted")
    print("  ".join(f'{l["name"]} {a[0]}/{a[1]}/{a[2]}' for l, a in zip(L, J)))
    # separation inside a collection against between collections
    ap = []
    pool = [[], []]
    for l, p in zip(L, P):
        i = np.triu_indices(len(p), 1)
        y = l["truth"][i]
        k = y >= 0
        ap.append(AP(y[k], p[i][k]))
        pool[0].append(y[k])
        pool[1].append(p[i][k])
    print(
        "AP by photographer %.3f, all together %.3f"
        % (np.mean(ap), AP(np.concatenate(pool[0]), np.concatenate(pool[1])))
    )
    W = []
    for q, (l, p) in enumerate(zip(L, P)):
        i = np.triu_indices(len(p), 1)
        k = l["truth"][i] == 0
        o = np.argsort(-p[i] * k)[:2]
        W += [(p[i][j], q, i[0][j], i[1][j]) for j in o]
    W.sort(reverse=True)
    sheet = Image.new("RGB", (6 * 260, 5 * 215), "white")
    d = ImageDraw.Draw(sheet)
    for n, (s, q, a, b) in enumerate(W[:15]):
        x, y = (n % 3) * 520, (n // 3) * 215
        for z, f in enumerate((a, b)):
            im = Image.open(L[q]["files"][f]).convert("RGB")
            im.thumbnail((250, 185))
            sheet.paste(im, (x + z * 255 + 4, y + 18))
        d.text(
            (x + 4, y + 3),
            f'{L[q]["name"]} p={s:.2f}  {abs((L[q]["day"][a]-L[q]["day"][b])) if not hasattr(L[q]["day"][a]-L[q]["day"][b],"days") else abs((L[q]["day"][a]-L[q]["day"][b]).days)} days apart',
            fill="black",
        )
    sheet.save("errors.jpg", quality=80)
