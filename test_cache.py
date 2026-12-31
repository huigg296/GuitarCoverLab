"""Browser smoke test with an isolated library, profile and loopback port."""
import server, json, tempfile, threading, os, subprocess, time
from pathlib import Path
import numpy as np
import soundfile as sf

script=b"""<script type=module>
const phase=Number(sessionStorage.phase||0)
let busy=false
setInterval(async()=>{
 if(busy||!document.querySelector('#split').textContent.includes('6_READY'))return
 busy=true
 const cache=await import('/audio-cache.js')
 const songs=await (await fetch('/library')).json()
 const bytes=await cache.reconcile(songs)
 if(!bytes)throw Error('no cache')
 if(phase===3){
  document.querySelector('#history').click()
  await new Promise(r=>setTimeout(r,250))
  window.confirm=()=>true
  document.querySelector('#purge').click()
  await new Promise(r=>setTimeout(r,250))
  if(await cache.reconcile(songs))throw Error('clear failed')
 }
 if(phase===4){
  const src=await (await fetch('/audio-cache.js')).text()
  const small=await import(URL.createObjectURL(new Blob([src.replace('2*1024**3',String(Math.floor(bytes/2)))],{type:'text/javascript'})))
  const capped=await small.reconcile(songs)
  if(capped===0||capped>bytes/2)throw Error('eviction failed')
  if(await cache.reconcile([])!==0)throw Error('orphan cleanup failed')
  if(await cache.reconcile(songs)!==0)throw Error('stale cache')
 }
 await fetch('/step',{method:'POST',body:String(phase)})
 if(phase<4){sessionStorage.phase=phase+1;location.reload()}
},200)
</script>""".replace(b'6_READY','六轨就绪'.encode())

def run():
    done=threading.Event()
    counts=[]
    requests=[]
    class Probe(server.Handler):
        def log_message(self,*args):pass
        def do_GET(self):
            if self.path=='/':return self.reply((server.ROOT/'index.html').read_bytes()+script,'text/html; charset=utf-8')
            if self.path.endswith('.wav'):requests.append(self.path.split('/')[-1])
            super().do_GET()
        def do_POST(self):
            if self.path!='/step':return super().do_POST()
            n=int(self.rfile.read(int(self.headers['Content-Length'])))
            counts.append(list(requests))
            requests.clear()
            if n==1:
                f=folder/'Guitar.wav'
                os.utime(f,(time.time()+10,time.time()+10))
            self.reply({})
            if n==4:done.set()
    with tempfile.TemporaryDirectory() as tmp,server.ThreadingHTTPServer(('127.0.0.1',0),Probe) as http:
        server.URL='http://127.0.0.1:'+str(http.server_port)
        server.DATA=Path(tmp)/'data'
        folder=server.DATA/('a'*64)
        folder.mkdir(parents=True)
        (folder/'meta.json').write_text(json.dumps(dict(created=1,title='Test',duration=2)))
        for name in ['Original']+server.tracks:
            sf.write(folder/(name+'.wav'),np.zeros((88200,2)),44100,subtype='FLOAT')
        (folder/'complete').touch()
        threading.Thread(target=http.serve_forever,daemon=True).start()
        chrome=Path(os.environ['ProgramFiles'])/'Google/Chrome/Application/chrome.exe'
        proc=subprocess.Popen([str(chrome),'--headless=new','--no-first-run','--disable-background-networking',
            '--user-data-dir='+tmp+'/profile',server.URL],stderr=subprocess.DEVNULL)
        try:
            done.wait(25)
            print(counts,requests,flush=True)
            assert list(map(len,counts))==[7,0,1,0,7] and counts[2]==['Guitar.wav']
        finally:
            proc.terminate()
            proc.wait()
            http.shutdown()
            time.sleep(.6)

if __name__=='__main__':run()
