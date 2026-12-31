"""Opt-in integration test. Uses Codex quota with synthetic audio only."""
import tempfile,threading,json,time,urllib.request as web
from pathlib import Path
import numpy as np,soundfile as sf
import server

def run():
    with tempfile.TemporaryDirectory() as tmp:
        server.DATA=Path(tmp)
        folder=server.DATA/('a'*64)
        folder.mkdir()
        t=np.arange(88200)/44100
        for k in ['Original','Guitar','Bass','Drums']:
            sf.write(folder/(k+'.wav'),np.column_stack([np.sin(2*np.pi*220*t)*.3]*2),44100)
        (folder/'complete').touch()
        with server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler) as http:
            server.URL='http://127.0.0.1:'+str(http.server_port)
            threading.Thread(target=http.serve_forever,daemon=True).start()
            url=server.URL+'/'+folder.name+'/assistant'
            def api(data=None):
                req=web.Request(url,None if data is None else json.dumps(data).encode(),{'X-GuitarCoverLab':'1'})
                return json.load(web.build_opener(web.ProxyHandler({})).open(req))
            for question in ['核对频谱，给出单个音参考 TAB','刚才那个音还能在哪根弦弹？']:
                api(dict(a=0,b=len(t),settings='R EADGBE',question=question))
                while (res:=api())['busy']:time.sleep(2)
                print(res['phase'],flush=True)
                assert res['rows'],res['phase']
                print(res['rows'][-1]['description'],flush=True)
            assert len(res['rows'])==2 and res['rows'][0]['notes'][0]['midi']==57
            http.shutdown()

if __name__=='__main__':run()
