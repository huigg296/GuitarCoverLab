"""Explicit integration test. Only synthetic signals in an isolated library."""
import os, subprocess, sys, tempfile, json
from pathlib import Path
import numpy as np
import soundfile as sf

def run():
    with tempfile.TemporaryDirectory() as tmp:
        home=Path(tmp)
        env=dict(os.environ,GCL_HOME=tmp,GCL_DATA=str(home/'Library'),CUDA_VISIBLE_DEVICES='-1')
        def cli(*args):
            result=subprocess.check_output([sys.executable,'gcl.py',*args],env=env,timeout=900)
            return json.loads(result)['data']
        t=np.arange(44100*3)/44100
        src=home/'tone.wav'
        sf.write(src,np.stack((np.sin(1200*t),np.sin(1600*t)),axis=1)*.12,44100)
        sid=cli('library','import',str(src))['id']
        song=['--song',sid]
        folder=home/'Library'/sid
        cli('separate',*song,'--device','cpu')
        cli('jobs','cancel',*song)
        assert cli('jobs','wait',*song,'--timeout','30')['status']=='cancelled'
        result=cli('separate',*song,'--wait','--device','auto')
        log=(folder/'analysis.log').read_text(encoding='utf8')
        assert result['status']=='ready' and 'Device: cpu' in log,log
        tracks=cli('tracks','list',*song)
        assert len(tracks)==7
        for item in tracks:
            y,sr=sf.read(item['path'])
            assert sr==44100 and y.shape==(len(t),2) and np.isfinite(y).all()
        print('CPU cancellation, retry, auto and six finite stereo outputs passed')

if __name__=='__main__':run()
