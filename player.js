import {audioBuffer,reconcile,clearAudio} from './audio-cache.js'
import {inputs,button,entry,downloadBlob,capture,restore} from './session.js'
const $=id=>document.getElementById(id), canvas=$('wave'), keys=['Original','Guitar','Vocals','Bass','Drums','Piano','Other'],labels=['原曲','吉他','人声','贝斯','鼓组','钢琴','其他'],colors=['#95dcca','#158769','#bd6e58','#8473bf','#5189b4','#c99543','#829387']
let ctx,node,song,token=0,ready=false,loaded=false,play=false,pos=0,N=0,A=null,B=null,loop=false,zoom=1,left=0,mode=0,peaks=[],mix=[],drag=null,timer,toast
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), sec=44100,fmt=n=>{let t=Math.floor(n/4410);return String(Math.floor(t/600)).padStart(2,'0')+':'+String(Math.floor(t/10)%60).padStart(2,'0')+'.'+t%10}
function message(t){clearTimeout(toast);$('msg').textContent=t;$('msg').hidden=!t;if(t)toast=setTimeout(()=>message(''),5500)}
async function api(path,body,headers={}){
 let res=await fetch('/'+path,body===undefined?{}:{method:'POST',headers:{'X-GuitarCoverLab':'1',...headers},body})
 if(!res.ok)throw Error((await res.json().catch(()=>({}))).error||'无法连接本地服务')
 return res.json()
}
window.onunhandledrejection=e=>message(e.reason.message)
function send(d){node?.port.postMessage(d)}
function toggle(v=!play){
 if(!loaded)return
 if(v){ctx.resume();if(pos>=N)seek(loop?A:0)}
 play=v;send({play});$('play').textContent=v?'Ⅱ':'▶';$('play').ariaLabel=v?'暂停':'播放'
}
function seek(n){
 pos=Math.round(clamp(n,0,N))
 if(loop&&(pos<A||pos>=B))pos=A
 send({seek:pos});follow();draw()
}
function follow(){if(!drag&&(pos<left||pos>=left+N/zoom))left=clamp(pos-N/zoom*.14,0,N-N/zoom)}
function region(on,jump=false){
 if(loaded)assistant.update()
 if(!loaded)return
 if(on&&(A==null||B==null)){A=0;B=N}
 loop=on;send({loop,a:A,b:B})
 if(loop&&(jump||pos<A||pos>=B))seek(A)
 $('ta').value=A==null?'':(A/sec).toFixed(3);$('tb').value=B==null?'':(B/sec).toFixed(3)
 $('loop').classList.toggle('on',loop)
 $('a').textContent='A  '+(A==null?'--:--':fmt(A))
 $('b').textContent='B  '+(B==null?'--:--':fmt(B))
 $('hint').textContent=A!=null&&B!=null?'选段 '+((B-A)/sec).toFixed(2)+' 秒'+(hasGrid?' · '+((B-A)/period()/num('meter')).toFixed(2)+' 小节':' · 拖动边界微调'):'在波形上拖出练习段落'
 draw()
}
function canvasContext(c){
 let w=c.clientWidth,h=c.clientHeight,r=devicePixelRatio
 if(c.width!==Math.round(w*r)||c.height!==Math.round(h*r)){c.width=Math.round(w*r);c.height=Math.round(h*r)}
 let g=c.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);return [g,w,h]
}
function bars(g,w,h,k,start,len,color,top=0){
 let v=peaks[k]?.[$("channel").value];if(!v)return
 g.fillStyle=color
 for(let x=0;x<w;x+=3){
 let a=Math.floor((start+len*x/w)/128),b=Math.ceil((start+len*(x+3)/w)/128),m=0
 for(let i=a;i<b&&i<v.length;i++)m=Math.max(m,v[i])
 let y=Math.max(1,Math.pow(m,.72)*h*.48)
 g.fillRect(x,top+h/2-y,2,2*y)
 }
}
function draw(){
 if(!loaded)return
 const [g,w,h]=canvasContext(canvas),span=N/zoom,X=n=>(n-left)*w/span
 let step=[.1,.2,.5,1,2,5,10,15,30,60,120,180,300].find(s=>s*sec*w/span>74)||600
 g.font='11px Consolas';g.fillStyle='#91aba6'
 for(let i=Math.ceil(left/sec/step);i*step*sec<left+span;i++){
 let x=X(i*step*sec);if(x<w-50)g.fillText(fmt(Math.round(i*step*sec)),x+3,19);g.fillStyle='#294041';g.fillRect(x,24,1,h-28);g.fillStyle='#91aba6'
 }
 bars(g,w,h-33,mode===1?1:0,left,span,'#71938e',28)
 g.save();g.beginPath();g.rect(0,0,X(pos),h);g.clip();bars(g,w,h-33,mode===1?1:0,left,span,'#9ef0c5',28);g.restore();ticks(g,w,h,span,X)
 if(A!=null&&B!=null){g.fillStyle=loop?'#6de4a72e':'#ffffff0c';g.fillRect(X(A),23,X(B)-X(A),h-24)}
 for(let [n,label] of [[A,'A'],[B,'B']])if(n!=null){
 let x=X(n);g.fillStyle='#9eebc3';g.fillRect(x,23,2,h-24);let bx=x-(label==='B'?17:0);g.fillRect(bx,23,18,17);g.fillStyle='#143631';g.fillText(label,bx+6,35)}
 g.fillStyle='#ffab76';g.fillRect(X(pos),20,2,h-20);g.fillRect(X(pos)-3,20,8,5)
 $('now').textContent=fmt(pos);$('rail').firstElementChild.style.cssText='width:'+100/zoom+'%;margin-left:'+100*left/N+'%'
}
function minis(){
 document.querySelectorAll('.row canvas').forEach(c=>{let [g,w,h]=canvasContext(c);bars(g,w,h,+c.dataset.k,0,N,colors[c.dataset.k])})
}
let guitarLoaded=false, downloads, pendingMix=[], desiredMode=1
function setMode(m){
 if(m===1?!guitarLoaded:m>1&&!ready)return
 if(guitarLoaded)desiredMode=m
 mode=m
 document.querySelectorAll('[data-mode]').forEach((b,i)=>{b.disabled=!loaded||(i===1?!guitarLoaded:i>1&&!ready);b.classList.toggle('on',m===i)})
 let solo=mix.some(t=>t.s)
 let target=[m===0?1:0,...mix.map((t,i)=>m===1?+(i===0):m===2?+(i!==0):m===3&&!t.m&&(!solo||t.s)?t.v:0)]
 levels=target.length===1?[1,0,0,0,0,0,0]:target;send({target});draw()
}
function mixer(){
 mix=[];$('tracks').replaceChildren()
 for(let k=1;k<7;k++){
 let t={v:1,s:false,m:false};mix.push(t)
 let row=document.createElement('div');row.className='row';row.style.setProperty('--c',colors[k])
 row.innerHTML='<b>'+labels[k]+'</b><button title="独奏">S</button><button title="静音">M</button><canvas data-k="'+k+'"></canvas><input type="range" min="0" max="120" value="100" aria-label="'+labels[k]+'音量"><small>100%</small><a title="下载 '+keys[k]+'.wav" download="'+keys[k]+'.wav" href="/'+song.id+'/'+keys[k]+'.wav">↓</a>'
 let [s,m]=row.querySelectorAll('button')
 for(let [btn,key] of [[s,'s'],[m,'m']])btn.onclick=()=>{t[key]=!t[key];if(t[key])t[key==='s'?'m':'s']=false;s.classList.toggle('on',t.s);m.classList.toggle('on',t.m);setMode(3)}
 row.querySelector('canvas').onclick=e=>seek(e.offsetX/e.target.clientWidth*N)
 row.querySelector('input').oninput=e=>{t.v=e.target.value/100;row.querySelector('small').textContent=e.target.value+'%';setMode(3)}
 $('tracks').append(row)
 }
 minis()
}
async function pcm(k,id){
 const signal=downloads.signal
 let buf
 try{
  buf=await audioBuffer(ctx,song,keys[k],signal)
 }catch(err){
  if(signal.aborted)return
  throw err
 }
 if(id!==token)return
 let l=buf.getChannelData(0),r=buf.getChannelData(1)
 if(k&&l.length!==N)throw Error('音轨长度不一致')
 if(!k)N=l.length
 const size=Math.ceil(N/128)
 const v=peaks[k]=Object.fromEntries(['Stereo','L','R','Mid','Side'].map(c=>[c,new Float32Array(size)]))
 for(let i=0;i<N;i++){
  const j=i>>7,a=l[i],b=r[i]
  v.L[j]=Math.max(v.L[j],Math.abs(a));v.R[j]=Math.max(v.R[j],Math.abs(b))
  v.Mid[j]=Math.max(v.Mid[j],Math.abs(a+b)*.5);v.Side[j]=Math.max(v.Side[j],Math.abs(a-b)*.5)
 }
 for(let i=0;i<size;i++)v.Stereo[i]=Math.max(v.L[i],v.R[i])
 for(const arr of Object.values(v)){
  let peak=.02;for(const v of arr)peak=Math.max(peak,v)
  for(let i=0;i<arr.length;i++)arr[i]/=peak
 }
 node.port.postMessage({k,pcm:[l,r]},[l.buffer,r.buffer])
}
async function check(id){
 let d=await api(song.id+'/status');if(id!==token)return
 const b=$('split');b.disabled=true
 if(d.status==='ready'){
 song.versions=d.versions
 try{
  if(!guitarLoaded){
   b.textContent='正在加载吉他…'
   await pcm(1,id)
   if(id!==token)return
   guitarLoaded=true
   if(!mix.length)mix=Array.from({length:6},(_,i)=>pendingMix[i]||{v:1,s:false,m:false})
   const wanted=desiredMode
   setMode(wanted===0?0:1)
   desiredMode=wanted
   $('tracks').textContent='吉他已可练习，其余声部正在后台加载。'
  }
  let next=2,count=peaks.filter(Boolean).length-1
  const progress=()=>{b.textContent='吉他就绪 · '+count+'/6'}
  progress()
  async function worker(){
   while(id===token&&next<7){
    const k=next++
    if(peaks[k])continue
    await pcm(k,id)
    if(id!==token)return
    count++;progress()
   }
  }
  const results=await Promise.allSettled([worker(),worker()])
  if(id!==token)return
  if(results.some(r=>r.status==='rejected'))throw Error('分轨加载失败')
  ready=true;restoreMix({mix});setMode(desiredMode)
  b.textContent='✓ 六轨就绪';$('reset').disabled=false
 }catch(err){
  if(id!==token)return
  b.disabled=false;b.textContent='加载失败 · 重试'
  message(err.message)
 }
 }else if(['idle','error'].includes(d.status)){
 b.disabled=false;b.textContent=d.status==='idle'?'提取吉他 · 六轨分离':'分离失败 · 重试'
 if(d.status==='error')message('请查看本曲缓存目录的 analysis.log')
 }else{b.textContent=d.status;timer=setTimeout(()=>check(id),1200)}
}
async function load(d){
 persist();active=false;downloads?.abort();downloads=new AbortController()
 guitarLoaded=false;pendingMix=[];desiredMode=1
 let id=++token;clearTimeout(timer);toggle(false);loaded=ready=false
 if(node){send({dispose:true});node.port.onmessage=null;node.disconnect();node.port.close();node=null}
 if(!ctx){ctx=new AudioContext({sampleRate:sec});await ctx.audioWorklet.addModule('/engine.js')}
 if(id!==token)return
 song=d;localStorage.last=d.id;node=new AudioWorkletNode(ctx,'deck',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});node.connect(ctx.destination)
 node.port.onmessage=({data})=>{if(data.rate){$('speed').value=Math.round(data.rate*100);$('rate').textContent=$('speed').value+'%';return}
 if(!play)return;pos=data.pos;if(!data.play)toggle(false);follow();draw()}
 $('empty').hidden=true;$('app').hidden=false;$('title').textContent=d.title
 $('detail').textContent='44.1 kHz　/　立体声　·　BS-RoFormer SW'
 $('tracks').innerHTML='<p>提取吉他后，可独奏、混音或下载六条音轨</p>'
 $('split').disabled=$('reset').disabled=true;$('split').textContent='读取音频…'
 pos=left=0;A=B=null;peaks=[];mix=[];zoom=1;$('z').textContent='1×'
 await pcm(0,id);if(id!==token)return
 const saved=await api(d.id+'/state');if(id!==token)return
 parts=saved.parts||[];showParts();tabs(false)
 loaded=true;$('length').textContent=fmt(N);setMode(0);region(false);$('speed').oninput();message('');apply(saved);active=true;prevSave='';await check(id)
}
$('split').onclick=async()=>{let id=token;if($('split').textContent==='加载失败 · 重试')return check(id);$('split').disabled=true;await api(song.id+'/split','');if(token===id)check(id)}
$('reset').onclick=()=>{mixer();setMode(3)}
$('open').onclick=$('choose').onclick=()=>$('file').click()
async function upload(f){
 if(!f)return
 message('正在导入…');let d=await api('upload',f,{'X-Name':encodeURIComponent(f.name)});await load(d)
}
$('file').onchange=e=>{upload(e.target.files[0]);e.target.value=''}
window.ondragover=e=>{e.preventDefault();$('drop').hidden=false}
window.ondragleave=e=>{if(!e.relatedTarget)$('drop').hidden=true}
window.ondrop=e=>{e.preventDefault();$('drop').hidden=true;upload(e.dataTransfer.files[0])}
$('close').onclick=()=>$('lib').close()
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>setMode(+b.dataset.mode))
$('play').onclick=()=>toggle()
$('back').onclick=()=>seek(A??0)
$('loop').onclick=()=>region(!loop)
$('clear').onclick=()=>{A=B=null;region(false)}
$('a').onclick=()=>{A=Math.min(Math.round(pos),N-4410);if(B-A<4410)B=null;region(B!=null)}
$('b').onclick=()=>{B=Math.max(Math.round(pos),4410);if(A==null||B-A<4410)A=0;region(true,true)}
$('speed').oninput=()=>{send({speed:+$('speed').value/100});$('rate').textContent=$('speed').value+'%'}
$('rate').onclick=()=>{$('speed').value=100;$('speed').oninput()}
function scale(f){
 zoom=clamp(zoom*f,1,128);$('z').textContent=+zoom.toFixed(1)+'×'
 left=clamp(pos-N/zoom/2,0,N-N/zoom);draw()
}
$('plus').onclick=()=>scale(2);$('minus').onclick=()=>scale(.5)
$('rail').onclick=e=>{left=clamp((e.clientX-e.currentTarget.getBoundingClientRect().left)/e.currentTarget.clientWidth*N-N/zoom/2,0,N-N/zoom);draw()}
const sample=e=>Math.round(clamp(left+(e.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth*N/zoom,0,N))
canvas.onpointerdown=e=>{
 if(!loaded)return
 canvas.setPointerCapture(e.pointerId)
 let n=quant(sample(e)),near=x=>x!=null&&Math.abs(x-n)<N/zoom/canvas.clientWidth*9
 drag={move:selected()&&n>A&&n<B&&!near(A)&&!near(B)&&!e.shiftKey,x:e.clientX,start:B!=null&&near(A)?B:A!=null&&near(B)?A:n,n,old:[A,B]}
}
canvas.onpointermove=e=>{
 if(!drag||Math.abs(e.clientX-drag.x)<3)return
 let n=quant(sample(e))
 if(drag.move){const len=drag.old[1]-drag.old[0];A=clamp(drag.old[0]+n-drag.n,0,N-len);B=A+len;drag.moved=true;draw();return}
 if(Math.abs(n-drag.start)<4410)return
 A=Math.min(n,drag.start);B=Math.max(n,drag.start);drag.moved=true;draw()
}
canvas.onpointerup=e=>{
 if(!drag)return
 let d=drag;drag=null
 if(d.moved)region(true,true)
 else{if(loop&&(d.n<A||d.n>=B))region(false);seek(d.n)}
}
canvas.onpointercancel=()=>{if(drag){[A,B]=drag.old;drag=null;draw()}}
window.onresize=()=>{draw();minis()}
window.onkeydown=e=>{
 if(e.target.matches('input[type=range]')&&e.key.startsWith('Arrow'))return
 if(document.querySelector('dialog[open]')||e.target.matches('input[type=number],textarea,select'))return
 if(selected()&&['[',']','{','}'].includes(e.key)){
 const d=(e.shiftKey?-1:1)*441
 if(e.key==='['||e.key==='{')A=clamp(A+d,0,B-4410);else B=clamp(B+d,A+4410,N)
 region(true,true);return}
 if(!loaded||$('lib').open||e.ctrlKey||e.metaKey||e.altKey)return
 let fn={' ':()=>toggle(),g:()=>setMode(mode===1?0:1),l:()=>$('loop').click(),a:()=>$('a').click(),b:()=>$('b').click(),arrowleft:()=>seek(pos-sec*3),arrowright:()=>seek(pos+sec*3)}[e.key.toLowerCase()]
 if(fn){e.preventDefault();fn()}
}
let parts=[],offset=0,hasGrid=false,prevSave='',pending=null,editing=null,levels=[],active=false
const defaults=capture(), num=id=>Number($(id).value),period=()=>sec*60/clamp(num('bpm'),25,400)
function opts(){
 send({opts:{ch:$('channel').value,period:period(),origin:offset,meter:num('meter'),metro:$('metro').checked,level:num('level')/200,pre:num('pre'),gap:num('gap')*sec,inc:num('inc')/100,every:clamp(num('every'),1,99),goal:clamp(num('goal'),50,125)/100}})
 $('beats').textContent=hasGrid?num('bpm')+' BPM ▾':'分析节拍'
 draw();minis()
}
function snapshot(){
 return {A,B,loop,mode:ready?mode:desiredMode,mix:structuredClone(mix.length?mix:pendingMix),controls:capture(),offset,hasGrid}
}
function persist(exit=false){
 if(!active||!song||!loaded)return
 const value=JSON.stringify({...snapshot(),pos,parts})
 if(value===prevSave)return
 prevSave=value
 fetch('/'+song.id+'/state',{method:'POST',headers:{'X-GuitarCoverLab':'1'},body:value,keepalive:exit&&value.length<18000}).then(r=>{if(!r.ok)throw Error()}).catch(()=>{prevSave='';message('保存状态失败')})
}
function restoreMix(d){
  mixer()
  document.querySelectorAll('.row').forEach((row,i)=>{
   let v=d.mix?.[i];if(!v)return
   Object.assign(mix[i],v)
   row.children[1].classList.toggle('on',v.s);row.children[2].classList.toggle('on',v.m)
   row.children[4].value=Math.round(v.v*100);row.lastElementChild.previousElementSibling.textContent=row.children[4].value+'%'
  })
 }
function apply(d,clip=false){
 restore({...defaults,...d.controls})
 offset=d.offset||0;hasGrid=!!d.hasGrid
 $('gridpanel').hidden=!hasGrid
 A=d.A??null;B=d.B??null
 pendingMix=structuredClone(d.mix||[])
 const wanted=pendingMix.length?d.mode??1:1
 if(ready)restoreMix(d)
 else if(guitarLoaded&&pendingMix.length)mix=structuredClone(pendingMix)
 setMode(ready?wanted:guitarLoaded&&wanted!==0?1:0)
 desiredMode=wanted;$('speed').oninput();opts()
 region(!!d.loop);seek(clip?A:d.pos||0)
}
function showParts(){
 $('parts').replaceChildren()
 $('tabParts').textContent='我的片段 · '+parts.length
 parts.forEach((d,i)=>{
  let e=entry($('parts'))
  const b=button(e,'▶  '+d.name,()=>{apply(d,true);toggle(true)})
  const details=document.createElement('small')
  details.textContent=fmt(d.A)+' – '+fmt(d.B)+'　'+['原曲','吉他','去吉他','混音'][d.mode]+' · '+d.controls.channel+' · '+d.controls.speed+'%  '+d.note
  b.append(details)
  for(let step of [-1,1])button(e,step<0?'↑':'↓',()=>{let j=i+step;if(parts[j]){[parts[i],parts[j]]=[parts[j],parts[i]];showParts()}})
  button(e,'编辑',()=>edit(d))
  button(e,'删除',()=>{if(confirm('删除片段「'+d.name+'」？')){parts.splice(i,1);showParts()}})
 })
 persist()
}
function edit(d){
 editing=d;$('partTitle').value=d?.name||'练习 '+(parts.length+1)
 $('memo').value=d?.note||'';$('update').checked=!d;$('update').disabled=!d
 $('edit').showModal()
}
const selected=()=>A!=null&&B!=null&&B>A
$('star').onclick=()=>selected()?edit(null):message('请先在波形上拖出选区')
$('editForm').onsubmit=e=>{
 e.preventDefault()
 if($('update').checked&&!selected())return message('请先选择片段')
 const d=editing||{id:crypto.randomUUID()}
 if($('update').checked)Object.assign(d,snapshot())
 d.name=$('partTitle').value;d.note=$('memo').value
 if(!editing)parts.push(d)
 $('edit').close();showParts();$('tabParts').click()
}
function tabs(on){
 $('assistant').hidden=true
 $('ask').classList.remove('on')
 $('parts').hidden=!on;$('tracks').hidden=on;$('reset').hidden=on
 $('tabMix').classList.toggle('chosen',!on);$('tabParts').classList.toggle('chosen',on)
 if(!on)minis()
}
$('tabMix').onclick=()=>tabs(false);$('tabParts').onclick=()=>tabs(true)
$('settings').onclick=()=>{$('options').hidden=!$('options').hidden}
async function analyze(){
 if(!loaded)return
 const t=token
 $('beats').disabled=true;$('beats').textContent='检测中…'
 try{
  const result=await api(song.id+'/tempo','')
  if(t!==token)return
  $('bpm').value=result.bpm;offset=Math.round(result.offset*sec);hasGrid=true
  $('gridpanel').hidden=false;opts();region(loop)
  message('已估算固定速度网格，可手动校准强拍')
 }finally{$('beats').disabled=false;opts()}
}
$('beats').onclick=()=>{if(!hasGrid)return analyze();$('gridpanel').hidden=!$('gridpanel').hidden}
$('reanalyze').onclick=analyze
for(const [id,factor] of [['half',.5],['twice',2]])$(id).onclick=()=>{$('bpm').value=clamp(num('bpm')*factor,25,400);opts();region(loop)}
$('origin').onclick=()=>{offset=Math.round(pos)%(period()*num('meter'));opts()}
$('early').onclick=()=>{offset-=441;opts()};$('late').onclick=()=>{offset+=441;opts()}
for(let k of inputs)if(k!=='speed')$(k).onchange=()=>{
 if($(k).type==='number')$(k).value=clamp(num(k),+$(k).min,+$(k).max)
 if((k==='metro'||k==='pre')&&!hasGrid){hasGrid=true;$('gridpanel').hidden=false;message('默认 120 BPM，点击重测可分析歌曲')}
 opts();region(loop)
}
function quant(n){
 if(!hasGrid||!num('snap'))return n
 const step=period()*(num('snap')<0?num('meter'):1/num('snap'))
 return clamp(Math.round(offset+step*Math.round((n-offset)/step)),0,N)
}
function ticks(g,w,h,span,X){
 if(!hasGrid||!$('grid').checked)return
 const p=period(),m=num('meter'),step=w*p/span
 const skip=step>14?1:m*Math.max(1,Math.ceil(22/step))
 for(let i=Math.floor((left-offset)/p/skip)*skip;offset+i*p<left+span;i+=skip){
  const x=X(offset+i*p),strong=i%m===0
  g.fillStyle=strong?'#adf6d58a':'#e0f5ed36';g.fillRect(x,26,1,h-30)
  if(strong){g.fillStyle='#c5e9dc';g.fillText(String(1+i/m),x+3,36)}
 }
}
function shift(d){
 if(!selected())return
 const size=B-A;A=clamp(A+d*size,0,N-size);B=A+size;region(true,true)
}
$('prev').onclick=()=>shift(-1);$('next').onclick=()=>shift(1)
$('all').onclick=()=>scale(1/zoom)
$('focus').onclick=()=>{
 if(!selected())return
 zoom=Math.min(128,N/(B-A)*.9);left=clamp((A+B-N/zoom)/2,0,N-N/zoom)
 $('z').textContent=zoom.toFixed(1)+'×';draw()
}
for(let id of ['ta','tb'])$(id).onchange=()=>{
 const a=clamp(Math.round(num('ta')*sec),0,N-4410)
 A=a;B=clamp(Math.round(num('tb')*sec)||N,a+4410,N);region(true,true)
}
$('out').onclick=()=>{
 if(!loaded)return
 $('range').selectedIndex=selected()?0:1;$('range').options[0].disabled=!selected()
 $('format').options[1].disabled=!ready;$('format').selectedIndex=0;$('save').showModal()
}
$('download').onclick=async()=>{
 const name=song.title,full=$('range').selectedIndex
 const body={start:full?0:A,end:full?N:B,speed:$('tempoOut').selectedIndex?num('speed')/100:1,channel:$('channel').value,levels:[levels,[0,0,1,1,1,1,1],[1,0,0,0,0,0,0]][$('format').selectedIndex]}
 $('save').close();message('正在导出…')
 const res=await fetch('/'+song.id+'/export',{method:'POST',headers:{'X-GuitarCoverLab':'1'},body:JSON.stringify(body)})
 if(!res.ok)throw Error('导出失败')
 downloadBlob(await res.blob(),name+'-'+body.channel+'-'+body.speed+'x.wav');message('已生成 WAV')
}
function footprint(bytes){
 $('footprint').textContent='此浏览器 · '+(bytes/1024**2).toFixed(1)+' MiB / 2 GiB'
}
$('purge').onclick=async()=>{
 if(!confirm('只清空此浏览器下载的音频副本？服务器曲库、收藏和分析记录会保留。'))return
 try{footprint(await clearAudio())}catch{message('无法访问浏览器缓存')}
}
$('history').onclick=async()=>{
 const songs=await api('library')
 reconcile(songs).then(footprint).catch(()=>{$('footprint').textContent='此浏览器缓存不可用'})
 function refresh(){
  $('list').replaceChildren()
  for(let d of songs.filter(d=>d.title.toLowerCase().includes($('search').value.toLowerCase()))){
   let e=entry($('list'))
   button(e,d.title+' · '+fmt(d.duration*sec)+' · '+Math.round(d.size/1048576)+' MB',()=>{$('lib').close();load(d)})
   button(e,'改名',async()=>{let title=prompt('歌曲名称',d.title)?.trim();if(!title)return;await api(d.id+'/rename',JSON.stringify({title}));d.title=title;if(d.id===song?.id)song.title=$('title').textContent=title;refresh()})
   button(e,'删除',async()=>{if(!confirm('移除「'+d.title+'」的全部本地缓存及片段？源文件保留。'))return
    if(d.id===song?.id){toggle(false);active=false}
    try{await api(d.id+'/remove',JSON.stringify({id:d.id}))}catch(err){active=true;throw err}
    if(d.id===song?.id)downloads?.abort()
    await clearAudio(d.id).then(footprint).catch(()=>{})
    if(d.id===song?.id)location.reload();else{songs.splice(songs.indexOf(d),1);refresh()}
   })
  }
 }
 $('search').value='';$('search').oninput=refresh;refresh();$('lib').showModal()
}
setInterval(persist,1800)
window.addEventListener('pagehide',()=>persist(true))


const library=await api('library')
reconcile(library).catch(()=>{})




import {setup} from './ai.js'
const assistant=setup({$,api,toggle,tabs,fmt,message,select:(a,b)=>{A=a;B=b;region(true,true)},context:()=>({id:song?.id,a:A,b:B,ready:guitarLoaded,settings:[$('channel').value,hasGrid?num('bpm')+' BPM '+$('meter').selectedOptions[0].text:'速度未知',$('tuning').value].join(' · ')})})

if(library.length)load(library.find(d=>d.id===localStorage.last)||library[0])
