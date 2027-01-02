"""Real CLI and a real player over a loopback-only synthetic library."""
import os, json, sys, subprocess, time, tempfile, threading
from pathlib import Path
import numpy as np
import soundfile as sf

def suite():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        home=Path(temp)
        os.environ['GCL_HOME']=temp
        os.environ.pop('GCL_DATA',None)
        import server,core,practice
        launcher=[os.environ['GCL_TEST_CLI']] if 'GCL_TEST_CLI' in os.environ else [sys.executable,'gcl.py']
        def g(*args,error=False):
            p=subprocess.run([*launcher,*args],capture_output=True,timeout=30)
            data=json.loads(p.stdout.decode('utf8'))
            print(*args,flush=True)
            assert data['ok']!=error and (p.returncode!=0)==error,(args,data)
            return data['error'] if error else data['data']
        src=home/'source.wav'
        sf.write(src,np.zeros((441000,2)),44100)
        song=g('library','import',str(src),'--keep-source')['id']
        base=['--song',song[:10]]
        assert Path(g('audio','path','--track','source',*base)['path']).read_bytes()==src.read_bytes()
        assert not g('status')['running']
        g('play',error=True)
        g('listen','guitar','--channel','left',error=True)
        g('export','--mix','current','--track','original',error=True)
        g('audio','extract',*base,'--selection',error=True)
        folder=core.DATA/song
        for k in core.tracks:sf.write(folder/(k+'.wav'),np.zeros((441000,2)),44100)
        (folder/'complete').touch()
        assert len(g('tracks','list',*base))==7
        assert g('library','search','sour')[0]['id']==song
        g('library','rename','Practice',*base)
        g('clips','create',*base,'--from','1','--to','2','--name','offline')
        g('clips','create',*base,'--from','1','--to','2','--name','old','--revision','0',error=True)
        class Quiet(server.Handler):
            def log_message(self,*args):pass
        with server.ThreadingHTTPServer(('127.0.0.1',0),Quiet) as http:
            server.URL='http://127.0.0.1:'+str(http.server_port)
            (home/'instance.json').write_text(json.dumps(dict(url=server.URL,pid=os.getpid(),key=server.sessions.token)))
            threading.Thread(target=http.serve_forever,daemon=True).start()
            chrome=Path(os.environ['ProgramFiles'])/'Google/Chrome/Application/chrome.exe'
            proc=subprocess.Popen([str(chrome),'--headless=new','--disable-background-networking','--no-first-run',
                '--autoplay-policy=no-user-gesture-required','--user-data-dir='+temp+'/profile',server.URL],stderr=subprocess.DEVNULL)
            try:
                for _ in range(100):
                    if any(s.get('ready') for s in server.sessions.active()):break
                    time.sleep(.1)
                assert g('session','get')['song']==song
                g('seek','0:02.5','--dry-run')
                assert g('loop','set','--from','1','--to','5')['loop']
                assert g('selection','get')['a']==44100
                assert g('loop','move','--by','1')['a']==88200
                assert g('speed','set','65')['speed']==.65
                assert g('listen','guitar')['mode']==1
                assert g('channel','left')['channel']=='L'
                assert g('mixer','set','bass','50')['levels'][3]==.5
                assert g('mixer','mute','bass')['levels'][3]==0
                assert g('mixer','solo','drums')['levels'][4]==1
                g('mixer','reset')
                g('metronome','pattern','201')
                g('metronome','count-in','1','--repeat')
                g('practice','ramp','--step','5','--every','2')
                assert g('metronome','get')['pattern']=='201'
                g('metronome','count-in','0')
                g('play')
                assert g('pause')['position']!=88200
                g('view','focus')
                g('view','fit')
                out=g('audio','extract','--selection','--mix','current','--out',str(home/'range.wav'))
                assert sf.info(out['path']).frames==44100*4
                c=g('clips','create','--selection','--name','External','--note','note')['clip']
                assert c['controls']['speed']=='65'
                g('clips','update',c['id'],'--name','Revised')
                time.sleep(1)
                assert g('clips','open',c['id'])['a']==88200
                g('clips','remove',c['id'],error=True)
                g('clips','remove',c['id'],'--yes')
                time.sleep(2)
                assert len(g('clips','list')['clips'])==1
                g('library','remove',*base,'--yes',error=True)
                g('selection','clear')
                assert g('jobs','list')[0]['status']=='ready'
                g('library','open',*base)
                assert g('status')['session']['song']==song
            finally:
                proc.terminate()
                proc.wait()
                http.shutdown()
        (home/'instance.json').unlink()
        g('library','remove',*base,'--yes')
        assert g('library','list')==[]
        print('CLI suite passed')

if __name__=='__main__':suite()
