"""GuitarCoverLab UI regression with synthetic audio and an isolated Chrome profile."""
import json
import os
import subprocess
import tempfile
import threading
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import server

script = r"""<script type=module>
const $=id=>document.getElementById(id)
const ok=(yes,desc)=>{if(!yes)throw Error(desc)}
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function until(f,desc){
 for(let i=0;i<90;i++){if(f())return;await wait(70)}
 throw Error('Timeout: '+desc)
}
async function report(result){await fetch('/result',{method:'POST',body:result})}
async function run(){
 await until(()=>$('split').hidden,'stems')
 await until(()=>document.querySelector('#artwork img')?.naturalWidth===600,'player cover')
 const logo=document.querySelector('nav .logo')
 await logo.decode()
 ok(logo.currentSrc===document.querySelector('link[rel=icon]').href&&logo.clientWidth===32,'shared brand icon')
 ok(document.querySelector('nav strong').textContent==='GuitarCoverLab','wordmark')
 const click=id=>$(id).click()
 const wave=$('wave')
 wave.setPointerCapture=()=>{}
 const pointer=(type,k,extra={})=>{
  const box=wave.getBoundingClientRect()
  const Event=type==='dblclick'?MouseEvent:PointerEvent
  wave.dispatchEvent(new Event(type,{clientX:box.x+box.width*k,clientY:box.y+70,...extra}))
 }
 const focused=()=>$('app').classList.contains('focused')
 const custom=()=>!$('restoreArt').hidden
 const update=async drop=>{
  const canvas=document.createElement('canvas')
  canvas.width=900;canvas.height=500
  const g=canvas.getContext('2d');g.fillStyle='red';g.fillRect(0,0,900,500)
  const dt=new DataTransfer()
  dt.items.add(new File([await new Promise(r=>canvas.toBlob(r))],'art.png',{type:'image/png'}))
  if(drop)$('artwork').dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}))
  else{
   $('artFile').files=dt.files
   $('artFile').dispatchEvent(new Event('change'))
  }
  await until(()=>custom()&&document.querySelector('#artwork img')?.naturalWidth===600,'custom cover '+$('msg').textContent)
 }
 if(sessionStorage.ui){
  ok(custom(),'custom cover persisted')
  click('history')
  await until(()=>document.querySelector('.thumb img')?.src===document.querySelector('#artwork img').src,'art sync')
  $('lib').close()
  click('restoreArt')
  await until(()=>!custom()&&document.querySelector('#artwork img')?.naturalWidth===600,'restore embedded')
  ok($('markers').children.length===1&&focused(),'restore clip')
  ok($('speed').value==='65'&&$('channel').value==='R','restore settings')
  ok($('music').value==='50'&&$('levelValue').value==='100%','restore volume')
  ok($('clicker').ariaPressed==='true','restore metronome')
  ok($('pattern').value==='201'&&$('division').value==='3'&&$('bars').value==='1','restore rhythm')
  click('tabParts');document.querySelector('#parts .entry button:last-child').click()
  window.confirm=()=>true
  click('removePart')
  ok(!$('markers').children.length,'delete bookmark')
  // Upload into this temporary library only.
  const response=await fetch('/'+sessionStorage.ui+'/Original.wav')
  const files=new DataTransfer()
  files.items.add(new File([await response.blob()],'practice.wav',{type:'audio/wav'}))
  $('file').files=files.files
  $('file').dispatchEvent(new Event('change'))
  await until(()=>$('title').textContent==='practice'&&!$('app').inert,'import')
  ok(!document.querySelector('#artwork img')&&$('landscape').clientWidth,'fallback')
  await update(true)
  click('restoreArt')
  await until(()=>!custom()&&!document.querySelector('#artwork img'),'restore landscape')
  click('history')
  await until(()=>$('list').children.length===2,'library')
  await until(()=>document.querySelector('.thumb img')?.naturalWidth===600,'library artwork')
  const item=[...$('list').children].find(e=>e.textContent.includes('practice'))
  item.lastElementChild.click()
  // The test server verifies the removal before the app reloads.
  return
 }
 await update(false)
 sessionStorage.ui=localStorage.last
 ok(document.querySelector('[data-mode="1"]').classList.contains('on'),'guitar solo')
 pointer('pointerdown',.2);pointer('pointermove',.6);pointer('pointerup',.6)
 ok(!$('loop').classList.contains('on')&&!$('ta').value,'left drag does not select')
 const select=extra=>{
  pointer('pointerdown',.2,extra);pointer('pointermove',.6);pointer('pointerup',.6,extra)
  ok($('loop').classList.contains('on')&&!focused(),'drag starts loop only')
 }
 select({shiftKey:true})
 window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
 ok(!$('ta').value&&!$('loop').classList.contains('on'),'escape clears loop')
 select({button:2})
 const before=[$('ta').value,$('tb').value,$('now').textContent].join()
 const wheel=new WheelEvent('wheel',{deltaY:-100,clientX:wave.getBoundingClientRect().left+wave.clientWidth*.4,cancelable:true})
 wave.dispatchEvent(wheel)
 ok(wheel.defaultPrevented&&before===[$('ta').value,$('tb').value,$('now').textContent].join(),'zoom keeps selection and position')
 pointer('dblclick',.02)
 const top={clientY:wave.getBoundingClientRect().y+48}
 const originalA=+$('ta').value,originalB=+$('tb').value
 pointer('pointerdown',.4,top);pointer('pointermove',.5,top);pointer('pointerup',.5,top)
 ok(+$('ta').value>originalA&&Math.abs(+$('tb').value-$('ta').value-(originalB-originalA))<.002,'move by green bar')
 pointer('pointerdown',.3);pointer('pointermove',.4);pointer('pointerup',.4)
 ok(Math.abs(+$('ta').value-2*originalA)<.025,'adjust A')
 select({button:2})
 const position=$('now').textContent
 pointer('pointerdown',.4);pointer('pointerup',.4)
 pointer('pointerdown',.4);pointer('pointerup',.4);pointer('dblclick',.4)
 await wait(300)
 ok(focused()&&$('hint').textContent.includes(position),'double click preserves position')
 click('focus')
 ok(!focused(),'return to context')
 pointer('dblclick',.02)
 ok(!focused(),'double click outside')
 $('ta').value=2;$('tb').value=6;$('ta').dispatchEvent(new Event('change'))
 $('channel').value='R';$('channel').dispatchEvent(new Event('change'))
 $('speed').value='65';$('speed').dispatchEvent(new Event('input'))
 ok($('music').value==='100','default music volume')
 for(const [id,val] of [['music',50],['level',100]]){
  $(id).value=val;$(id).dispatchEvent(new Event('input'))
  ok($(id+'Value').value===val+'%','live volume')
 }
 ok(!$('options').querySelector('#metro'),'no duplicate switch')
 const bg=id=>getComputedStyle($(id)).backgroundColor
 for(const [id,v] of [['meter',3],['division',3],['bars',1]]){
  $(id).value=v;$(id).dispatchEvent(new Event('change'))
 }
 $('dots').children[1].click()
 ok($('pattern').value==='201','beat mute')
 const off=bg('clicker')
 click('clicker');await wait(250)
 ok($('clicker').ariaPressed==='true'&&bg('clicker')===bg('loop')&&bg('clicker')!==off,'metronome highlight')
 click('star');$('partTitle').value='Loop';$('editForm').requestSubmit()
 ok($('markers').children.length===1,'create bookmark')
 click('clicker');await wait(250)
 ok($('clicker').ariaPressed==='false'&&bg('clicker')===off,'metronome off')
 click('clear');click('faster')
 $('markers').firstChild.click()
 ok($('clicker').ariaPressed==='true','recall metronome')
 ok(focused()&&$('rate').textContent==='65%','recall marker')
 const y=$('play').getBoundingClientRect().y
 click('ask')
 await until(()=>$('notation').querySelector('svg'),'score')
 ok(Math.abs($('play').getBoundingClientRect().y-y)<1,'stable transport')
 click('discuss')
 await wait(90)
 ok($('chat').matches(':popover-open')&&$('chat').contains($('tuning')),'follow up')
 click('dismiss');click('tabMix')
 await wait(60)
 ok($('tracks').children.length===6&&$('mixbox').matches(':popover-open'),'mixer')
 $('mixbox').hidePopover()
 document.querySelector('[data-mode="1"]').click()
 click('settings');ok($('options').matches(':popover-open'),'options');$('options').hidePopover()
 click('out');ok($('save').open,'export');$('save').close()
 click('play');await wait(400);click('play')
 await wait(2000)
 location.reload()
}
run().catch(e=>report(String(e)))
</script>"""

def run():
    result=[]
    done=threading.Event()
    class Probe(server.Handler):
        def log_message(self,*args):pass
        def do_GET(self):
            if self.path=='/':
                return self.reply((server.ROOT/'index.html').read_bytes()+script.encode(),'text/html;charset=utf-8')
            super().do_GET()
        def do_POST(self):
            if self.path=='/result':
                result.append(self.rfile.read(int(self.headers['Content-Length'])).decode())
                self.reply({})
                done.set()
                return
            if self.path.endswith('/assistant'):
                result.append('unexpected AI submission')
                done.set()
                return self.send_error(403)
            super().do_POST()
            if self.path.endswith('/remove'):
                result.append('ok' if list(server.DATA.glob('*/meta.json'))==[folder/'meta.json'] else 'delete failed')
                done.set()

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp,server.ThreadingHTTPServer(('127.0.0.1',0),Probe) as http:
        server.URL='http://127.0.0.1:'+str(http.server_port)
        server.DATA=Path(tmp)/'data'
        folder=server.DATA/('c'*64)
        folder.mkdir(parents=True)
        (folder/'meta.json').write_text(json.dumps(dict(title='Test',duration=10,created=1)))
        for name in ['Original']+server.tracks:
            sf.write(folder/(name+'.wav'),np.zeros((441000,2)),44100)
        (folder/'complete').touch()
        source=Path(tmp)/'test.flac'
        subprocess.run(['ffmpeg','-v','error','-i',str(folder/'Original.wav'),'-f','lavfi','-i',
                        'color=green:size=800x800','-frames:v','1','-c:v','png','-disposition:v','attached_pic',
                        '-metadata:s:v','comment=Cover (front)',str(source)],check=True,timeout=15)
        server.metadata(source,folder)
        assert server.info(folder)['cover']
        rows=[dict(a=88200,b=264600,notes=[dict(string=1,fret=0,ms=0,midi=64)],question='Test',description='test',settings='test')]
        (folder/'assistant.json').write_text(json.dumps(rows))
        threading.Thread(target=http.serve_forever,daemon=True).start()
        chrome=Path(os.environ['ProgramFiles'])/'Google/Chrome/Application/chrome.exe'
        proc=subprocess.Popen([str(chrome),'--headless=new','--disable-background-networking','--no-first-run',
            '--autoplay-policy=no-user-gesture-required','--window-size=1280,720','--user-data-dir='+tmp+'/profile',server.URL],stderr=subprocess.DEVNULL)
        try:
            done.wait(23)
            print(result)
            assert result==['ok']
        finally:
            proc.terminate()
            proc.wait()
            http.shutdown()
            time.sleep(.5)

if __name__=='__main__':run()
