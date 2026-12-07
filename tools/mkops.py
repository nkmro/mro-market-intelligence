import difflib, json, gzip, base64, hashlib, sys, os, subprocess
out=sys.argv[1]; files=sys.argv[2:]
REPO=os.environ['REPO']; BASE=os.environ['BASE']
pl=[]
for f in files:
    new=open(os.path.join(REPO,f),encoding='utf-8').read()
    r=subprocess.run(['git','-C',REPO,'show',BASE+':'+f],capture_output=True)
    base=r.stdout.decode('utf-8') if r.returncode==0 else None
    nl=new.split('\n')
    if base is None: ops=[[0,0,nl]]
    else:
        bl=base.split('\n'); sm=difflib.SequenceMatcher(None,bl,nl,autojunk=False)
        ops=[[i1,i2,nl[j1:j2]] for tag,i1,i2,j1,j2 in sm.get_opcodes() if tag!='equal']
        rr=[];p=0
        for i1,i2,ln in ops: rr+=bl[p:i1]+ln; p=i2
        rr+=bl[p:]; assert '\n'.join(rr)==new
    pl.append({'path':f,'new':base is None,'sha':hashlib.sha256(new.encode()).hexdigest(),'ops':ops})
raw=json.dumps(pl,ensure_ascii=False).encode()
b=base64.b64encode(gzip.compress(raw,9)).decode()
open(out,'w').write(b); print(len(raw),len(b))
for x in pl: print(x['path'],x['sha'][:16],len(x['ops']),'new' if x['new'] else '')
