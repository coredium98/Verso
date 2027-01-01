import json,sys,subprocess,time,base64,urllib.request,resource
name,model,proj,port=sys.argv[1:5]; c=json.load(open("cases.json"))
t=time.time()
p=subprocess.Popen(["llama/llama-b13865/llama-server","-m",model,"--mmproj",proj,"--port",port,"--host","127.0.0.1","-c","6144","-np","1","--no-webui"],stdin=subprocess.DEVNULL,stdout=open(f"out/{name}.log","w"),stderr=subprocess.STDOUT)
def get(path,body=None):
    r=urllib.request.Request(f"http://127.0.0.1:{port}{path}",json.dumps(body).encode() if body else None,{"Content-Type":"application/json"})
    return json.load(urllib.request.urlopen(r,timeout=120))
try:
    for _ in range(240):
        try: get("/health"); break
        except Exception:
            if p.poll() is not None: sys.exit(f"{name} stopped")
            time.sleep(.5)
    load=time.time()-t; rows=[]
    def ask(photo,rules,text):
        img=base64.b64encode(open(f"photos/{photo}.jpg","rb").read()).decode(); s=time.time()
        a=get("/v1/chat/completions",{"messages":[{"role":"system","content":rules},{"role":"user","content":[{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,"+img}},{"type":"text","text":text}]}],"temperature":0,"max_tokens":200,"chat_template_kwargs":{"enable_thinking":False}})
        m=a["choices"][0]; return {"photo":photo,"seconds":round(time.time()-s,2),"text":m["message"]["content"].strip(),"end":m["finish_reason"],"thought":len(m["message"].get("reasoning_content") or "")}
    plain=[ask(f"{i:02}",c["rules"],c["ask"]) for i in range(1,25)]
    facts=[dict(ask(n,c["factRules"],c["ask"]+" "+f),facts=f) for n,f in c["facts"]]
    mem=int(subprocess.run(["ps","-o","rss=","-p",str(p.pid)],capture_output=True,text=True).stdout)/1e6
    json.dump({"load":load,"rssGB":mem,"plain":plain,"facts":facts},open(f"out/{name}.json","w"),ensure_ascii=False,indent=1)
    s=sorted(x["seconds"] for x in plain); print(name,"load",round(load,1),"median",s[12],"max",s[-1],"rss GB",round(mem,2),"cut",sum(x["end"]!="stop" for x in plain+facts))
finally: p.terminate(); p.wait()
