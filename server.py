import jobs
from functools import lru_cache
import practice
from pathlib import Path
import hashlib, threading, subprocess, json, os, sys, shutil, tempfile, re, time, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote
from concurrent.futures import ThreadPoolExecutor
import soundfile as sf

ROOT=Path(__file__).resolve().parent
ENV=Path(os.environ.get('COVERLAB_STEMS',ROOT.parent/'Stem Separation'))
DATA=ROOT/'data'
DATA.mkdir(exist_ok=True)
PORT=int(os.getenv('COVERLAB_PORT','8765'))
URL=f'http://127.0.0.1:{PORT}'
tracks=['Guitar','Vocals','Bass','Drums','Piano','Other']
pool=ThreadPoolExecutor(1)
lock=threading.Lock()
states={}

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
                               input=body,timeout=8,check=True)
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
    d['size']=sum(st.st_size for st in stats.values())
    d['versions']={k:f'{st.st_mtime_ns}-{st.st_size}' for k,st in stats.items()}
    return dict(d,id=p.name,status='ready' if (p/'complete').exists() else states.get(p.name,'idle'))

def separate(p):
    try:
        states[p.name]='分离中'
        with (p/'analysis.log').open('w',encoding='utf8') as log:
            proc=subprocess.Popen([sys.executable,'-u',str(ROOT/'worker.py'),str(p),str(ENV)],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',errors='replace',env=dict(os.environ,PYTHONUTF8='1'))
            total=0
            for line in proc.stdout:
                log.write(line)
                match=re.search(r'(time for this track|time remaining): ([\d.]+)',line)
                if match:
                    t=float(match[2])
                    if 'remaining' in match[1] and total: states[p.name]=f'分离中 {min(99,max(1,int(100*(1-t/total))))}%'
                    else: total=t
            if proc.wait(): raise RuntimeError
        (p/'complete').touch()
    except Exception:
        states[p.name]='error'

def metadata(src,folder):
    tags={}
    try:
        fields='format_tags=artist,title:stream=index,width,height:stream_disposition=attached_pic:stream_tags=comment'
        probe=subprocess.run(['ffprobe','-v','error','-protocol_whitelist','file','-show_entries',fields,
                              '-of','json',str(src)],capture_output=True,timeout=6,check=True)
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
                                '-quality','85',str(image)],timeout=10,check=True)
                if image.stat().st_size:image.rename(dest)
    except (KeyError,ValueError,OSError,subprocess.SubprocessError):
        # Artwork is optional. Keep playable audio even if the embedded picture is corrupt.
        pass
    return tags

def upload(r):
    size=int(r.headers.get('Content-Length','0'))
    if not 0<size<=512*1024**2: raise ValueError('文件大小需在 512 MB 以内')
    name=Path(unquote(r.headers.get('X-Name','audio'))).stem[:120]
    with tempfile.TemporaryDirectory(dir=DATA) as tmp:
        h=hashlib.sha256()
        src=Path(tmp)/'input'
        with src.open('wb') as f:
            while size:
                b=r.rfile.read(min(size,1024**2))
                if not b: raise ValueError('传输中断')
                size-=len(b)
                h.update(b); f.write(b)
        p=DATA/h.hexdigest()
        if p.exists():
            if not (p/'cover.webp').exists():metadata(src,p)
            return info(p)
        out=Path(tmp)/'Original.wav'
        cmd=['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file','-i',str(src),'-map','0:a:0','-t','901','-ar','44100','-ac','2','-c:a','pcm_f32le',str(out)]
        if subprocess.run(cmd,timeout=100).returncode:raise ValueError('音频无法解码，请换用 FLAC、WAV 或 MP3')
        dur=sf.info(out).duration
        if not .3<=dur<=900:raise ValueError('当前支持 0.3 秒至 15 分钟的歌曲')
        tags=metadata(src,Path(tmp))
        artist=tags.get('artist','')[:120]
        name=tags.get('title','')[:120] or name
        src.unlink()
        (Path(tmp)/'meta.json').write_text(json.dumps(dict(title=name,artist=artist,duration=dur,created=time.time())),encoding='utf8')
        with lock:
            if not p.exists():Path(tmp).rename(p)
        return info(p)

class Handler(BaseHTTPRequestHandler):
    def reply(self,obj,mime='application/json',code=200):
        file=isinstance(obj,Path)
        if not file and not isinstance(obj,bytes):obj=json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Cache-Control','no-store')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Content-Length',str(obj.stat().st_size if file else len(obj)))
        self.end_headers()
        if file:
            with obj.open('rb') as f:shutil.copyfileobj(f,self.wfile)
        else:self.wfile.write(obj)
    def handle_req(self):
        if self.headers.get('Host')!=URL[7:] or self.headers.get('Origin',URL)!=URL:return self.send_error(403)
        post=self.command=='POST'
        # Preserve pending edits from pre-rename tabs without replacing newer sessions.
        legacy=re.fullmatch('/([0-9a-f]{64})/state',self.path)
        if post and legacy and self.headers.get('X-CoverLab')=='1':
            p=DATA/legacy[1]
            size=int(self.headers.get('Content-Length',0))
            if not p.is_dir() or not 0<size<=2000000:return self.send_error(400)
            snapshot=json.loads(self.rfile.read(size))
            with lock:
                if not p.is_dir():return self.send_error(404)
                (p/'legacy-state.json').write_text(json.dumps(snapshot),encoding='utf8')
                current=practice.state(p)
                if not current.get('parts') and snapshot.get('parts'):
                    current['parts']=snapshot['parts']
                    practice.state(p,current)
            return self.reply({})
        if post and self.headers.get('X-GuitarCoverLab')!='1':return self.send_error(403)
        url=self.path.split('?')[0]
        if url=='/upload' and post:return self.reply(upload(self))
        if url=='/library':
            return self.reply(sorted([info(f.parent) for f in DATA.glob('*/meta.json') if re.fullmatch('[a-f0-9]{64}',f.parent.name)],key=lambda item:-item['created']))
        if url=='/logo.svg' and not post:return self.reply(ROOT/'logo.svg','image/svg+xml')
        if url in ['/','/player.js','/engine.js','/style.css','/session.js','/ai.js','/audio-cache.js','/waveform.js']:
            return self.reply(ROOT/(url[1:] or 'index.html'),('text/html' if url=='/' else 'text/css' if url.endswith('css') else 'text/javascript')+'; charset=utf-8')
        m=re.fullmatch('/([0-9a-f]{64})/([A-Za-z.]+)',url)
        if m and (p:=DATA/m[1]).is_dir():
            if not post and m[2]=='cover.webp':
                with lock:
                    image=p/('custom.webp' if (p/'custom.webp').is_file() else 'cover.webp')
                    if not image.is_file():return self.send_error(404)
                    content=image.read_bytes()
                return self.reply(content,'image/webp')
            if post and m[2] in ('artwork','restoreArt'):
                size=int(self.headers.get('Content-Length',0))
                reset=m[2]=='restoreArt'
                if (reset and size) or (not reset and not 0<size<=2000000):raise ValueError('图片大小无效')
                body=None if reset else self.rfile.read(size)
                with lock:
                    if not p.is_dir():return self.send_error(404)
                    result=set_art(p,body)
                return self.reply(result)
            if m[2]=='assistant':
                if not post:return self.reply(jobs.request(p))
                size=int(self.headers.get('Content-Length',0))
                if not 0<size<=16384:raise ValueError('Invalid size')
                with lock:return self.reply(jobs.request(p,json.loads(self.rfile.read(size))))
            if post and m[2] in ('state','tempo','rename','remove','export'):
                size=int(self.headers.get('Content-Length',0))
                if not 0<=size<=2000000:raise ValueError('数据过大')
                d=json.loads(self.rfile.read(size) or b'{}')
                if m[2]=='state':return self.reply(practice.state(p,d))
                if m[2]=='tempo':return self.reply(practice.tempo(p))
                if m[2]=='export':return self.reply(practice.export(p,d),'audio/wav')
                with lock:
                    if m[2]=='rename':
                        meta=p/'meta.json'
                        v=json.loads(meta.read_text(encoding='utf8'))
                        v['title']=str(d['title']).strip()[:120] or v['title']
                        meta.with_suffix('.tmp').write_text(json.dumps(v),encoding='utf8')
                        meta.with_suffix('.tmp').replace(meta)
                    else:
                        if jobs.busy(p) or info(p)['status'] not in ('ready','idle','error') or p.resolve()!=DATA.resolve()/p.name or not (p/'Original.wav').is_file() or d.get('id')!=p.name:raise ValueError('无法移除正在处理的歌曲')
                        practice.state(p,{})
                        shutil.rmtree(p)
                return self.reply({})
            if m[2]=='state':return self.reply(practice.state(p))
            if m[2]=='split' and post:
                with lock:
                    if info(p)['status'] in ('idle','error'):
                        states[p.name]='排队中'
                        pool.submit(separate,p)
                return self.reply(info(p))
            if m[2]=='status':return self.reply(info(p))
            if m[2] in [k+'.wav' for k in ['Original']+tracks] and (p/m[2]).is_file():return self.reply(p/m[2],'audio/wav')
        self.send_error(404)
    def do_GET(self):
        try:self.handle_req()
        except (BrokenPipeError,ConnectionResetError):pass
        except ValueError as e:self.reply({'error':str(e)},code=400)
        except Exception as e:
            print(e,flush=True);self.reply({'error':'操作失败，请检查磁盘空间及 FFmpeg'},code=500)
    do_POST=do_GET

if __name__=='__main__':
    try:server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    except OSError:
        import urllib.request
        with urllib.request.urlopen(URL+'/library',timeout=3) as r:
            if not isinstance(json.load(r),list):raise
        webbrowser.open(URL);sys.exit()
    print('GuitarCoverLab v0.4.7',URL,flush=True)
    if '--silent' not in sys.argv:webbrowser.open(URL)
    server.serve_forever()
