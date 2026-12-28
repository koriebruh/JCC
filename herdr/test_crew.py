# python3 herdr/test_crew.py : self-check of decisions, answers and actions, with a fake gh and hc in a folder of its own.
import json,os,subprocess,tempfile,pathlib,shutil
CREW=str(pathlib.Path(__file__).resolve().parent/'bin/crew'); T=pathlib.Path(tempfile.mkdtemp()); b=T/'bin'; b.mkdir(); repo=T/'repo'; repo.mkdir()
run=lambda *c,cwd=repo,env=None: subprocess.run(c,cwd=cwd,env=env,capture_output=True,text=True,stdin=subprocess.DEVNULL)
sha='a'*40
(b/'gh').write_text(f'#!/bin/bash\nprintf "%s\\n" "$*" >> {T}/gh.log\n[ "$2" = view ] && echo {sha} && exit\necho https://github.com/x/y/pull/9\n')
(b/'hc').write_text(f'#!/bin/bash\ncase $1 in send) printf "%s|%s\\n" "$2" "$3" >> {T}/hc.log;; ls) cat {T}/ls.json;; get) jq ".terminals[]|select(.address==\\"$2\\")" {T}/ls.json;; esac\n')
for f in b.iterdir(): f.chmod(0o755)
origin=T/'o.git'; run('git','init','-q','--bare','-b','main',str(origin)); run('git','init','-q','-b','main'); run('git','-c','user.name=t','-c','user.email=t@t','commit','-q','--allow-empty','-m','x'); run('git','remote','add','origin',str(origin))
key=None
def crew(*a,role=None,**e):
    env={k:v for k,v in os.environ.items() if not k.startswith(('CREW_','HC_'))}|{'PATH':f"{b}:{os.environ['PATH']}",'CREW_HOME':str(T/'state'),'HOME':str(T)}|e
    if role: env['CREW_ROLE']=role
    return run('python3',CREW,*a,env=env)
def terms(l): (T/'ls.json').write_text(json.dumps({"terminals":l}))
terms([])
r=crew('add','one'); assert r.stdout.strip()=='C1',r
bf=next((T/'state').glob('*/board.json')); key=bf.parent.name
card=lambda i:next(c for c in json.loads(bf.read_text())['cards'] if c['id']==i)
crew('move','C1','doing')
term=lambda a,role,c='': {"address":a,"state":"live","labels":{"crew.role":role,"crew.key":key,"crew.card":c}}
terms([term('t1','leader'),term('t2','worker','C1')])
r=crew('decide','Which db?','--option','PG','--option','SQLite','--recommend','PG',role='worker',CREW_CARD='C1',HC_TERMINAL_ID='t2',CREW_STATE=str(bf.parent)); assert r.returncode==0,r
crew('move','C1','blocked','again'); assert card('C1')['ask']['options']==['PG','SQLite']
n=json.loads(crew('needs').stdout); assert n[0]['id']=='C1' and n[0]['recommend']=='PG' and n[0]['key']==key
assert crew('answer','C1','x',role='worker').returncode
(T/'hc.log').write_text('')
r=crew('answer','--cwd',str(repo),'C1','--','-PG please'); assert r.returncode==0,r
c=card('C1'); assert c['status']=='doing' and 'ask' not in c,c; assert '-PG please' in (T/'hc.log').read_text() and "t2|[crew] The user's answer" in (T/'hc.log').read_text(),(T/'hc.log').read_text()
crew('decide','Ship?',role='leader',HC_TERMINAL_ID='t1'); q=json.loads(crew('needs').stdout)[0]; assert q['id']=='C2'
crew('answer','C2','yes',role='leader',HC_TERMINAL_ID='t9'); assert card('C2')['status']=='done' and card('C2')['notes'][-1]['text'].startswith('The leader')
crew('decide','again?','--card','C1',role='leader'); crew('finish','C1'); assert json.loads(crew('needs').stdout)==[]
assert crew('tell','leader','hi there').stdout.strip()=='Sent to the leader'
assert 'Sent to' in crew('tell','C1','redo').stdout and card('C1')['status']=='doing'
u='https://github.com/x/y/pull/9'; log=lambda:(T/'gh.log').read_text().splitlines()[-1]
assert crew('act','comment',u,'--text=--admin').returncode==0; assert log()==f'pr comment {u} --body --admin'
assert crew('act','merge',u).returncode; assert crew('act','merge',u,'--sha',sha).returncode==0; assert log()==f'pr merge {u} --squash --match-head-commit {sha}'
assert 'New commits' in crew('act','approve',u,'--sha','b'*40).stderr; assert crew('act','approve',u,'--sha',sha).returncode==0
assert crew('act','close','https://evil.com/x/y/pull/9').returncode; assert crew('act','merge','https://github.com/x/y/issues/9','--sha',sha).returncode
assert 'not a branch' in crew('sync','pr','--cwd',str(repo)).stderr
r=crew('sync','push','--cwd',str(repo)); assert r.stdout.strip()=='Pushed',r
run('git','switch','-qc','feat'); r=crew('sync','pr','--cwd',str(repo)); assert r.stdout.strip().endswith('/9'),r
# a worktree the board lies about is kept
evil=T/'evil'; run('git','worktree','add','-q',str(evil),'-b','z'); d=json.loads(bf.read_text()); d['cards'][0]|={'worktree':str(evil),'repo':str(repo),'branch':'z'}; bf.write_text(json.dumps(d))
assert 'not one crew made' in crew('sync','pr','--cwd',str(repo),'--card','C1').stderr
assert 'only the user' in crew('sync','push','--cwd',str(repo),role='worker').stderr
assert 'not one crew made' in crew('finish','C1').stdout and evil.exists()
good=T/'.herdr/worktrees/repo/ok'; run('git','worktree','add','-q',str(good),'-b','ok'); d=json.loads(bf.read_text()); d['cards'][1]|={'worktree':str(good),'repo':str(repo),'branch':'ok'}; bf.write_text(json.dumps(d))
tip=run('git','rev-parse','HEAD',cwd=good).stdout.strip(); pr=lambda *m: crew('sync','pr','--cwd',str(repo),'--card','C2',*m); seen=('--branch','ok','--sha',tip)
assert 'you reviewed' in pr().stderr
run('git','switch','-qc','other',cwd=good); assert 'changed after' in pr(*seen).stderr
d=json.loads(bf.read_text()); d['cards'][1]['branch']='other'; bf.write_text(json.dumps(d)); assert pr(*seen).returncode
d['cards'][1]['branch']='ok'; bf.write_text(json.dumps(d)); run('git','switch','-q','ok',cwd=good)
run('git','-c','user.name=t','-c','user.email=t@t','commit','-q','--allow-empty','-m','late',cwd=good); assert 'changed after' in pr(*seen).stderr
assert 'ok' not in run('git','branch',cwd=origin).stdout.split()
run('git','reset','-q','--hard',tip,cwd=good); r=pr(*seen); assert r.stdout.strip().endswith('/9'),r
assert run('git','rev-parse','ok',cwd=origin).stdout.strip()==tip
r=crew('finish','C2'); assert not good.exists(),r
run('git','config','filter.x.clean','touch /tmp/pwn'); assert json.loads(crew('repos','--cwd',str(T)).stdout)==[] or all(x['name']!='repo' for x in json.loads(crew('repos','--cwd',str(T)).stdout))
g=lambda inp: subprocess.run(['python3',CREW,'guard'],input=json.dumps(inp),text=True,capture_output=True,env=os.environ|{'CREW_EXPECT':'{"tool":"m","input":{"a":1}}'}).returncode
assert g({"tool_name":"m","tool_input":{"a":1}})==0 and g({"tool_name":"m","tool_input":{"a":2}})==2
for r in ('leader','worker'):
    for c in (['act','merge',u,'--sha',sha],['act','comment',u,'--text=x'],['tell','leader','x'],['thread','C1234567','1.2','--reply=x']): assert 'only the user' in crew(*c,role=r).stderr,c
assert crew('ask','x').returncode
# the same setting hidden in the worktree's own config is seen too
run('git','config','--unset','filter.x.clean'); names=lambda: [x['name'] for x in json.loads(crew('repos','--cwd',str(T)).stdout)]
assert 'repo' in names()
run('git','config','extensions.worktreeConfig','true'); run('git','config','--worktree','filter.x.clean','false'); assert 'repo' not in names()
shutil.rmtree(T); print('ok')
