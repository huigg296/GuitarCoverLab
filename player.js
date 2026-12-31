const $=id=>document.getElementById(id), canvas=$('wave'), keys=['Original','Guitar','Vocals','Bass','Drums','Piano','Other'],labels=['原曲','吉他','人声','贝斯','鼓组','钢琴','其他'],colors=['#95dcca','#158769','#bd6e58','#8473bf','#5189b4','#c99543','#829387']
let ctx,node,song,token=0,ready=false,loaded=false,play=false,pos=0,N=0,A=null,B=null,loop=false,zoom=1,left=0,mode=0,peaks=[],mix=[],drag=null,timer,toast
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), sec=44100,fmt=n=>{let t=Math.floor(n/4410);return String(Math.floor(t/600)).padStart(2,'0')+':'+String(Math.floor(t/10)%60).padStart(2,'0')+'.'+t%10}
function message(t){clearTimeout(toast);$('msg').textContent=t;$('msg').hidden=!t;if(t)toast=setTimeout(()=>message(''),5500)}
async function api(path,body,headers={}){
 let res=await fetch('/'+path,body===undefined?{}:{method:'POST',headers:{'X-CoverLab':'1',...headers},body})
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
 if(!loaded)return
 if(on&&(A==null||B==null)){A=0;B=N}
 loop=on;send({loop,a:A,b:B})
 if(loop&&(jump||pos<A||pos>=B))seek(A)
 $('loop').classList.toggle('on',loop)
 $('a').textContent='A  '+(A==null?'--:--':fmt(A))
 $('b').textContent='B  '+(B==null?'--:--':fmt(B))
 $('hint').textContent=A!=null&&B!=null?'选段 '+((B-A)/sec).toFixed(2)+' 秒 · 拖动边界微调':'在波形上拖出练习段落'
 draw()
}
function canvasContext(c){
 let w=c.clientWidth,h=c.clientHeight,r=devicePixelRatio
 if(c.width!==Math.round(w*r)||c.height!==Math.round(h*r)){c.width=Math.round(w*r);c.height=Math.round(h*r)}
 let g=c.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);return [g,w,h]
}
function bars(g,w,h,k,start,len,color,top=0){
 let v=peaks[k];if(!v)return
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
 g.save();g.beginPath();g.rect(0,0,X(pos),h);g.clip();bars(g,w,h-33,mode===1?1:0,left,span,'#9ef0c5',28);g.restore()
 if(A!=null&&B!=null){g.fillStyle=loop?'#6de4a72e':'#ffffff0c';g.fillRect(X(A),23,X(B)-X(A),h-24)}
 for(let [n,label] of [[A,'A'],[B,'B']])if(n!=null){
 let x=X(n);g.fillStyle='#9eebc3';g.fillRect(x,23,2,h-24);let bx=x-(label==='B'?17:0);g.fillRect(bx,23,18,17);g.fillStyle='#143631';g.fillText(label,bx+6,35)}
 g.fillStyle='#ffab76';g.fillRect(X(pos),20,2,h-20);g.fillRect(X(pos)-3,20,8,5)
 $('now').textContent=fmt(pos);$('rail').firstElementChild.style.cssText='width:'+100/zoom+'%;margin-left:'+100*left/N+'%'
}
function minis(){
 document.querySelectorAll('.row canvas').forEach(c=>{let [g,w,h]=canvasContext(c);bars(g,w,h,+c.dataset.k,0,N,colors[c.dataset.k])})
}
function setMode(m){
 if(m&&!ready)return
 mode=m
 document.querySelectorAll('[data-mode]').forEach((b,i)=>{b.disabled=!loaded||(!ready&&i>0);b.classList.toggle('on',m===i)})
 let solo=mix.some(t=>t.s)
 let target=[m===0?1:0,...mix.map((t,i)=>m===1?+(i===0):m===2?+(i!==0):m===3&&!t.m&&(!solo||t.s)?t.v:0)]
 send({target});draw()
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
 let res=await fetch('/'+song.id+'/'+keys[k]+'.wav')
 if(!res.ok)throw Error('音轨读取失败')
 let buf=await ctx.decodeAudioData(await res.arrayBuffer())
 if(id!==token)return
 let l=buf.getChannelData(0),r=buf.getChannelData(1)
 if(k&&l.length!==N)throw Error('音轨长度不一致')
 if(!k)N=l.length
 let v=peaks[k]=new Float32Array(Math.ceil(N/128)),max=.02
 for(let i=0;i<N;i++){let a=Math.max(Math.abs(l[i]),Math.abs(r[i]));if(a>v[i>>7])v[i>>7]=a;if(a>max)max=a}
 for(let i=0;i<v.length;i++)v[i]/=max
 node.port.postMessage({k,pcm:[l,r]},[l.buffer,r.buffer])
}
async function check(id){
 let d=await api(song.id+'/status');if(id!==token)return
 const b=$('split');b.disabled=true
 if(d.status==='ready'){
 b.textContent='载入六轨…'
 for(let k=1;k<7;k++){await pcm(k,id);if(id!==token)return}
 ready=true;mixer();setMode(1);b.textContent='✓ 六轨就绪';$('reset').disabled=false
 }else if(['idle','error'].includes(d.status)){
 b.disabled=false;b.textContent=d.status==='idle'?'提取吉他 · 六轨分离':'分离失败 · 重试'
 if(d.status==='error')message('请查看本曲缓存目录的 analysis.log')
 }else{b.textContent=d.status;timer=setTimeout(()=>check(id),1200)}
}
async function load(d){
 let id=++token;clearTimeout(timer);toggle(false);loaded=ready=false
 if(node){send({dispose:true});node.port.onmessage=null;node.disconnect();node.port.close();node=null}
 if(!ctx){ctx=new AudioContext({sampleRate:sec});await ctx.audioWorklet.addModule('/engine.js')}
 if(id!==token)return
 song=d;localStorage.last=d.id;node=new AudioWorkletNode(ctx,'deck',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});node.connect(ctx.destination)
 node.port.onmessage=({data})=>{if(!play)return;pos=data.pos;if(!data.play)toggle(false);follow();draw()}
 $('empty').hidden=true;$('app').hidden=false;$('title').textContent=d.title
 $('detail').textContent='44.1 kHz　/　立体声　·　BS-RoFormer SW'
 $('tracks').innerHTML='<p>提取吉他后，可独奏、混音或下载六条音轨</p>'
 $('split').disabled=$('reset').disabled=true;$('split').textContent='读取音频…'
 pos=left=0;A=B=null;peaks=[];mix=[];zoom=1;$('z').textContent='1×'
 await pcm(0,id);if(id!==token)return
 loaded=true;$('length').textContent=fmt(N);setMode(0);region(false);$('speed').oninput();message('');await check(id)
}
$('split').onclick=async()=>{let id=token;$('split').disabled=true;await api(song.id+'/split','');if(token===id)check(id)}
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
$('history').onclick=async()=>{
 let list=await api('library');$('list').textContent=list.length?'':'暂无歌曲'
 for(let d of list){let b=document.createElement('button');b.textContent=(d.status==='ready'?'✓  ':'')+d.title+' · '+fmt(d.duration*sec);b.onclick=()=>{$('lib').close();load(d)};$('list').append(b)}
 $('lib').showModal()
}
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
 zoom=clamp(zoom*f,1,64);$('z').textContent=zoom+'×'
 left=clamp(pos-N/zoom/2,0,N-N/zoom);draw()
}
$('plus').onclick=()=>scale(2);$('minus').onclick=()=>scale(.5)
$('rail').onclick=e=>{left=clamp((e.clientX-e.currentTarget.getBoundingClientRect().left)/e.currentTarget.clientWidth*N-N/zoom/2,0,N-N/zoom);draw()}
const sample=e=>Math.round(clamp(left+(e.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth*N/zoom,0,N))
canvas.onpointerdown=e=>{
 if(!loaded)return
 canvas.setPointerCapture(e.pointerId)
 let n=sample(e),near=x=>x!=null&&Math.abs(x-n)<N/zoom/canvas.clientWidth*9
 drag={x:e.clientX,start:B!=null&&near(A)?B:A!=null&&near(B)?A:n,n,old:[A,B]}
}
canvas.onpointermove=e=>{
 if(!drag||Math.abs(e.clientX-drag.x)<3)return
 let n=sample(e);if(Math.abs(n-drag.start)<4410)return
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
 if(!loaded||$('lib').open||e.ctrlKey||e.metaKey||e.altKey)return
 let fn={' ':()=>toggle(),g:()=>setMode(mode===1?0:1),l:()=>$('loop').click(),a:()=>$('a').click(),b:()=>$('b').click(),arrowleft:()=>seek(pos-sec*3),arrowright:()=>seek(pos+sec*3)}[e.key.toLowerCase()]
 if(fn){e.preventDefault();fn()}
}
const library=await api('library')
if(library.length)load(library.find(d=>d.id===localStorage.last)||library[0])


