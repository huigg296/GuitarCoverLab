import {surface,paint,bars} from './waveform.js'
import {audioBuffer,reconcile,clearAudio} from './audio-cache.js'
import {inputs,button,entry,downloadBlob,capture,restore} from './session.js'
const $=id=>document.getElementById(id), canvas=$('wave'), keys=['Original','Guitar','Vocals','Bass','Drums','Piano','Other'],labels=['原曲','吉他','人声','贝斯','鼓组','钢琴','其他'],colors=['#95dcca','#158769','#bd6e58','#8473bf','#5189b4','#c99543','#829387']
let ctx,node,song,token=0,ready=false,loaded=false,play=false,pos=0,N=0,A=null,B=null,loop=false,zoom=1,left=0,mode=0,peaks=[],mix=[],drag=null,timer,toast
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), sec=44100,fmt=n=>{let t=Math.round(n/4410);return String(Math.floor(t/600)).padStart(2,'0')+':'+String(Math.floor(t/10)%60).padStart(2,'0')+'.'+t%10}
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
 if(v){stop();ctx.resume();if(pos>=N)seek(loop?A:0)}
 if(!v)light(-1)
 play=v;send({play});progress();$('play').classList.toggle('playing',v);$('play').ariaLabel=v?'暂停':'播放'
}
function seek(n){
 browsing=false
 clearTimeout(seekTimer)
 pos=Math.round(clamp(n,0,N))
 if(loop&&(pos<A||pos>=B))pos=A
 light(-1);round=0;send({seek:pos});follow();draw()
}
function follow(){if(focused&&!loop&&(pos<A||pos>=B))outside(true)
 if(!browsing&&!focused&&!drag&&!pan&&(pos<left||pos>=left+N/zoom))left=clamp(pos-N/zoom*.14,0,N-N/zoom)}
function region(on,jump=false){
 clearTimeout(seekTimer)
 if(!loaded)return
 if(on&&(A==null||B==null)){A=0;B=N}
 if(focused&&selected()){left=A;zoom=N/(B-A)}
 else if(focused){focused=false;left=0;zoom=1}
 updateTitle()
 if(on!==loop)round=0
 loop=on;send({loop,a:A,b:B})
 if(loop&&(jump||pos<A||pos>=B))seek(A)
 $('ta').value=A==null?'':(A/sec).toFixed(3);$('tb').value=B==null?'':(B/sec).toFixed(3)
 $('loop').classList.toggle('on',loop);$('loop').setAttribute('aria-pressed',String(loop))
 $('a').textContent='A  '+(A==null?'--:--':fmt(A))
 $('b').textContent='B  '+(B==null?'--:--':fmt(B))
 draw()
}
let seekTimer,focused=false,prior=null,round=0,chosenId=null
function current(){
 const matches=d=>d.A===A&&d.B===B
 return parts.find(d=>d.id===chosenId&&matches(d))||parts.find(matches)
}
function updateTitle(){
 if(!song)return
 const d=current(),name=song.title.replace(/^\d{1,3}[-. ]+(.+)/,'$1')
 $('title').textContent=focused?(d?.name||'选段练习'):name
 $('title').title=$('title').textContent
 $('detail').textContent=focused?[name,song.artist].filter(Boolean).join(' · '):song.artist||'吉他练习'
 $('clip').hidden=!selected()
 $('app').classList.toggle('focused',focused)
 $('star').ariaLabel=d?'编辑收藏':'收藏片段'
 const btn=$('focus')
 btn.replaceChildren()
 if(!focused&&d){
  let label=document.createElement('span');label.textContent=d.name;btn.append(label)
 }
 const action=document.createElement('b')
 action.textContent=focused?'←  看前后':'练这一段  ›'
 btn.append(action)
 $('star').classList.toggle('on',!!d)
 $('star').title=d?'编辑已收藏的片段':'收藏片段'
 $('fit').title=focused||!selected()?'查看全曲':'放大选区'
 document.querySelectorAll('#parts .entry').forEach((row,i)=>row.classList.toggle('current',parts[i]===d))
 markers()
}
function markers(){
 const box=$('markers')
 box.replaceChildren()
 if(!N||!parts.length)return
 const width=box.clientWidth
 if(!width)return
 const active=current(),occupied=[]
 for(const d of [...parts].sort((a,b)=>Number(b===active)-Number(a===active)||a.A-b.A)){
  const span=width*(d.B-d.A)/N
  let len=Math.min(144,Math.max(63,d.name.length*14+14,span))
  const center=(d.A+d.B)*width/(2*N)
  const fits=()=>occupied.every(([l,r])=>center+len/2<l||center-len/2>r)
  if(!fits()){len=10;if(!fits())continue}
  const l=clamp(center-len/2,0,width-len)
  occupied.push([l,l+len])
  const el=button(box,len>10?d.name:'•',()=>recall(d))
  el.style.cssText='left:'+l+'px;width:'+len+'px;--span:'+Math.max(7,span)+'px'
  el.classList.toggle('current',d===active)
  el.title=d.name+' · '+fmt(d.A)+' · '+d.controls.speed+'%'
 }
}
function recall(d){
 $('book').hidePopover()
 chosenId=d.id;prior=null;focused=true
 apply(d,true)
}
function aim(){
 browsing=false
 clearTimeout(seekTimer)
 if(!selected())return
 if(!focused)prior={left,zoom}
 focused=true;zoom=N/(B-A);left=A
 if(!loop)region(true)
 else{updateTitle();draw()}
}
function outside(full=false){
 browsing=false
 clearTimeout(seekTimer)
 focused=false
 if(full||!selected()){zoom=1;left=0}
 else{
  const span=Math.min(N,Math.max((B-A)*2.2,Math.min(N,sec*12)))
  if(prior&&prior.left<=A&&prior.left+N/prior.zoom>=B&&N/prior.zoom>B-A){
   left=prior.left;zoom=prior.zoom
  }else{zoom=N/span;left=clamp((A+B-span)/2,0,N-span)}
 }
 prior=null;updateTitle();draw()
}
function progress(){
 const inc=num('inc'),speed=num('speed'),goal=num('goal'),every=num('every')
 const active=inc>0&&loop&&goal>speed&&(focused||play)
 $('ramp').hidden=!inc
 $('ramp').textContent=inc?(speed>=goal?'已达目标 '+goal+'%':'↗  每 '+every+' 遍 +'+inc+'%'):''
 const box=$('progress'),key=[active,round,speed,inc,goal,every].join('/')
 if(box.dataset.key===key)return
 box.dataset.key=key
 box.replaceChildren()
 if(!active)return
 const bar=document.createElement('i')
 bar.style.setProperty('--done',Math.min(100,100*(round+1)/every)+'%')
 box.append(bar,'第 '+(round+1)+' 遍  ·  '+(every-round===1?'本遍后':'本遍后再练 '+(every-round-1)+' 遍')+'升至 '+Math.min(goal,speed+inc)+'%')
}
function draw(){
 if(!loaded||!N)return
 const compact=false
 const span=N/zoom,hasRange=selected(),meter=num('meter'),beat=period()
 const grid=hasGrid&&$('grid').checked
 const v=peaks[mode===1?1:0]?.[$('channel').value]
 paint(canvas,$('rail'),{A,B,N,pos,left,span,focused,hasRange,loop,v,parts,fmt,beat,meter,offset,grid,compact})
 $('now').textContent=focused?fmt(A):fmt(pos)
 $('length').textContent=focused?'':fmt(N).slice(0,5)
 if(hasRange){
  const count=(B-A)/beat/meter
  const start=Math.round((A-offset)/beat/meter)
  const index=clamp(Math.floor((pos-offset)/beat/meter)-start+1,1,Math.max(1,Math.round(count)))
  const label=hasGrid&&count>=.95?(focused&&grid?'第 '+index+' / '+Math.round(count)+' 小节':'约 '+(Math.abs(Math.round(count)-count)<.12?Math.round(count):+count.toFixed(1))+' 小节')+'  ·  ':''
  $('hint').textContent=(loop?'↻  ':'')+label+(focused?fmt(pos)+'   /   '+fmt(B):((B-A)/sec).toFixed(2)+' 秒')
 }else $('hint').textContent=A!=null?'已设置 A · 按 B 定终点':'右键拖选循环 · 滚轮缩放'
 progress()
}
function minis(){
 if(!$('mixbox').matches(':popover-open'))return
 document.querySelectorAll('.row canvas').forEach(c=>{
  const [g,w,h]=surface(c),k=+c.dataset.k
  bars(g,w,h,peaks[k]?.[$('channel').value],0,N,colors[k])
 })
}
function setSpeed(value){
 $('speed').value=value
 $('rate').textContent=$('speed').value+'%'
 $('speed').style.setProperty('--ratio',(($('speed').value-50)*100/75)+'%')
 progress()
}
function chooseZoom(f){
 if(!loaded)return
 focused=false;prior=null;zoom=clamp(zoom*f,1,Math.max(1,N/sec*2))
 left=clamp(pos-N/zoom/2,0,N-N/zoom);updateTitle();draw()
}
const rail=$('rail')
let pan=null,browsing=false
const railPosition=e=>Math.round(clamp((e.clientX-rail.getBoundingClientRect().left)/rail.clientWidth,0,1)*N)
function browse(start,span){
 if(focused){focused=false;prior=null;updateTitle()}
 browsing=true
 zoom=N/span;left=clamp(start,0,N-span)
 draw()
}
canvas.addEventListener('wheel',e=>{
 if(!loaded||e.ctrlKey||e.metaKey||!e.deltaY)return
 e.preventDefault()
 if(drag)return
 clearTimeout(seekTimer)
 const x=clamp((e.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth,0,1)
 const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1)
 const span=clamp(N/zoom*Math.exp(clamp(delta,-400,400)*.0025),Math.min(N,4410),N)
 browse(left+x*(N/zoom-span),span)
},{passive:false})
function edge(n){
 if(zoom<=1)return null
 const a=Math.abs(n-left),b=Math.abs(n-left-N/zoom)
 return Math.min(a,b)<7*N/rail.clientWidth?(a<b?'left':'right'):null
}
rail.onpointerdown=e=>{
 if(!loaded)return
 rail.setPointerCapture(e.pointerId)
 pan={x:e.clientX,start:railPosition(e),left,right:left+N/zoom,edge:edge(railPosition(e))}
}
rail.onpointermove=e=>{
 const n=railPosition(e)
 if(!pan){rail.style.cursor=edge(n)?'ew-resize':'grab';return}
 if(!pan.moved&&Math.abs(e.clientX-pan.x)<3)return
 pan.moved=true
 if(pan.edge==='left'){
  const start=Math.min(n,pan.right-4410)
  return browse(start,pan.right-start)
 }
 if(pan.edge==='right')return browse(pan.left,Math.max(4410,n-pan.left))
 const f=pan.start>=pan.left&&pan.start<=pan.right?pan.start-pan.left:N/zoom/2
 browse(n-f,N/zoom)
}
rail.onpointerup=e=>{
 if(!pan)return
 const moved=pan.moved;pan=null
 if(moved)return
 const n=railPosition(e)
 if(focused&&(n<A||n>=B))outside(true)
 if(loop&&(n<A||n>=B))region(false)
 left=clamp(n-N/zoom/2,0,N-N/zoom);seek(n)
}
rail.onpointercancel=()=>pan=null
rail.ondblclick=()=>outside(true)
canvas.ondblclick=e=>{
 const n=sample(e)
 clearTimeout(seekTimer)
 if(!selected()||n<A||n>=B)outside(true)
 else aim()
}
$('fit').onclick=()=>focused||!selected()?outside(true):aim()
$('focus').onclick=()=>focused?outside():aim()
$('plus').onclick=()=>chooseZoom(2)
$('minus').onclick=()=>chooseZoom(.5)
$('all').onclick=()=>{$('extra').hidePopover();outside(true)}
$('slower').onclick=()=>{$('speed').value=num('speed')-5;$('speed').oninput()}
$('faster').onclick=()=>{$('speed').value=num('speed')+5;$('speed').oninput()}
let metro=false
$('clicker').onclick=()=>{
 metro=!metro
 if(metro&&!hasGrid){hasGrid=true;message('默认 120 BPM，点击 BPM 可校准')}
 opts()
}
$('mixbox').ontoggle=minis
function stepPart(dir){
 const i=parts.indexOf(current())
 if(i>=0&&parts.length>1)return recall(parts[(i+dir+parts.length)%parts.length])
 if(selected())shift(dir)
 else seek(dir<0?0:Math.min(N,pos+sec*10))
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
 let d
 try{d=await api(song.id+'/status')}
 catch(error){
  if(id===token){$('split').textContent='加载失败 · 重试';$('split').disabled=false;message(error.message)}
  return
 }
 if(id!==token)return
 const b=$('split');b.dataset.running='';b.disabled=true;b.hidden=false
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
  b.textContent='✓ 六轨就绪';b.hidden=true;$('reset').disabled=false
 }catch(err){
  if(id!==token)return
  b.disabled=false;b.textContent='加载失败 · 重试'
  message(err.message)
 }
 }else if(['idle','error','cancelled'].includes(d.status)){
 b.disabled=false;b.textContent=d.status!=='error'?'提取吉他 · 六轨分离':'分离失败 · 重试'
 if(d.status==='error')message('请查看本曲缓存目录的 analysis.log')
 }else{b.disabled=false;b.dataset.running='1';b.textContent=d.status+' · 取消';timer=setTimeout(()=>check(id),1200)}
}
async function load(d){
 clearTimeout(seekTimer);persist();active=false;stop();downloads?.abort()
 for(const el of document.querySelectorAll(':popover-open'))el.hidePopover()
 focused=false;prior=null;chosenId=null;round=0;drag=pan=null
 $('tabParts').disabled=true;$('app').inert=true;$('split').hidden=false;downloads=new AbortController()
 guitarLoaded=false;pendingMix=[];desiredMode=1
 let id=++token;clearTimeout(timer);toggle(false);loaded=ready=false
 if(node){send({dispose:true});node.port.onmessage=null;node.disconnect();node.port.close();node=null}
 if(!ctx){ctx=new AudioContext({sampleRate:sec});await ctx.audioWorklet.addModule('/engine.js')}
 if(id!==token)return
 song=d;localStorage.last=d.id;node=new AudioWorkletNode(ctx,'deck',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});node.connect(ctx.destination)
 node.port.onmessage=({data})=>{
  if(id!==token)return
  if(data.rate){round=0;setSpeed(Math.round(data.rate*100));return}
  if(!play)return
  if(data.pulse!==undefined)return light(data.pulse,data.pre)
  round=data.count||0;pos=data.pos
  if(!data.play)toggle(false)
  follow();draw()
 }
 $('empty').hidden=true;$('app').hidden=false;$('title').textContent=d.title
 cover($('artwork'),d)
 $('detail').textContent=d.artist||'吉他练习'
 $('tracks').innerHTML='<p>提取吉他后，可独奏、混音或下载六条音轨</p>'
 $('split').disabled=$('reset').disabled=true;$('split').textContent='读取音频…'
 browsing=false;pos=left=0;A=B=null;peaks=[];mix=[];zoom=1
 let saved
 try{
  await pcm(0,id);if(id!==token)return
  const current=await api(d.id+'/state');if(id!==token)return
  saved=current.state
  session={revision:current.revision,base:structuredClone(saved.parts||[]),pending:false,blocked:false}
  $('records').hidden=!d.records
 }catch(error){
  if(id===token){$('app').hidden=true;$('app').inert=false;$('empty').hidden=false;message('载入失败，请从曲库重试')}
  return
 }
 parts=saved.parts||[]
 loaded=true;$('app').inert=false;$('tabParts').disabled=false
 $('trackInfo').textContent=d.title
 showParts();message('');apply(saved)
 if(!focused&&selected()&&loop&&N/(B-A)>3)outside()
 active=true;prevSave='';await check(id)

}
$('split').onclick=async()=>{let id=token
if($('split').dataset.running){
 if(!confirm('取消本次分轨？原曲和练习记录会保留。'))return
 try{await api(song.id+'/cancel','')}catch(e){message(e.message)}
 return
}
if($('split').textContent==='加载失败 · 重试')return check(id);$('split').disabled=true;try{await api(song.id+'/split','');if(token===id)check(id)}catch(e){if(token===id){$('split').disabled=false;message(e.message)}}}
$('reset').onclick=()=>{mixer();setMode(3)}
$('open').onclick=$('choose').onclick=()=>$('file').click()
async function upload(f){
 if(!f)return
 message('正在导入…');let d=await api('upload',f,{'X-Name':encodeURIComponent(f.name)});await load(d)
}
$('file').onchange=e=>{upload(e.target.files[0]);e.target.value=''}
const art=$('artwork')
let savingArt=false
async function changeArt(file){
 if(!song||savingArt)return
 const id=song.id
 savingArt=true
 try{
  let body=''
  if(file){
   if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>20*1024**2)throw Error('请选择 20 MB 以内的 JPG、PNG 或 WebP')
   const image=await createImageBitmap(file).catch(()=>{throw Error('无法读取这张图片')})
   const c=document.createElement('canvas')
   c.width=c.height=600
   const side=Math.min(image.width,image.height)
   c.getContext('2d').drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,600,600)
   image.close()
   body=await new Promise(resolve=>c.toBlob(resolve,'image/webp',.96))
   if(body?.type!=='image/webp')throw Error('浏览器无法转换图片')
  }
  const result=await api(id+(file?'/artwork':'/restoreArt'),body)
  if(song?.id===id){
   Object.assign(song,result)
   cover(art,song)
   message(file?'封面已更新':'已恢复默认封面')
  }
 }finally{savingArt=false}
}
$('pickArt').onclick=()=>$('artFile').click()
$('artFile').onchange=e=>{
 const file=e.target.files[0]
 e.target.value=''
 if(file)changeArt(file)
}
$('restoreArt').onclick=()=>changeArt(null)
function dragEnd(){
 art.classList.remove('hoverArt')
 $('drop').hidden=true
}
window.ondragover=e=>{
 e.preventDefault()
 const picture=e.dataTransfer.items[0]?.type.startsWith('image/')
 art.classList.toggle('hoverArt',!!picture&&art.contains(e.target))
 $('drop').hidden=!!picture
}
window.ondragleave=e=>{if(!e.relatedTarget)dragEnd()}
window.ondrop=e=>{
 e.preventDefault();dragEnd()
 const f=e.dataTransfer.files[0]
 if(!f)return
 if(f.type.startsWith('image/')){
  if(art.contains(e.target)&&song)changeArt(f)
  else message('请把图片拖到歌曲封面上')
 }else upload(f)
}
$('close').onclick=()=>$('lib').close()
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>setMode(+b.dataset.mode))
$('play').onclick=()=>toggle()
$('back').onclick=()=>seek(A??0)
$('loop').onclick=()=>region(!loop)
$('clear').onclick=()=>{A=B=null;region(false)}
$('a').onclick=()=>{A=Math.min(Math.round(pos),N-4410);if(B-A<4410)B=null;region(B!=null)}
$('b').onclick=()=>{B=Math.max(Math.round(pos),4410);if(A==null||B-A<4410)A=0;region(true,true)}
$('speed').oninput=()=>{send({speed:num('speed')/100});setSpeed(num('speed'))}
$('rate').onclick=()=>{$('speed').value=100;$('speed').oninput()}
const sample=e=>Math.round(clamp(left+(e.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth*N/zoom,0,N))
canvas.oncontextmenu=e=>e.preventDefault()
function gesture(e){
 if(e.button===2||e.shiftKey)return 'select'
 if(!selected())return 'pan'
 const raw=sample(e),unit=N/zoom/canvas.clientWidth
 const a=Math.abs(raw-A),b=Math.abs(raw-B)
 if(Math.min(a,b)<=10*unit)return a<b?'a':'b'
 const top=false?6:focused?14:48
 if(raw>A&&raw<B&&Math.abs(e.clientY-canvas.getBoundingClientRect().top-top)<=9)return 'move'
 return 'pan'
}
canvas.onpointerdown=e=>{
 if(!loaded||drag||![0,2].includes(e.button))return
 clearTimeout(seekTimer)
 canvas.setPointerCapture(e.pointerId)
 const kind=gesture(e),n=quant(sample(e))
 drag={kind,x:e.clientX,left,start:kind==='a'?B:kind==='b'?A:n,n,old:[A,B]}
}
canvas.onpointermove=e=>{
 if(!drag){
  canvas.style.cursor=({move:'move',a:'ew-resize',b:'ew-resize',select:'crosshair',pan:'grab'})[gesture(e)]
  return
 }
 const delta=e.clientX-drag.x
 if(!drag.moved&&Math.abs(delta)<4)return
 drag.moved=true
 if(drag.kind==='pan'){
  canvas.style.cursor='grabbing'
  return browse(drag.left-delta*N/zoom/canvas.clientWidth,N/zoom)
 }
 const n=quant(sample(e))
 if(drag.kind==='move'){
  const len=drag.old[1]-drag.old[0]
  A=clamp(drag.old[0]+n-drag.n,0,N-len);B=A+len
 }else{
  if(Math.abs(n-drag.start)<4410)return
  A=Math.min(n,drag.start);B=Math.max(n,drag.start)
 }
 drag.changed=true;draw()
}
canvas.onpointerup=e=>{
 if(!drag)return
 const d=drag;drag=null
 canvas.style.cursor='grab'
 if(d.changed){focused=false;prior=null;region(true,true)}
 else if(!d.moved&&d.kind!=='select'){
  const n=sample(e)
  const locate=()=>{
   if(loop&&(n<A||n>=B))region(false)
   seek(n)
  }
  if(selected()||zoom>1)seekTimer=setTimeout(locate,235)
  else locate()
 }
}
canvas.onpointercancel=()=>{if(drag){[A,B]=drag.old;drag=null;draw()}}
window.onresize=()=>{draw();minis();if(loaded)markers()}
window.onkeydown=e=>{
 if(e.key==='Escape'&&loaded&&!document.querySelector('dialog[open],:popover-open')){
  canvas.onpointercancel()
  $('clear').click()
  return
 }
 if(e.target.matches('input[type=range]')&&e.key.startsWith('Arrow'))return
 if(document.querySelector('dialog[open]')||e.target.matches('input:not([type=range]),textarea,select')||!loaded)return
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
let taps=[]
function light(index,pre=false){
 $('countIn').hidden=!pre
 if(pre)$('countIn').textContent='预备  '+(index+1)+' / '+num('meter')
 Array.from($('dots').children).forEach((dot,i)=>dot.classList.toggle('lit',i===index))
}
function rhythm(){
 const pattern=$('pattern').value.padEnd(num('meter'),'1').slice(0,num('meter'))
 $('pattern').value=pattern
 $('accent').checked=pattern[0]==='2'
 const dots=$('dots')
 if(dots.dataset.pattern===pattern)return
 dots.dataset.pattern=pattern
 dots.replaceChildren()
 Array.from(pattern,(tone,i)=>{
  const dot=button(dots,i+1,()=>{
   const next=String((Number(tone)+2)%3)
   $('pattern').value=pattern.slice(0,i)+next+pattern.slice(i+1)
   hasGrid=true;opts()
   dots.children[i].focus()
  })
  dot.dataset.tone=tone
  dot.title='第 '+(i+1)+' 拍 · '+['静音','普通','重音'][tone]+'，点击切换'
  dot.ariaLabel=dot.title
 })
}
$('tap').onclick=()=>{
 const now=performance.now()
 if(now-taps.at(-1)>2500)taps=[]
 taps.push(now);taps=taps.slice(-8)
 if(taps.length<2)return
 $('bpm').value=clamp(Math.round(60000*(taps.length-1)/(now-taps[0])*100)/100,25,400)
 $('bpm').onchange()
}
function opts(){
 rhythm()
 if(!metro&&$('countIn').hidden)light(-1)
 round=0;send({opts:{ch:$('channel').value,period:period(),origin:offset,meter:num('meter'),metro,level:num('level')/200,bars:num('bars'),repeatPre:$('repeatPre').checked,div:num('division'),pattern:Array.from($('pattern').value,Number),gap:num('gap')*sec,inc:num('inc')/100,every:clamp(num('every'),1,99),goal:clamp(num('goal'),50,125)/100}})
 $('tempo').textContent=hasGrid?num('bpm')+' BPM':'分析节拍'
 $('clicker').classList.toggle('on',metro)
 $('clicker').setAttribute('aria-pressed',String(metro))
 $('clicker').title=metro?'关闭节拍器':'开启节拍器'
 draw();minis()
}
function snapshot(){
 return {A,B,loop,mode:ready?mode:desiredMode,mix:structuredClone(mix.length?mix:pendingMix),controls:{...capture(),metro},offset,hasGrid}
}
let session
const client=crypto.randomUUID()
function syncParts(remote){
 if(session.pending||session.blocked||remote.revision<=session.revision)return
 if(editing&&$('edit').open)return
 if(JSON.stringify(parts)!==JSON.stringify(session.base)){
  // Allow strictly additive concurrent edits. Never silently replace local changes.
  if(!session.base.every((c,i)=>JSON.stringify(c)===JSON.stringify(remote.parts[i]))){
   session.blocked=true
   message('片段存在编辑冲突，已暂停保存。请重新载入歌曲')
   return
  }
  parts.push(...remote.parts.slice(session.base.length))
 }else parts=structuredClone(remote.parts)
 session.revision=remote.revision
 session.base=structuredClone(remote.parts)
 showParts();draw()
}
function currentState(){
 if(!active||!session)return {client,song:null}
 return {client,song:song.id,revision:session.revision,position:Math.round(pos),a:A,b:B,
  play,loop,mode,speed:num('speed')/100,channel:$('channel').value,settings:snapshot(),levels,ready,focused}
}
async function command(msg){
 const a=msg.action
 if(msg.song!==currentState().song||msg.client!==client)throw Error('Song changed')
 if(a.op==='open'){
  const target=(await api('library')).find(d=>d.id===a.id)
  if(!target||msg.song!==currentState().song)throw Error('Song changed')
  await load(target)
  if(!active||song.id!==a.id)throw Error('Load failed')
  return
 }
 if(!active||session.blocked||drag||$('edit').open)throw Error('Player busy')
 if(a.op==='refresh'){
  const id=song.id
  const d=await api(id+'/status')
  if(!active||id!==song.id)throw Error('Song changed')
  song.title=d.title;updateTitle()
  if(!ready){clearTimeout(timer);check(token)}
 }else if(a.op==='play'){
  await ctx.resume()
  if(!active||msg.song!==song.id)throw Error('Song changed')
  toggle(true)
 }else if(a.op==='pause')toggle(false)
 else if(a.op==='seek'){
  if(loop&&(a.n<A||a.n>=B))region(false)
  seek(a.n)
 }else if(a.op==='range'){
  focused=false;prior=null;A=a.a;B=a.b;region(a.loop,true)
 }else if(a.op==='loop')region(a.value)
 else if(a.op==='view'){
  if(a.value==='focus'&&!selected())throw Error('No selection')
  a.value==='focus'?aim():outside(true)
 }else if(a.op==='clip'){
  const clip=parts.find(d=>d.id===a.id)
  if(!clip)throw Error('Clip unavailable')
  recall(clip)
 }else if(a.op==='mode'){
  if(a.mode!==0&&!ready)throw Error('Stems not loaded')
  setMode(a.mode);desiredMode=a.mode
 }else if(a.op==='mix'){
  if(!ready)throw Error('Stems not loaded')
  const next=structuredClone(mix)
  if(a.reset)next.forEach(t=>Object.assign(t,{s:false,m:false,v:1}))
  else Object.assign(next[a.index],a.change)
  restoreMix({mix:next});setMode(3)
 }else if(a.op==='settings'){
  const values=a.values
  restore(values)
  if('speed' in values)$('speed').oninput()
  if('metro' in values)metro=values.metro
  if('offset' in values)offset=values.offset
  if('meter' in values||'bpm' in values||'offset' in values||values.metro||values.bars)hasGrid=true
  balance();opts()
 }else throw Error('Unknown action')
}
let reporting=false
async function heartbeat(){
 if(reporting||(!active&&song))return
 reporting=true
 try{
  const s=session
  const remote=await api('heartbeat',JSON.stringify(currentState()))
  if(active&&s===session&&remote.parts)syncParts(remote)
  const msg=remote.command
  if(msg){
   let result={}
   try{await command(msg);result=currentState()}
   catch(e){result.error=e.message}
   await api('ack',JSON.stringify({client,id:msg.id,result,state:currentState()}))
  }
 }catch{/* retry on next heartbeat */}finally{reporting=false}
}
setInterval(heartbeat,450)
window.addEventListener('pagehide',()=>fetch('/heartbeat',{method:'POST',headers:{'X-GuitarCoverLab':'1'},body:JSON.stringify({client,closed:true}),keepalive:true}))
async function persist(exit=false){
 if(!active||!song||!loaded||!session||session.blocked)return
 const s=session
 const state={...snapshot(),pos,parts:structuredClone(parts),focused,chosenId}
 const value=JSON.stringify(state)
 if(value===prevSave)return
 if(s.pending){s.again=true;return}
 s.pending=true
 prevSave=value
 try{
  const body=JSON.stringify({revision:s.revision,state})
  const r=await fetch('/'+song.id+'/state',{method:'POST',headers:{'X-GuitarCoverLab':'1'},body,keepalive:exit&&body.length<60000})
  if(!r.ok)throw Error()
  s.revision=(await r.json()).revision
  s.base=state.parts
 }catch{
  if(s===session){prevSave='';message('保存未完成，正在重新同步');setTimeout(heartbeat,0)}
 }finally{
  s.pending=false
  if(s===session&&s.again){s.again=false;setTimeout(()=>persist(),100)}
 }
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
 metro=!!d.controls?.metro
 taps=[]
 restore({...defaults,...d.controls})
 if(!d.controls?.bars&&Number(d.controls?.pre)>0)$('bars').value='1'
 balance()
 offset=d.offset||0;hasGrid=!!d.hasGrid
 if(!clip){focused=!!d.focused;chosenId=d.chosenId||null}
 A=d.A??null;B=d.B??null
 pendingMix=structuredClone(d.mix||[])
 const wanted=d.mode??1
 if(ready)restoreMix(d)
 else if(guitarLoaded&&pendingMix.length)mix=structuredClone(pendingMix)
 setMode(ready?wanted:guitarLoaded&&wanted!==0?1:0)
 desiredMode=wanted;$('speed').oninput();opts()
 region(clip||!!d.loop);seek(clip?A:d.pos||0)
}
function showParts(){
 $('parts').replaceChildren()
 $('total').textContent=parts.length
 parts.forEach(d=>{
  const e=entry($('parts'))
  const b=button(e,'',()=>recall(d))
  b.className='clipInfo'
  for(const [tag,text] of [['b',d.name],['em',d.controls.speed+'%'],['small',fmt(d.A)+' – '+fmt(d.B)+'　'+(d.note||['原曲','吉他','伴奏','混音'][d.mode])]]){
   let el=document.createElement(tag);el.textContent=text;b.append(el)
  }
  button(e,'编辑',()=>edit(d))
 })
 if(loaded)updateTitle()
 persist()
}
for(const [id,step] of [['up',-1],['down',1]]){
 $(id).onclick=()=>{
  const i=parts.indexOf(editing),j=i+step
  if(i<0||!parts[j])return
  ;[parts[i],parts[j]]=[parts[j],parts[i]]
  showParts();$('edit').close();$('book').showPopover()
 }
}
$('removePart').onclick=()=>{
 if(!editing||!confirm('删除收藏「'+editing.name+'」？'))return
 parts.splice(parts.indexOf(editing),1)
 $('edit').close();showParts()
}
function edit(d){
 editing=d;$('partTitle').value=d?.name||'练习 '+(parts.length+1)
 $('memo').value=d?.note||'';$('update').checked=!d;$('update').disabled=!d
 $('book').hidePopover()
 $('editActions').hidden=!d
 $('edit').showModal()
}
const selected=()=>A!=null&&B!=null&&B>A
$('star').onclick=()=>selected()?edit(current()):message('请先右拖或 Shift + 左拖框选')
$('editForm').onsubmit=e=>{
 e.preventDefault()
 if($('update').checked&&!selected())return message('请先选择片段')
 const d=editing||{id:crypto.randomUUID()}
 if($('update').checked)Object.assign(d,snapshot())
 d.name=$('partTitle').value;d.note=$('memo').value
 if(!editing)parts.push(d)
 chosenId=d.id;$('edit').close();showParts();message('已保存片段')
}
async function analyze(){
 if(!loaded)return
 const t=token
 $('beats').disabled=true;$('tempo').textContent='检测中…'
 try{
  const result=await api(song.id+'/tempo','')
  if(t!==token)return
  $('bpm').value=result.bpm;offset=Math.round(result.offset*sec)%period();hasGrid=true
  $('gridpanel').showPopover();opts();region(loop)
  message('已估算固定速度网格，可手动校准强拍')
 }finally{$('beats').disabled=false;opts()}
}
$('beats').onclick=()=>{if(!hasGrid)return analyze();$('gridpanel').togglePopover()}
$('reanalyze').onclick=analyze
for(const [id,factor] of [['half',.5],['twice',2]])$(id).onclick=()=>{hasGrid=true;$('bpm').value=clamp(num('bpm')*factor,25,400);opts();region(loop)}
$('origin').onclick=()=>{hasGrid=true;offset=Math.round(pos);opts()}
$('early').onclick=()=>{offset-=441;opts()};$('late').onclick=()=>{offset+=441;opts()}
function balance(){
 for(const k of ['level','music'])$(k+'Value').value=num(k)+'%'
 send({balance:{level:num('level')/200,music:num('music')/100}})
}
$('music').oninput=$('level').oninput=balance
for(let k of inputs)if(!['speed','level','music'].includes(k))$(k).onchange=()=>{
 if($(k).type==='number')$(k).value=clamp(num(k),+$(k).min,+$(k).max)
 if(k==='accent')$('pattern').value=($(k).checked?'2':'1')+$('pattern').value.slice(1)
 if(['bpm','meter','accent','division','bars'].includes(k))hasGrid=true
 opts();region(loop)
}
function quant(n){
 if(!hasGrid||!num('snap'))return n
 const step=period()*(num('snap')<0?num('meter'):1/num('snap'))
 return clamp(Math.round(offset+step*Math.round((n-offset)/step)),0,N)
}

function shift(d){
 if(!selected())return
 const size=B-A;A=clamp(A+d*size,0,N-size);B=A+size;region(true,true)
}
$('prev').onclick=()=>stepPart(-1);$('next').onclick=()=>stepPart(1)
$('leftPart').onclick=()=>shift(-1);$('rightPart').onclick=()=>shift(1)
for(let id of ['ta','tb'])$(id).onchange=()=>{
 const a=clamp(Math.round(num('ta')*sec),0,N-4410)
 A=a;B=clamp(Math.round(num('tb')*sec)||N,a+4410,N);region(true,true)
}
$('out').onclick=()=>{
 if(!loaded)return
 $('extra').hidePopover();$('range').selectedIndex=selected()?0:1;$('range').options[0].disabled=!selected()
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
 $('footprint').textContent='本机 · '+(bytes/1024**2).toFixed(1)+' MiB / 2 GiB'
}
$('purge').onclick=async()=>{
 if(!confirm('只清空本机缓存的音频副本？服务器曲库、收藏和分析记录会保留。'))return
 try{footprint(await clearAudio())}catch{message('无法访问浏览器缓存')}
}
function cover(box,d){
 if(box.id==='artwork')$('restoreArt').hidden=!d.custom
 box.querySelector('img')?.remove()
 if(!d.cover)return
 const img=new Image()
 img.alt=''
 img.loading=box.id==='artwork'?'eager':'lazy'
 img.onerror=()=>img.remove()
 img.draggable=false
 img.src='/'+d.id+'/cover.webp?v='+d.cover
 box.append(img)
}
$('history').onclick=async()=>{
 const songs=await api('library')
 reconcile(songs).then(footprint).catch(()=>{$('footprint').textContent='此浏览器缓存不可用'})
 function refresh(){
  $('list').replaceChildren()
  for(let d of songs.filter(d=>d.title.toLowerCase().includes($('search').value.toLowerCase()))){
   let e=entry($('list'))
   const open=button(e,d.title+' · '+fmt(d.duration*sec)+' · '+Math.round(d.size/1048576)+' MB',()=>{$('lib').close();load(d)})
   const thumb=document.createElement('span')
   thumb.className='thumb'
   thumb.innerHTML='<svg viewBox="0 0 160 160" aria-hidden="true"><use href="#landscape"/></svg>'
   cover(thumb,d)
   open.prepend(thumb)
   button(e,'改名',async()=>{let title=prompt('歌曲名称',d.title)?.trim();if(!title)return;await api(d.id+'/rename',JSON.stringify({title}));d.title=title;if(d.id===song?.id&&song){song.title=d.title;updateTitle()};refresh()})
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
document.addEventListener('visibilitychange',()=>{if(document.hidden)persist(true)})


const library=await api('library')
reconcile(library).catch(()=>{})




import {stop,openRecords} from './records.js'
$('records').onclick=()=>openRecords(song.id,{$,api,fmt,toggle,select:(a,b)=>{A=a;B=b;prior=null;focused=true;region(true,true)}})

if(library.length)load(library.find(d=>d.id===localStorage.last)||library[0])

async function desktopOptions(){
 const bridge=window.pywebview?.api
 if(!bridge?.locations)return
 $('locations').hidden=false
 if(bridge.device){
  $('device').value=await bridge.device()
  $('device').onchange=()=>bridge.device($('device').value)
 }
 const display=async()=>{$('paths').textContent=await bridge.locations()}
 display()
 for(const name of ['libraryPath','stemsPath','migrate'])$(name).onclick=async()=>{
  if(name==='migrate'&&!confirm('请选择旧版 data 目录。将歌曲、封面和练习记录复制到当前曲库，已有歌曲跳过。完成后重启软件。'))return
  const result=await bridge.choose(name)
  if(result)alert(result)
  display()
 }
}
window.addEventListener('pywebviewready',desktopOptions)
desktopOptions()
