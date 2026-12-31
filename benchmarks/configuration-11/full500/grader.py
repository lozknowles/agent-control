"""AC11 grading rules from the 29 December run, with portable Docker paths."""
import json
import re
import subprocess
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sdk = ROOT / '.sdk'
py, js, rs = [name + '@' + digest for name, digest in zip(
    ('python','node','rust'), (ROOT / 'images').read_text().splitlines())]

def docker(image,files,cmd,blood=False):
 import io,tarfile
 bio=io.BytesIO()
 with tarfile.open(fileobj=bio,mode='w') as ar:
  for name,text in files.items():
   raw=text.encode();info=tarfile.TarInfo(name);info.size=len(raw);ar.addfile(info,io.BytesIO(raw))
 name='ac11-'+uuid.uuid4().hex
 flags=['--name',name,'--rm','--pull=never','-i','--network','none','--read-only','--user','65534:65534','--cap-drop','ALL','--security-opt','no-new-privileges','--cpus','2','--memory','2g','--pids-limit','96','--ulimit','fsize=1073741824:1073741824' if blood else 'fsize=33554432:33554432','--tmpfs','/tmp:exec,nosuid,nodev,size=640m','-w','/tmp','-e','HOME=/tmp']
 if blood:flags+=['-v',str(sdk)+':/sdk:ro']
 try:
  p=subprocess.run(['docker','run',*flags,image,'sh','-c',
    'set -eu; tar -xf -; set +e; ( set -e; '+cmd+' ) > /tmp/.log 2>&1; rc=$?; head -c 32000 /tmp/.log; exit "$rc"'],
    input=bio.getvalue(),capture_output=True,timeout=35)
 except subprocess.TimeoutExpired:
  subprocess.run(['docker','rm','-f',name],capture_output=True)
  raise RuntimeError('Grader timeout. Check Docker and resume this run.')
 if p.returncode in (125,126,127) or p.stderr.startswith(b'docker:'):raise RuntimeError(p.stderr[:500])
 return p.returncode,(p.stdout+p.stderr).decode(errors='replace')[:32000]
def execute(lang,f,s,tests):
 inputs=[x[0] for x in tests];raw=json.dumps(inputs)
 if lang=='TypeScript':
  return docker(js,{'weights.ts':f,'report.ts':s,'main.mjs':"""import {weight} from './weights.ts'
import {solve} from './report.ts'
import fs from 'node:fs'
for(const r of JSON.parse(fs.readFileSync(0,'utf8'))) console.log(JSON.stringify([r.map(a=>weight(...a)),solve(r)]))
""",'in':raw},'node --disable-warning=ExperimentalWarning main.mjs <in')
 if lang=='Mixed':
  return docker(py,{'weights.sql':f,'report.py':s,'main.py':"""import sqlite3,json,sys
from report import solve
for r in json.load(sys.stdin):
 c=sqlite3.connect(':memory:')
 c.execute('create table raw(id INTEGER PRIMARY KEY,a INTEGER,b INTEGER)')
 c.executemany('insert into raw values(?,?,?)',[(i,*v) for i,v in enumerate(r,1)])
 c.execute(open('weights.sql').read())
 c.execute('pragma query_only=on')
 rows=c.execute('select id,v from scored order by id').fetchall()
 assert [x for x,y in rows]==list(range(1,len(r)+1))
 vals=[x[1] for x in rows]
 print(json.dumps([vals,solve(vals.copy())]))
 c.close()
""",'in':raw},'python3 -B main.py <in')
 if lang=='Python':
  return docker(py,{'weights.py':f,'report.py':s,'main.py':"""import json,sys
from weights import weight
from report import solve
for r in json.load(sys.stdin):
 try:print(json.dumps([[weight(a,b) for a,b in r],solve(r)]))
 except Exception as e:print(json.dumps(type(e).__name__))
""",'in':raw},'python3 -B main.py <in')
 if lang=='JavaScript':
  return docker(js,{'weights.js':f,'report.js':s,'main.js':"""const w=require('./weights'),solve=require('./report')
for(const r of JSON.parse(require('fs').readFileSync(0,'utf8'))){
try{console.log(JSON.stringify([r.map(a=>w(...a)),solve(r)]))}catch(e){console.log(JSON.stringify(e.name))}}
""",'in':raw},'node main.js <in')
 if lang=='Rust':
  body='mod weights; mod report; fn main(){\n'
  for r in inputs:
   body+='let rows:&[(i64,i64)]=&'+str([tuple(x) for x in r])+'; println!("[{:?},{}]",rows.iter().map(|&(a,b)|weights::weight(a,b)).collect::<Vec<_>>(),report::solve(rows));\n'
  return docker(rs,{'weights.rs':f,'report.rs':s,'main.rs':body+'}'},'rustc -Awarnings --edition=2021 main.rs && ./main')
 if lang=='Blood':
  source='namespace demo\n\npub fn main() -> u8 { 0 }\n'
  for i,(r,vals,expected) in enumerate(tests):
   source+='test "case'+str(i)+'" {\n'
   for (a,b),v in zip(r,vals):source+=f'    assert weight({a}, {b}) == {v}\n'
   source+='    assert solve('+str([a for a,b in r])+', '+str([b for a,b in r])+') == '+str(expected)+'\n}\n'
  return docker(rs,{'a':'namespace demo\n\n'+f,'b':'namespace demo\n\n'+s,'m':source},'/sdk/blood new demo >/dev/null; cp a demo/weights.blood; cp b demo/report.blood; cp m demo/main.blood; cd demo; /sdk/blood check && /sdk/blood test --engine vm',True)
def evaluate(lang,f,s,tests):
 if lang=='Mixed':
  linked=re.search(r'\bscored\b',f,re.I) and re.search(r'create\s+view',f,re.I)
 else:
  linked='weight' in s
 if not linked:return 'link',[],'component reference missing'
 if lang=='Blood' and any(re.search(r'(?m)^\s*(namespace\s|test\s+"|pub\s+fn\s+main\b)',x) for x in [f,s]):return 'contract',[],'unexpected declaration'
 rc,log=execute(lang,f,s,tests)
 if lang=='Blood':
  n=len(tests)
  passed=rc==0 and f'executed={n} passed={n} failed=0 skipped=0 refused=0' in log
  return ('pass' if passed else 'tests' if 'ok: check' in log else 'compile'),[],log[:1200]
 if rc:return 'runtime' if lang!='Rust' else 'compile/run',[],log[:800]
 try:
  a=[json.loads(x) for x in log.splitlines()]
  assert len(a)==len(tests)
 except:return 'output',[],log[:500]
 bits=[isinstance(z,list) and len(z)==2 and isinstance(z[0],list) and all(type(a) in (int,float) for a in z[0]) and z==[v,t] and type(z[1]) in (int,float) for z,(_,v,t) in zip(a,tests)]
 return ('pass' if all(bits) else 'tests'),bits,('' if all(bits) else str(a[bits.index(False)])[:300])


def grade(t, raw):
 raw=raw.strip()
 try:
  z=json.loads(re.sub(r'^\x60{3}(?:json)?\s*|\s*\x60{3}$','',raw))
  assert isinstance(z,dict) and set(z)=={'first','second','review'} and all(type(x)==str and x.strip() for x in z.values())
 except (ValueError, TypeError, AttributeError, AssertionError):
  gate='format';log='Invalid JSON. Return exactly review, first and second strings.'
 else:
  gate,bits,log=evaluate(t['lang'],z['first'],z['second'],t['tests'][:8])
 feedback=log[:460]
 case=re.search('demo.case([0-7]) ',log)
 if gate=='tests' and (case or bits):
  rows,w,v=t['tests'][int(case[1]) if case else bits.index(False)]
  feedback=log[:180]+f' Check input {rows} expected weights {w} and final {v}.'
 status=gate
 if gate=='pass':status,_,log=evaluate(t['lang'],z['first'],z['second'],t['tests'][8:])
 return dict(gate=gate,status=status,diagnostic=feedback)


if __name__ == '__main__':
 import sys
 if not __debug__:
  raise RuntimeError('Run with assertions enabled')
 data=json.load(sys.stdin)
 print(json.dumps(grade(data['task'],data['answer'])))
