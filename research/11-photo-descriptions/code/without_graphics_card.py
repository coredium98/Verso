import json,subprocess,time,base64,urllib.request,sys
c=json.load(open("cases.json"))
p=subprocess.Popen(["llama/llama-b13865/llama-server","-m",f"models/{sys.argv[1]}.gguf","--mmproj",f"models/{sys.argv[1]}-mmproj.gguf","--port","8232","--host","127.0.0.1","-c","4096","-np","1","-t","4","-ngl","0","--device","none","--no-mmproj-offload","--no-webui"],stdin=subprocess.DEVNULL,stdout=open("out/cpu.log","w"),stderr=subprocess.STDOUT)
try:
    for _ in range(120):
        try: urllib.request.urlopen("http://127.0.0.1:8232/health",timeout=2); break
        except Exception: time.sleep(.5)
    for n in ("20","21"):
        s=time.time(); img=base64.b64encode(open(f"photos/{n}.jpg","rb").read()).decode()
        r=urllib.request.Request("http://127.0.0.1:8232/v1/chat/completions",json.dumps({"messages":[{"role":"system","content":c["rules"]},{"role":"user","content":[{"type":"image_url","image_url":{"url":"data:image/jpeg;base64,"+img}},{"type":"text","text":c["ask"]}]}],"temperature":0,"max_tokens":120,"chat_template_kwargs":{"enable_thinking":False}}).encode(),{"Content-Type":"application/json"})
        print(sys.argv[1],"no graphics card, photo",n,round(time.time()-s if not json.load(urllib.request.urlopen(r,timeout=200)) else time.time()-s,1),"s")
finally: p.terminate(); p.wait()
