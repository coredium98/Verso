import json,re,statistics as st
K=json.load(open("out/key.json")); M=["apple","minicpm","qwen","caprl"]; D={m:json.load(open(f"out/{m}.json")) for m in M}
P="GMMF GFGF MGFM GFGM FGGG MFGF FGFG FMGM FFMM GGGF FGFG FFGG GGGF GMGF MFFG FFMG GGMF GFFM GMMG FGFM FMGG GMGF GGGG FGGG".split()
F="GGGF MGFG MGMG FGMG FGGF FGMG FFGF GGFG GFMG FMMG MMMM FGFG".split()
for part,S in (("plain",P),("facts",F)):
    c={m:{"G":0,"M":0,"F":0} for m in M}
    for i,s in enumerate(S):
        assert len(s)==4
        for g,m in zip(s,K[f"{part}{i}"]): c[m][g]+=1
    print(part,c)
for m in M:
    n=lambda t:set(re.findall(r"\d+",t)); inv=sum(bool(n(r["text"])-n(r["facts"])) for r in D[m]["facts"]); yr=[r for r in D[m]["facts"] if re.search(r"\d{4}",r["facts"])]
    print(m,"invented numbers",inv,"year kept",sum(re.search(r"\d{4}",r["facts"])[0] in r["text"] for r in yr),"/",len(yr),"median s",round(st.median(r["seconds"] for r in D[m]["plain"]),1),"words",round(st.mean(len(r["text"].split()) for r in D[m]["plain"])))
    for r in D[m]["facts"]:
        if r["photo"] in("19","22"): print("   ",r["text"])
print(K["facts6"],K["facts9"])
