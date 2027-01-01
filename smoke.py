import time,json,traceback,os
def run(window,HOME,server,folder):
    result={}
    try:
        if not window.events.loaded.wait(20):raise RuntimeError('load timeout')
        js=window.evaluate_js
        result['ua']=js('navigator.userAgent')
        for _ in range(150):
            if js("document.getElementById('split').hidden && !document.getElementById('app').inert"):break
            time.sleep(.2)
        else:raise RuntimeError(js("document.body.innerText.slice(-250)"))
        result['cachePrevious']=js("localStorage.desktopCache || null")
        js("""localStorage.desktopCache='saved';
        const get=id=>document.getElementById(id);
        get('ta').value=0;get('tb').value=20;get('ta').dispatchEvent(new Event('change'));
        get('speed').value=65;get('speed').dispatchEvent(new Event('input'));
        get('play').click();true""")
        time.sleep(1)
        clock="document.getElementById('now').textContent"
        result['playing']=js(clock)
        window.minimize()
        time.sleep(3)
        window.restore()
        time.sleep(.5)
        result['resumed']=js(clock)
        result['rate']=js("document.getElementById('rate').textContent")
        result['tracks']=js("document.querySelectorAll('#tracks .row').length")
        js("""document.getElementById('play').click();
        (async()=>{const mod=await import('/audio-cache.js');window.cached=await mod.reconcile(await (await fetch('/library')).json())})();true""")
        time.sleep(.6)
        result['cached']=js("window.cached||0")
        assert result['playing']!=result['resumed'] and result['rate']=='65%' and result['cached']>0 and result['tracks']==6
        result['wavReads']=js("performance.getEntriesByType('resource').filter(x=>x.name.includes('.wav')).length")
        result['gestures']=js("""(()=>{
          const c=document.getElementById('wave'),r=c.getBoundingClientRect()
          c.setPointerCapture=()=>{}
          for(const [kind,x] of [['pointerdown',.1],['pointermove',.4],['pointerup',.4]]){
            c.dispatchEvent(new PointerEvent(kind,{button:2,clientX:r.x+x*r.width,clientY:r.y+80}))
          }
          const w=new WheelEvent('wheel',{deltaY:-80,clientX:r.x+100,cancelable:true})
          c.dispatchEvent(w)
          return [document.getElementById('ta').value,document.getElementById('tb').value,w.defaultPrevented]
        })()""")
        js("""fetch('/'+localStorage.last+'/export',{method:'POST',headers:{'X-GuitarCoverLab':'1'},
          body:JSON.stringify({start:0,end:44100,speed:.65,channel:'Stereo',levels:[1,0,0,0,0,0,0]})})
          .then(r=>r.blob()).then(b=>window.expWav=[b.type,b.size]);true""")
        for _ in range(30):
            time.sleep(.2)
            result['export']=js("window.expWav||null")
            if result['export']:break
        time.sleep(2)
        result["saved"]=server.practice.state(folder).get("controls",{}).get("speed")
        assert result["saved"]=="65"
        assert result['export'][0]=='audio/wav' and result['gestures'][2]
        result['locations']=js("!document.getElementById('locations').hidden && document.getElementById('paths').textContent.includes('GPU')")
        assert result['locations']
        import urllib.request, urllib.error
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        def rpc(path,payload=None):
            headers={'X-GCL-Key':server.sessions.token,'X-GuitarCoverLab':'1'}
            body=None if payload is None else json.dumps(payload).encode()
            req=urllib.request.Request(server.URL+'/v1/'+path,data=body,headers=headers)
            with opener.open(req,timeout=5) as response:return json.load(response)
        with opener.open(server.URL+'/logo.svg') as response:assert response.status==200
        try:opener.open(server.URL+'/v1/sessions')
        except urllib.error.HTTPError as exc:assert exc.code==403
        else:raise AssertionError('unprotected session')
        live=rpc('sessions')[0]
        assert live['song']==folder.name and live['speed']==.65
        version=server.practice.read(folder)['revision']
        rpc('clips',dict(song=folder.name,revision=version,a=22050,b=50000,name='From core'))
        for _ in range(30):
            if js("document.getElementById('parts').textContent.includes('From core')"):break
            time.sleep(.15)
        else:raise AssertionError('new clip did not reach the UI')
        result['sessionSync']=True
        if os.getenv('GCL_TEST_GPU')=='yes':
            import core, soundfile as sf,numpy as np
            from tempfile import TemporaryDirectory
            with TemporaryDirectory(dir=HOME) as tmp:
                from pathlib import Path
                p=Path(tmp)
                t=np.arange(44100*12)/44100
                x=np.sin(1200*t)*.12
                sf.write(p/'Original.wav',np.stack((x,x),axis=1),44100)
                core.separate(p)
                result['gpuLog']=(p/'analysis.log').read_text(encoding='utf8')[-600:]
                assert (p/'complete').exists() and p.name not in core.states
                result['gpuStems']=len(list(p.glob('*.wav')))-1
        result['passed']=True
    except Exception:result['error']=traceback.format_exc()
    finally:
        (HOME/'probe.json').write_text(json.dumps(result,indent=2),encoding='utf8')
        window.destroy()
