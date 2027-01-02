import secrets, uuid
from functools import lru_cache
import practice
from pathlib import Path
import hashlib, threading, subprocess, json, os, sys, shutil, tempfile, re, time
from urllib.parse import unquote
from concurrent.futures import ThreadPoolExecutor
import soundfile as sf

ROOT=Path(__file__).resolve().parent
APP=Path(sys.executable).parent if getattr(sys,'frozen',False) else ROOT
ENV=APP.parent/'Stem Separation'
HOME=Path(os.environ.get('GCL_HOME',Path(os.getenv('LOCALAPPDATA',Path.home()))/'GuitarCoverLab'))
HOME.mkdir(exist_ok=True,parents=True)
settings=json.loads((HOME/'settings.json').read_text(encoding='utf8')) if (HOME/'settings.json').exists() else {}
ENV=Path(os.environ.get('COVERLAB_STEMS',settings.get('stems',ENV)))
DATA=Path(os.environ.get('GCL_DATA',settings.get('library',HOME/'Library')))
DATA.mkdir(exist_ok=True,parents=True)
PORT=int(os.getenv('COVERLAB_PORT','18750'))
URL=f'http://127.0.0.1:{PORT}'
tracks=['Guitar','Vocals','Bass','Drums','Piano','Other']
pool=ThreadPoolExecutor(1)
lock=threading.RLock()
states={}
processes={}
cancelled=set()

def cancel_split(key):
    with lock:
        if key not in states or states[key] in ('error','cancelled'):raise ValueError('No running job')
        cancelled.add(key)
        proc=processes.get(key)
        if proc and proc.poll() is None:proc.terminate()
        return {'song':key,'cancelRequested':True}


@lru_cache(maxsize=512)
def artist_of(path, revision):
    try:
        with sf.SoundFile(path) as stream:
            return stream.copy_metadata().get('artist','')[:120]
    except (AttributeError, OSError, RuntimeError, UnicodeError):
        return ''

def art_info(p):
    custom=(p/'custom.webp').is_file()
    image=p/('custom.webp' if custom else 'cover.webp')
    return dict(custom=custom,cover=str(image.stat().st_mtime_ns) if image.is_file() else None)

def set_art(p,body):
    custom=p/'custom.webp'
    if body is None:
        custom.unlink(missing_ok=True)
    else:
        if body[:4]!=b'RIFF' or body[8:12]!=b'WEBP':
            raise ValueError('图片格式错误')
        with tempfile.TemporaryDirectory(dir=p) as tmp:
            output=Path(tmp)/'image.webp'
            try:
                subprocess.run(['ffmpeg','-v','error','-f','image2pipe','-c:v','webp','-max_pixels','524288',
                                '-i','pipe:0','-frames:v','1','-c:v','libwebp','-quality','88',str(output)],
                               creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),input=body,timeout=8,check=True)
                if not output.stat().st_size:raise ValueError('图片为空')
                output.replace(custom)
            except (OSError,subprocess.SubprocessError) as exc:
                raise ValueError('无法保存封面，请换一张图片') from exc
    return art_info(p)

def info(p):
    d=json.loads((p/'meta.json').read_text(encoding='utf8'))
    stats={f.stem:f.stat() for f in p.glob('*.wav')}
    if 'artist' not in d and 'Original' in stats:
        d['artist']=artist_of(p/'Original.wav',stats['Original'].st_mtime_ns)
    d.update(art_info(p))
    d['records']=(p/'assistant.json').is_file()
    d['size']=sum(st.st_size for st in stats.values())
    d['versions']={k:f'{st.st_mtime_ns}-{st.st_size}' for k,st in stats.items()}
    complete=(p/'complete').exists() and all(name in stats for name in tracks)
    return dict(d,id=p.name,status='ready' if complete else job_status(p))

def reserve(p):
    """Windows releases the file lock even if a process exits unexpectedly."""
    import msvcrt
    handle=(p/'.splitting').open('a+b')
    try:
        handle.seek(0)
        msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
        return handle
    except OSError:
        handle.close()
        return None

def job_status(p):
    if p.name in states:return states[p.name]
    if (p/'.splitting').exists():
        handle=reserve(p)
        if handle is None:return '分离中'
        handle.close()
    if (p/'.cancelled').exists():return 'cancelled'
    if (p/'.failed').exists():return 'error'
    return 'idle'

def stop_job(p):
    if p.name in states:return cancel_split(p.name)
    if job_status(p)!='分离中':raise ValueError('No running job')
    (p/'.cancel').touch()
    return dict(song=p.name,cancelRequested=True)

def monitor(p,done):
    while not done.wait(.25):
        if (p/'.cancel').exists():
            try:cancel_split(p.name)
            except ValueError:pass
            return

def device(value=None):
    value=value or os.getenv('GCL_DEVICE') or settings.get('device','auto')
    if value not in ('auto','cpu','cuda'):raise ValueError('Choose auto, cpu or cuda')
    return value

def separate(p,choice=None):
    handle=reserve(p)
    if handle is None:
        states.pop(p.name,None)
        return
    done=threading.Event()
    try:
        for name in ('.cancel','.cancelled','.failed'):
            (p/name).unlink(missing_ok=True)
        threading.Thread(target=monitor,args=(p,done),daemon=True).start()
        _separate(p,choice)
        if p.name in states:(p/('.cancelled' if states[p.name]=='cancelled' else '.failed')).touch()
    finally:
        done.set()
        handle.close()
        states.pop(p.name,None)

def start_and_wait(p,choice=None):
    if info(p)['status'] in ('idle','error','cancelled'):
        if not valid_environment(ENV):raise ValueError('Configure the local separation runtime first')
        separate(p,choice)
    return info(p)

def _separate(p,choice):
    try:
        with lock:
            if p.name in cancelled:raise RuntimeError
            states[p.name]='分离中'
        with (p/'analysis.log').open('w',encoding='utf8') as log:
            proc=subprocess.Popen([str(ENV/'Runtime'/'Scripts'/'python.exe'),'-u',str(ROOT/'worker.py'),str(p),str(ENV)],creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',errors='replace',env={k:v for k,v in dict(os.environ,PYTHONUTF8='1',GCL_DEVICE=device(choice)).items() if not k.startswith('_PYI')})
            with lock:
                processes[p.name]=proc
                if p.name in cancelled and proc.poll() is None:proc.terminate()
            total=0
            label="分离中"
            for line in proc.stdout:
                log.write(line)
                if line.startswith('Device:'):
                    label='分离中 · '+line.split()[-1].upper()
                    states[p.name]=label
                match=re.search(r'(time for this track|time remaining): ([\d.]+)',line)
                if match:
                    t=float(match[2])
                    if 'remaining' not in match[1]:total=t
                    percent=min(99,max(1,round(100*(1-t/total)))) if total else 1
                    eta=f'约 {round(t/60)} 分钟' if t>=90 else f'约 {int(t)} 秒'
                    states[p.name]=f'{label} {percent}% · {eta}' if t else label+' · 收尾中'
            if proc.wait(): raise RuntimeError
        with lock:
            if p.name in cancelled:raise RuntimeError
            (p/'complete').touch()
            states.pop(p.name,None)
    except Exception:
        with lock:states[p.name]='cancelled' if p.name in cancelled else 'error'
    finally:
        with lock:
            processes.pop(p.name,None)
            cancelled.discard(p.name)

def metadata(src,folder):
    tags={}
    try:
        fields='format_tags=artist,title:stream=index,width,height:stream_disposition=attached_pic:stream_tags=comment'
        probe=subprocess.run(['ffprobe','-v','error','-protocol_whitelist','file','-show_entries',fields,
                              '-of','json',str(src)],capture_output=True,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),timeout=6,check=True)
        data=json.loads(probe.stdout)
        tags={k.lower():v for k,v in data.get('format',{}).get('tags',{}).items()}
        pictures=[s for s in data.get('streams',[]) if s.get('disposition',{}).get('attached_pic')
                  and 0<s.get('width',0)*s.get('height',0)<=32000000]
        dest=folder/'cover.webp'
        if pictures and not dest.exists():
            picture=max(pictures,key=lambda s:'front' in s.get('tags',{}).get('comment','').lower())
            with tempfile.TemporaryDirectory(dir=folder) as tmp:
                image=Path(tmp)/'cover.webp'
                subprocess.run(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file','-i',str(src),
                                '-map','0:'+str(picture['index']),'-frames:v','1','-map_metadata','-1',
                                '-vf','scale=600:600:force_original_aspect_ratio=decrease','-c:v','libwebp',
                                '-quality','85',str(image)],creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),timeout=10,check=True)
                if image.stat().st_size:image.rename(dest)
    except (KeyError,ValueError,OSError,subprocess.SubprocessError):
        # Artwork is optional. Keep playable audio even if the embedded picture is corrupt.
        pass
    return tags

def upload(r,library):
    size=int(r.headers.get('Content-Length','0'))
    if not 0<size<=512*1024**2: raise ValueError('文件大小需在 512 MB 以内')
    name=Path(unquote(r.headers.get('X-Name','audio'))).stem[:120]
    with tempfile.TemporaryDirectory(dir=library) as tmp:
        h=hashlib.sha256()
        src=Path(tmp)/'input'
        with src.open('wb') as f:
            while size:
                b=r.rfile.read(min(size,1024**2))
                if not b: raise ValueError('传输中断')
                size-=len(b)
                h.update(b); f.write(b)
        p=library/h.hexdigest()
        keep=r.headers.get('X-Keep-Source')=='1'
        if p.exists():
            if keep and not (p/'source.bin').exists():src.replace(p/'source.bin');src=p/'source.bin'
            if not (p/'cover.webp').exists():metadata(src,p)
            return info(p)
        out=Path(tmp)/'Original.wav'
        cmd=['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file','-i',str(src),'-map','0:a:0','-t','901','-ar','44100','-ac','2','-c:a','pcm_f32le',str(out)]
        if subprocess.run(cmd,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),timeout=100).returncode:raise ValueError('音频无法解码，请换用 FLAC、WAV 或 MP3')
        dur=sf.info(out).duration
        if not .3<=dur<=900:raise ValueError('当前支持 0.3 秒至 15 分钟的歌曲')
        tags=metadata(src,Path(tmp))
        artist=tags.get('artist','')[:120]
        name=tags.get('title','')[:120] or name
        if keep:src.rename(Path(tmp)/'source.bin')
        else:src.unlink()
        (Path(tmp)/'meta.json').write_text(json.dumps(dict(title=name,artist=artist,duration=dur,created=time.time())),encoding='utf8')
        with lock:
            if not p.exists():Path(tmp).rename(p)
        return info(p)


def songs(library):
    return sorted([info(f.parent) for f in library.glob('*/meta.json')
                   if re.fullmatch('[a-f0-9]{64}',f.parent.name)],key=lambda item:-item['created'])

def track_path(library,song,track):
    if not re.fullmatch('[a-f0-9]{64}',song) or track not in ['Original']+tracks:
        raise ValueError('无效音轨')
    p=library/song/(track+'.wav')
    if not p.is_file():raise ValueError('声部尚未生成')
    return p

def start_split(p,choice=None):
    choice=device(choice)
    with lock:
        if info(p)['status'] in ('idle','error','cancelled'):
            if not valid_environment(ENV):
                raise ValueError('请在曲库中配置分轨目录，需要 Runtime 和 Models')
            states[p.name]='排队中'
            pool.submit(separate,p,choice)
    return info(p)

def gpu():
    try:
        cmd=['nvidia-smi','--query-gpu=name','--format=csv,noheader']
        result=subprocess.run(cmd,capture_output=True,timeout=4,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        return result.stdout.decode(errors='replace').strip()
    except (OSError,subprocess.SubprocessError):
        return ''

def save_settings(**updates):
    with lock:
        target=HOME/'settings.json'
        new={**settings,**updates}
        target.with_suffix('.tmp').write_text(json.dumps(new),encoding='utf8')
        target.with_suffix('.tmp').replace(target)
        settings.update(updates)

class Sessions:
    # Live transport is ephemeral. Never infer it from saved practice positions.
    def __init__(self):
        self.live={}
        self.token=secrets.token_urlsafe(32)

    def report(self,library,data):
        client=data['client']
        with lock:
            if data.get('closed'):
                self.live.pop(client,None)
                return {}
            song=data['song']
            if song is None:
                self.active()
                self.live[client]=(time.monotonic(),data)
                return {}
            if not re.fullmatch('[a-f0-9]{64}',song):raise ValueError('无效歌曲')
            self.active()
            self.live[client]=(time.monotonic(),data)
            if not (library/song/'meta.json').exists():
                self.live.pop(client,None)
                return {}
            # Avoid deserializing the full set of clips on every transport tick.
            if practice.revision(library/song)==data.get('revision'):return {}
            saved=practice.read(library/song)
            if saved['revision']!=data.get('revision'):
                return dict(revision=saved['revision'],parts=saved['state'].get('parts',[]))
            return {}

    def active(self):
        with lock:
            self.live={k:v for k,v in self.live.items() if time.monotonic()-v[0]<5}
            return [v[1] for v in self.live.values()]

def append_clip(library,req):
    song=req['song']
    if type(req.get('a'))!=int or type(req.get('b'))!=int:raise ValueError('需要整数采样点')
    with lock:
        end=sf.info(track_path(library,song,'Original')).frames
        a,b=int(req['a']),int(req['b'])
        if not 0<=a<b<=end or b-a<4410:raise ValueError('无效播放范围')
        p=library/song
        saved=practice.read(p)
        state=saved['state']
        item=dict(id=uuid.uuid4().hex,A=a,B=b,name=str(req['name'])[:120],note='',
                  controls={'speed':'100'},mode=0,mix=[],loop=True)
        state.setdefault('parts',[]).append(item)
        if len(json.dumps(state).encode())>1800000:raise ValueError('当前歌曲的片段记录过大')
        return dict(item=item,revision=practice.write(p,state,req['revision']))

def records(p):
    file=p/'assistant.json'
    return json.loads(file.read_text(encoding='utf8')) if file.is_file() else []

def valid_environment(folder):
    return all((folder/name).is_file() for name in ('Runtime/Scripts/python.exe',
        'Models/BS-Rofo-SW-Fixed.ckpt','Models/BS-Rofo-SW-Fixed.yaml'))

def migrate(source,library):
    import sqlite3
    from contextlib import closing
    if source.resolve()==library.resolve():raise ValueError('请选择另一份曲库')
    count=0
    # The source database remains read-only, including for pre-revision libraries.
    for item in songs(source):
        key=item['id']
        dest=library/key
        if dest.exists():continue
        old=source/key
        if not (old/'Original.wav').is_file():continue
        state={}
        database=source/'practice.sqlite'
        if database.is_file():
            with closing(sqlite3.connect(database.as_uri()+'?mode=ro',uri=True)) as db:
                row=db.execute('select value from practice where id=?',(key,)).fetchone()
                if row:state=json.loads(row[0])
        with tempfile.TemporaryDirectory(dir=library) as tmp:
            staging=Path(tmp)/'song'
            staging.mkdir()
            for f in old.iterdir():
                if f.name in ('meta.json','complete','cover.webp','custom.webp','assistant.json','legacy-state.json','source.bin') or f.name in [k+'.wav' for k in ['Original']+tracks]:
                    if f.resolve().parent==old.resolve():shutil.copy2(f,staging/f.name)
            with lock:
                if dest.exists():continue
                staging.rename(dest)
                try:practice.state(dest,state)
                except Exception:
                    dest.rename(staging)
                    raise
        count+=1
    return count
