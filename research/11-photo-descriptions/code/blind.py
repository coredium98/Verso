import json,random
M=["apple","minicpm","qwen","caprl"]; D={m:json.load(open(f"out/{m}.json")) for m in M}; r=random.Random(20270101); key={}
for part in ("plain","facts"):
    print("=====",part)
    for i in range(len(D["apple"][part])):
        o=M[:]; r.shuffle(o); x=D["apple"][part][i]; key[f"{part}{i}"]=o
        print(f"\n[{i}] photo {x['photo']}",x.get("facts") or "")
        for l,m in zip("ABCD",o): print(" ",l,D[m][part][i]["text"].replace("\n"," / "))
json.dump(key,open("out/key.json","w"))
