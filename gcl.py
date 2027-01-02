"""GuitarCoverLab CLI. Stdout is a single JSON envelope, except help and binary pipes."""
import argparse, json, os, re, subprocess, sys, time, urllib.request, urllib.error, uuid
from pathlib import Path
from urllib.parse import quote

VERSION='0.6.1'
FROZEN=getattr(sys,'frozen',False)
ROOT=Path(sys.executable if FROZEN else __file__).resolve().parent
if FROZEN:
    import ctypes
    ctypes.windll.kernel32.SetDllDirectoryW(None)
    os.environ['PATH']=str(ROOT/'_internal/tools')+os.pathsep+os.environ['PATH']
import core, practice, bridge
SEC=44100
TRACKS=['Original']+core.tracks
CHANNELS={'left':'L','right':'R','mid':'Mid','side':'Side','stereo':'Stereo','l':'L','r':'R'}
OPENER=urllib.request.build_opener(urllib.request.ProxyHandler({}))

class Failure(Exception):
    def __init__(self,code,message):
        self.code=code
        super().__init__(message)

def require(ok,msg,code='invalid'):
    if not ok:raise Failure(code,msg)

def seconds(x):
    parts=str(x).split(':')
    require(1<=len(parts)<=3 and all(re.fullmatch(r'\d+(?:\.\d+)?',t) for t in parts),'Expected seconds or mm:ss.sss')
    value=0
    for t in parts:value=value*60+float(t)
    return round(value*SEC)

def track(name):
    for k in TRACKS:
        if name.lower()==k.lower():return k
    raise Failure('invalid','Choose '+', '.join(TRACKS))

def number(value,lo,hi):
    n=int(str(value).removesuffix('%'))
    require(lo<=n<=hi,f'Expected {lo}..{hi}')
    return n

def channel(value):
    require(value.lower() in CHANNELS,'Unknown channel')
    return CHANNELS[value.lower()]

def endpoint():
    file=core.HOME/'instance.json'
    if not file.exists():return None
    d=json.loads(file.read_text(encoding='utf8'))
    require(re.fullmatch(r'http://127\.0\.0\.1:[0-9]+',d['url']),'Invalid local endpoint')
    return d

def rpc(d,path,body=None):
    headers={'X-GCL-Key':d['key'],'X-GuitarCoverLab':'1'}
    data=None if body is None else json.dumps(body).encode()
    req=urllib.request.Request(d['url']+'/v1/'+path,data,headers)
    try:
        with OPENER.open(req,timeout=15) as r:return json.load(r)
    except urllib.error.HTTPError as e:
        try:msg=json.load(e)['error']
        except Exception:msg=f'HTTP {e.code} (requires desktop 0.6)'
        raise Failure('conflict' if e.code==409 else 'rejected',msg)
    except OSError as e:raise Failure('unreachable',str(e))

def launch():
    cmd=[str(ROOT/'GuitarCoverLab.exe')] if FROZEN else [sys.executable,str(ROOT/'desktop.py')]
    subprocess.Popen(cmd,cwd=ROOT,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                     creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))

class Context:
    def __init__(self,args):
        self.args=args
        self.d=endpoint()
        self.live=[]
        self.lib=core.DATA
        if self.d:
            try:info=rpc(self.d,'info')
            except Failure as err:
                if err.code!='unreachable':raise
                self.d=None
            else:
                self.live=info['sessions']
                self.lib=Path(info['library'])
        if args.session:self.live=[s for s in self.live if s['client']==args.session]
        self.s=self.live[0] if len(self.live)==1 else None

    def song(self):
        key=self.args.song
        if key:
            require(re.fullmatch('[a-f0-9]{8,64}',key),'Use the song id (at least 8 characters)')
            rows=[p for p in self.lib.glob(key+'*') if (p/'meta.json').is_file() and re.fullmatch('[a-f0-9]{64}',p.name)]
            require(len(rows)==1,'Song missing or ambiguous','song')
            p=rows[0]
        else:
            require(self.s and self.s.get('song'),'Pass --song ID or open a song in one player','no_song')
            p=self.lib/self.s['song']
        require(p.resolve()==self.lib.resolve()/p.name and (p/'meta.json').is_file(),'Invalid song')
        return p

    def current(self,p=None):
        require(self.s,'Choose one live player with --session','no_session')
        if p:require(self.s['song']==p.name,'Player changed or a different song is open','changed')
        return self.s

    def control(self,action,p=None):
        s=self.current(p)
        if self.args.dry_run:return {'action':action,'target':s['song']}
        return rpc(self.d,'control',dict(client=s['client'],song=s['song'],action=action))

    def refresh(self,p):
        if self.s and self.s['song']==p.name:
            try:self.control(dict(op='refresh'),p)
            except Failure:return False
            return True
        return False

def source_range(ctx,p,required=False):
    a=ctx.args
    frames=core.sf.info(core.track_path(ctx.lib,p.name,'Original')).frames
    if a.selection:
        require(a.start is None and a.to is None,'Use --selection or a range')
        s=ctx.current(p)
        i,j=s['a'],s['b']
    else:
        if required:require(a.start is not None and a.to is not None,'Specify --from and --to')
        i=seconds(a.start or 0)
        j=frames if a.to is None else seconds(a.to)
    require(i is not None and j is not None and 0<=i<j<=frames,'No valid range')
    return i,j

def render(ctx,p):
    a=ctx.args
    i,j=source_range(ctx,p)
    speed=number(a.speed or '100',50,125)/100
    ch=channel(a.channel or 'stereo')
    if a.mix=='current':
        live=ctx.current(p)
        levels=live['levels']
        if not a.channel:ch=live['channel']
    elif a.mix=='backing':levels=[0,0,1,1,1,1,1]
    else:levels=[int(x==track(a.track)) for x in TRACKS]
    require(not any(levels[1:]) or (p/'complete').exists(),'Separation incomplete')
    spec=dict(start=i,end=j,channel=ch,speed=speed,levels=levels)
    if a.dry_run:return spec
    if a.out:
        path=Path(a.out).resolve()
        require(path.suffix.lower()=='.wav','Choose a .wav path')
        require(not path.is_relative_to(ctx.lib.resolve()),'Keep exports outside the library')
        require(not path.exists(),'Output exists','exists')
    raw=practice.export(p,spec)
    if a.pipe:
        sys.stdout.buffer.write(raw)
        return None
    if not a.out:
        folder=core.HOME/'Exports'
        folder.mkdir(exist_ok=True)
        path=folder/(uuid.uuid4().hex+'.wav')
    with path.open('xb') as f:f.write(raw)
    return dict(path=str(path),bytes=len(raw),**spec)

def file_import(ctx,path,keep):
    path=Path(path).resolve()
    require(path.is_file(),'File not found')
    headers={'Content-Length':str(path.stat().st_size),'X-Name':quote(path.name),'X-Keep-Source':str(int(keep))}
    with path.open('rb') as f:
        if ctx.d:
            req=urllib.request.Request(ctx.d['url']+'/upload',f,{**headers,'X-GuitarCoverLab':'1'})
            with OPENER.open(req,timeout=150) as r:return json.load(r)
        return core.upload(argparse.Namespace(headers=headers,rfile=f),ctx.lib)

def clip(ctx,p,op):
    a=ctx.args
    snap=practice.read(p)
    parts=snap['state'].get('parts',[])
    if op=='list':return dict(revision=snap['revision'],clips=parts)
    change=dict(op=op,revision=a.revision if a.revision is not None else snap['revision'])
    if op!='create':
        require(a.value and any(c['id']==a.value for c in parts),'Unknown clip id')
        change['id']=a.value
    if op=='open':return ctx.control(dict(op='clip',id=a.value),p)
    if op=='remove':require(a.yes or a.dry_run,'Confirm with --yes','confirmation')
    if op=='create':
        require(a.name,'Provide --name')
        if ctx.s and ctx.s['song']==p.name:change['capture']=ctx.s['settings']
    if op=='create' or a.selection or a.start or a.to:
        change['A'],change['B']=source_range(ctx,p,True)
    if a.name:change['name']=a.name
    if a.note is not None:change['note']=a.note
    if a.speed:change['speed']=number(a.speed,50,125)
    if a.dry_run:return change
    if ctx.d:return rpc(ctx.d,'write',dict(song=p.name,op='clip',change=change))
    return bridge.edit_clip(p,change)


def live_action(ctx,p,cmd,op):
    a=ctx.args
    s=ctx.current(p)
    controls=s['settings']['controls']
    vals={}
    if cmd in ('play','pause'):return dict(op=cmd)
    if cmd=='seek':
        n=seconds(op)
        require(n<core.sf.info(p/'Original.wav').frames,'Beyond track')
        return dict(op='seek',n=n)
    if cmd=='listen':return dict(op='mode',mode=['original','guitar','backing','mix'].index(op))
    if cmd=='channel':vals['channel']=channel(op)
    if cmd=='speed':vals['speed']=number(a.value,50,125)
    if cmd=='view':return dict(op='view',value=op)
    if cmd=='mixer':
        if op=='get':return s['settings']['mix']
        if op=='reset':return dict(op='mix',reset=True)
        k=TRACKS.index(track(a.value))-1
        require(k>=0,'Mixer requires a stem')
        if op=='set':change=dict(v=number(a.extra,0,120)/100)
        else:
            key='s' if op=='solo' else 'm'
            require(a.extra in ('on','off',None),'Use on/off')
            change={key:a.extra!='off'}
            if change[key]:change['s' if key=='m' else 'm']=False
        return dict(op='mix',index=k,change=change)
    if cmd in ('loop','selection'):
        if op=='get':return {k:s[k] for k in ('a','b','loop')}
        if op=='clear':return dict(op='range',a=None,b=None,loop=False)
        if op in ('on','off'):
            require(op=='off' or s['a'] is not None and s['b'] is not None,'Select a range first')
            return dict(op='loop',value=op=='on')
        if op=='move':
            require(s['a'] is not None and s['b'] is not None,'No selection')
            shift=round(float(a.by)*SEC)
            i,j=s['a']+shift,s['b']+shift
            require(0<=i<j<=core.sf.info(p/'Original.wav').frames,'Outside song')
        else:i,j=source_range(ctx,p,True)
        require(j-i>=4410,'Minimum 100 ms')
        return dict(op='range',a=i,b=j,loop=cmd=='loop')
    if cmd=='tempo':
        if op=='set':
            n=float(a.value)
            require(25<=n<=400,'BPM 25..400')
            vals['bpm']=n
        if op=='origin':vals['offset']=seconds(a.value) if a.value else s['position']
    if cmd=='metronome':
        if op=='get':return controls
        if op in ('on','off'):vals['metro']=op=='on'
        if op=='beats':vals['meter']=number(a.value,1,16)
        if op=='pattern':
            require(re.fullmatch('[012]{1,16}',a.value),'One digit per beat: 2 accent, 1 normal, 0 silent')
            vals.update(meter=len(a.value),pattern=a.value)
        if op=='count-in':
            require(a.value in ('0','1','2','4'),'Choose 0/1/2/4 bars')
            vals.update(bars=int(a.value),repeatPre=a.repeat)
        if op=='subdivision':vals['division']=number(a.value,1,4)
        if op=='volume':vals['level']=number(a.value,0,100)
    if cmd=='practice':
        if op=='ramp':
            inc=number(a.step,0,10)
            require(inc in (0,5,10),'Step 0/5/10')
            vals.update(inc=inc,every=number(a.every,1,99),goal=number(a.target,50,125))
        if op=='gap':vals['gap']=number(a.value,0,2)
        if op=='volume':vals['music']=number(a.value,0,100)
    require(vals,'No change specified')
    return dict(op='settings',values=vals)

def run(a):
    cmd,op=a.command,a.operation
    if cmd=='version':return dict(version=VERSION)
    if cmd=='schema':return dict(commands=commands,options=parser.format_help(),sampleRate=SEC)
    if cmd=='doctor':
        return dict(version=VERSION,home=str(core.HOME),library=str(core.DATA),stems=str(core.ENV),
                    gpu=core.gpu(),device=core.device(),configured=core.valid_environment(core.ENV),
                    ffmpeg=core.shutil.which('ffmpeg'),ffprobe=core.shutil.which('ffprobe'),endpoint=bool(endpoint()))
    if cmd=='open' and a.dry_run:return {'open':a.song or 'desktop'}
    ctx=Context(a)
    if cmd=='open' or (cmd=='library' and op=='open'):
        if a.dry_run:return {'open':a.song}
        if not ctx.d:
            launch()
            for _ in range(64):
                time.sleep(.25)
                ctx=Context(a)
                if ctx.s:break
        ctx.current()
        if a.song:return ctx.control(dict(op='open',id=ctx.song().name))
        return ctx.s
    if cmd=='session' and op=='list':return ctx.live
    if cmd=='session':return ctx.current()
    if cmd=='status':
        s=ctx.s
        return dict(running=bool(ctx.d),session=s,sessions=len(ctx.live),
                    song=core.info(ctx.lib/s['song']) if s and s.get('song') else None)
    if cmd=='library':
        if op=='import':
            if a.dry_run:return dict(importPath=a.value)
            return file_import(ctx,a.value,a.keep_source)
        if op in ('list','search'):
            query=(a.value or '').casefold()
            return [dict(id=r['id'],title=r['title'],artist=r.get('artist',''),duration=r['duration'],status=r['status'])
                    for r in core.songs(ctx.lib) if query in (r['title']+' '+r.get('artist','')).casefold()]
    if cmd=='jobs' and op=='list':
        return rpc(ctx.d,'jobs') if ctx.d else [dict(id=r['id'],status=r['status']) for r in core.songs(ctx.lib) if r['status']!='idle']
    p=ctx.song()
    if cmd=='library':
        if op=='info':return core.info(p)
        if op=='remove':require(a.song and (a.yes or a.dry_run),'Require --song and --yes','confirmation')
        change=dict(op=op,name=a.value)
        if a.dry_run:return dict(song=p.name,change=change)
        if not ctx.d:return bridge.library_edit(p,change)
        result=rpc(ctx.d,'write',dict(song=p.name,op='library',change=change))
        if op=='rename':ctx.refresh(p)
        return result
    if cmd=='tracks':
        return [dict(track=k,path=str(p/(k+'.wav')),frames=core.sf.info(p/(k+'.wav')).frames,channels=2,rate=SEC)
                for k in TRACKS if (p/(k+'.wav')).is_file() and (k=='Original' or (p/'complete').exists())]
    if cmd=='audio' and op=='path':
        require(a.track.lower() in ('source','original') or (p/'complete').exists(),'Separation incomplete')
        path=p/'source.bin' if a.track=='source' else core.track_path(ctx.lib,p.name,track(a.track))
        require(path.is_file(),'Source not retained. Use original or reimport with --keep-source')
        return {'path':str(path),'readOnly':True}
    if cmd in ('audio','export'):return render(ctx,p)
    if cmd in ('separate','jobs'):
        if not ctx.d and cmd=='separate' and op=='start' and not a.dry_run:
            require(a.song,'Pass --song for an offline job')

            if a.wait:
                result=core.start_and_wait(p,a.device)
                if result['status'] in ('ready','error','cancelled'):return result
                op='wait'
            elif core.info(p)['status'] not in ('idle','error','cancelled'):return core.info(p)
            if op=='start':
                require(core.valid_environment(core.ENV),'Configure the local separation runtime first')
                command=[sys.executable]+([] if FROZEN else [str(ROOT/'gcl.py')])
                env=dict(os.environ,PYINSTALLER_RESET_ENVIRONMENT='1',GCL_DEVICE=core.device(a.device))
                proc=subprocess.Popen(command+['separate','--song',p.name,'--wait'],env=env,
                    creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0),stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                for _ in range(100):
                    if proc.poll() is not None or core.job_status(p)=='分离中':break
                    time.sleep(.05)
                return core.info(p)
        if not ctx.d and op=='cancel' and not a.dry_run:return core.stop_job(p)
        if op in ('start','cancel'):
            if a.dry_run:return dict(song=p.name,action=op)
            require(ctx.d,'No job service')
            result=rpc(ctx.d,'write',dict(song=p.name,device=a.device,op='split' if op=='start' else 'cancel'))
            ctx.refresh(p)
            if not a.wait:return result
        deadline=time.monotonic()+a.timeout
        while True:
            result=rpc(ctx.d,'job/'+p.name) if ctx.d else core.info(p)
            if op=='status' or result['status'] in ('ready','idle','error','cancelled'):return result
            require(time.monotonic()<deadline,'Job still running','timeout')
            time.sleep(.5)
    if cmd=='clips':return clip(ctx,p,op)
    if cmd=='tempo' and op=='analyze':return practice.tempo(p)
    action=live_action(ctx,p,cmd,op)
    return action if op=='get' else ctx.control(action,p)

commands={
 'status':'','doctor':'','schema':'','version':'','open':'','session':'list get',
 'library':'list search:query info import:file open rename:title remove',
 'tracks':'list','audio':'path extract','export':'','separate':'start status',
 'jobs':'list status wait cancel','play':'','pause':'','seek':'TIME',
 'listen':'original guitar backing mix','channel':'left right stereo mid side',
 'mixer':'get set:stem,percent mute:stem[,on/off] solo:stem[,on/off] reset',
 'speed':'set:percent','view':'focus fit','selection':'get set clear',
 'loop':'get set on off move','tempo':'analyze set:bpm origin:[time]',
 'metronome':'get on off beats:n pattern:digits subdivision:n count-in:bars volume:percent',
 'practice':'ramp gap:seconds volume:percent',
 'clips':'list create update:id open:id remove:id',
}
class Parser(argparse.ArgumentParser):
    def error(self,message):raise Failure('usage',message)

parser=Parser(prog='gcl',description='GuitarCoverLab 0.6 • local music tools. JSON by default. Time in seconds or mm:ss.sss.',
              epilog='\n'.join('  '+k+' '+v for k,v in commands.items()),formatter_class=argparse.RawDescriptionHelpFormatter,allow_abbrev=False)
parser.add_argument('--device',choices=['auto','cuda','cpu'])
parser.add_argument('command',choices=commands)
for key in ('operation','value','extra'):parser.add_argument(key,nargs='?')
for flag,helptext in {
 'song':'song ID or unique prefix (default: current song)','session':'player client id','track':'original/guitar/vocals/bass/drums/piano/other/source',
 'mix':'current or backing','channel':'stereo, left, right, mid, side','from':'start time','to':'end time','by':'loop shift in seconds',
 'speed':'percent 50..125','out':'new WAV path','name':'clip name','note':'clip note','step':'ramp 0,5,10','every':'loops per step','target':'goal percent',
 'fields':'comma-separated JSON keys','revision':'expected practice revision','timeout':'job timeout seconds'}.items():
    parser.add_argument('--'+flag,dest='start' if flag=='from' else flag,help=helptext,type=int if flag in ('revision','timeout') else str,
                        default={'track':'original','step':'5','target':'100','every':'3','timeout':600}.get(flag))
for flag,desc in {'selection':'use live range','dry-run':'preview changes','yes':'confirm removal','repeat':'count in every loop',
                  'keep-source':'retain original bytes on import','pipe':'emit binary WAV instead of JSON','wait':'wait for job','json':'structured output (default)'}.items():
    parser.add_argument('--'+flag,action='store_true',help=desc)

def validate(a):
    pattern=commands[a.command]
    pair=(a.command,a.operation)
    allowed={'--song','--session','--fields','--dry-run','--json'}
    if a.command=='export' or pair==('audio','extract'):
        allowed.update('--selection --from --to --track --channel --out --pipe --speed --mix'.split())
        require(not a.mix or not any(t.split('=')[0]=='--track' for t in sys.argv),'Choose --mix or --track')
    if pair==('audio','path'):allowed.add('--track')
    if a.command in ('loop','selection','clips') and a.operation in ('set','create','update'):
        allowed.update(['--selection','--from','--to'])
    if a.command=='clips' and a.operation in ('create','update','remove'):
        allowed.add('--revision')
        if a.operation!='remove':allowed.update(['--name','--note','--speed'])
    if a.operation=='remove':allowed.add('--yes')
    if pair==('loop','move'):allowed.add('--by')
    if pair==('library','import'):allowed.add('--keep-source')
    if pair==('metronome','count-in'):allowed.add('--repeat')
    if pair==('practice','ramp'):allowed.update(['--step','--every','--target'])
    if a.command=='separate' and a.operation in (None,'start'):allowed.update(['--wait','--device'])
    if pair==('jobs','wait'):allowed.add('--timeout')
    for token in sys.argv[1:]:
        if token.startswith('--'):require(token.split('=')[0] in allowed,'Unsupported option '+token.split('=')[0],'usage')
    if a.command=='separate' and not a.operation:a.operation='start'
    if a.command=='seek':
        require(a.operation and not a.value,'seek TIME')
    elif pattern:
        opts={t.partition(':')[0]:t.partition(':')[2] for t in pattern.split()}
        require(a.operation in opts,a.command+' '+pattern,'usage')
        form=opts[a.operation]
        count=int(a.value is not None)+int(a.extra is not None)
        require((not form and not count) or (form and form.split('[')[0].count(',')+int(not form.startswith('['))<=count<=1+form.count(',')),a.command+' '+a.operation+' '+form,'usage')
    else:require(a.operation is None,'Unexpected arguments','usage')
    require(not a.mix or a.mix in ('current','backing'),'Invalid mix')
    require(not a.pipe or (not a.out and (a.command=='export' or a.command=='audio' and a.operation=='extract')),'--pipe requires audio extract or export without --out')
    require(not a.fields or a.command in ('status','doctor','session','tracks','library','clips','schema','version') and a.operation not in ('create','open','remove','rename','update','import'),'--fields is for queries only')

def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        args=parser.parse_intermixed_args()
        validate(args)
        result=run(args)
        if result is None:return
        if args.fields:
            def project(d):return {k:d[k] for k in args.fields.split(',') if k in d}
            result=[project(d) for d in result] if isinstance(result,list) else project(result)
        print(json.dumps(dict(ok=True,data=result),ensure_ascii=False,allow_nan=False))
    except Exception as e:
        code='conflict' if isinstance(e,practice.Conflict) else getattr(e,'code','invalid')
        print(json.dumps(dict(ok=False,error=dict(code=code,message=str(e))),ensure_ascii=False))
        sys.exit(3 if code=='conflict' else 2)
if __name__=='__main__':main()
