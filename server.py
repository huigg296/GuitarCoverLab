from pathlib import Path
import bridge, core, practice, json, re, shutil, webbrowser, sys
from core import ROOT, DATA, PORT, URL, lock, info, set_art, tracks, metadata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
sessions=core.Sessions()
mail=bridge.Mailbox()

class Handler(BaseHTTPRequestHandler):
    def body(self):
        size=int(self.headers.get('Content-Length',0))
        if not 0<size<=64000:raise ValueError('无效的请求')
        return json.loads(self.rfile.read(size))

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
        if post and self.headers.get('X-GuitarCoverLab')!='1':return self.send_error(403)
        url=self.path.split('?')[0]
        if url=='/upload' and post:return self.reply(core.upload(self,DATA))
        if url=='/library':return self.reply(core.songs(DATA))
        if url.startswith('/v1/'):
            if not core.secrets.compare_digest(self.headers.get('X-GCL-Key',''),sessions.token):
                return self.send_error(403)
            if url=='/v1/info':
                return self.reply(dict(version='0.6.1',library=str(DATA),sessions=sessions.active()))
            if url=='/v1/jobs' and not post:
                return self.reply([{'id':d['id'],'status':d['status']} for d in core.songs(DATA) if d['status']!='idle'])
            if not post and re.fullmatch('/v1/job/[a-f0-9]{64}',url):
                return self.reply(info(DATA/url.split('/')[-1]))
            if url=='/v1/control' and post:
                d=self.body()
                target=next((s for s in sessions.active() if s['client']==d['client']),None)
                if not target or target['song']!=d['song']:raise ValueError('Player changed')
                return self.reply(mail.send(d['client'],d['song'],d['action']))
            if url=='/v1/write' and post:
                d=self.body()
                core.track_path(DATA,d['song'],'Original')
                p=DATA/d['song']
                if d['op']=='cancel':return self.reply(core.stop_job(p))
                if d['op']=='split':return self.reply(core.start_split(p,d.get('device')))
                if d['op']=='library':
                    if d['change']['op']=='remove' and any(s['song']==p.name for s in sessions.active()):
                        raise ValueError('Close song before removal')
                    return self.reply(bridge.library_edit(p,d['change']))
                if d['op']=='clip':return self.reply(bridge.edit_clip(p,d['change']))
            if url=='/v1/sessions' and not post:return self.reply(sessions.active())
            if url=='/v1/clips' and post:return self.reply(core.append_clip(DATA,self.body()))
            return self.send_error(405)
        if url=='/heartbeat' and post:
            data=self.body()
            result=sessions.report(DATA,data)
            if not data.get('closed'):result['command']=mail.poll(data['client'])
            return self.reply(result)
        if url=='/ack' and post:
            data=self.body()
            sessions.report(DATA,data['state'])
            mail.acknowledge(data)
            return self.reply({})
        if url=='/logo.svg' and not post:return self.reply(ROOT/'logo.svg','image/svg+xml')
        if url in ['/','/player.js','/engine.js','/style.css','/session.js','/records.js','/audio-cache.js','/waveform.js']:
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
            if m[2]=='records' and not post:return self.reply(core.records(p))
            if post and m[2] in ('state','tempo','rename','remove','export'):
                size=int(self.headers.get('Content-Length',0))
                if not 0<=size<=2000000:raise ValueError('数据过大')
                d=json.loads(self.rfile.read(size) or b'{}')
                if m[2]=='state':
                    with lock:
                        if not p.is_dir():return self.send_error(404)
                        return self.reply(dict(revision=practice.write(p,d['state'],d['revision'])))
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
                        if info(p)['status'] not in ('ready','idle','error','cancelled') or p.resolve()!=DATA.resolve()/p.name or not (p/'Original.wav').is_file() or d.get('id')!=p.name:raise ValueError('无法移除正在处理的歌曲')
                        practice.state(p,{})
                        shutil.rmtree(p)
                return self.reply({})
            if m[2]=='state':return self.reply(practice.read(p))
            if m[2]=='cancel' and post:return self.reply(core.stop_job(p))
            if m[2]=='split' and post:return self.reply(core.start_split(p))
            if m[2]=='status':return self.reply(info(p))
            if m[2] in [k+'.wav' for k in ['Original']+tracks] and (p/m[2]).is_file():return self.reply(p/m[2],'audio/wav')
        self.send_error(404)
    def do_GET(self):
        try:self.handle_req()
        except ConnectionError:pass
        except practice.Conflict as e:self.reply({'error':str(e)},code=409)
        except (ValueError,KeyError,TypeError) as e:self.reply({'error':str(e)},code=400)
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
    print('GuitarCoverLab v0.6.1',URL,flush=True)
    if '--silent' not in sys.argv:webbrowser.open(URL)
    discovery=core.HOME/'instance.json'
    discovery.write_text(json.dumps(dict(url=URL,pid=core.os.getpid(),key=sessions.token)),encoding='utf8')
    try:server.serve_forever()
    finally:discovery.unlink(missing_ok=True)
