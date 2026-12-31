function tab(notes){
 const attacks=[...new Set(notes.map(n=>n.ms))]
 return Array.from({length:6},(_,i)=>(i+1)+' |'+attacks.map(t=>{
  const n=notes.find(x=>x.string===i+1&&x.ms===t)
  return (n?String(n.fret)+(n.uncertain?'?':''):'').padStart(4,'-')+'-'
 }).join('')+'|').join('\n')
}
let audio
function preview(row,toggle){
 toggle(false)
 if(audio?.state==='running')audio.close()
 const ctx=audio=new AudioContext()
 ctx.resume()
 const duration=(row.b-row.a)/44100
 row.notes.forEach((n,i)=>{
  const start=ctx.currentTime+.04+n.ms/1000
  const next=row.notes.slice(i+1).find(x=>x.ms>n.ms)
  const len=Math.max(.025,Math.min(.8,(next?next.ms/1000:duration)-n.ms/1000))
  const osc=ctx.createOscillator(),g=ctx.createGain()
  osc.type='triangle';osc.frequency.value=440*2**((n.midi-69)/12)
  g.gain.setValueAtTime(0,start)
  g.gain.linearRampToValueAtTime(.11,start+.008)
  g.gain.exponentialRampToValueAtTime(.0001,start+len)
  osc.connect(g).connect(ctx.destination);osc.start(start);osc.stop(start+len)
 })
}
export function setup({$,api,toggle,tabs,fmt,message,context,select}){
 let timer,rows=[],seq=0,key=''
 const panel=$('assistant'),tasks=[...panel.querySelectorAll('[data-task]')]
 const add=(parent,tag,text)=>{
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el
 }
 function update(force=false){
  if(panel.hidden)return
  const {id,a,b}=context(),k=[id,a,b].join('/')
  if(!force&&k===key)return
  key=k
  $('selection').textContent=b>a&&a!=null?fmt(a)+' – '+fmt(b)+' · '+((b-a)/44100).toFixed(2)+' 秒':'请在波形上选一段'
  const box=$('answers');box.replaceChildren()
  const here=rows.filter(r=>r.a===a&&r.b===b)
  for(const r of here.slice().reverse()){
   const el=add(box,'details','')
   el.open=r===here.at(-1)
   add(el,'summary',r.question+' · '+r.settings)
   add(el,'p',r.description)
   if(r.notes.length){
    add(el,'pre',tab(r.notes))
    add(el,'small','1 弦在上 · 横向按起音排列 · ? 表示存疑 · 合成试听仅供对照音高和起音')
    add(el,'button','▶ 参考试听').onclick=()=>preview(r,toggle)
    add(el,'button','停止').onclick=()=>{if(audio?.state==='running')audio.close();audio=null}
   }
  }
  const others=new Map(rows.filter(r=>!here.includes(r)).map(r=>[r.a+'/'+r.b,r]))
  if(others.size){
   const el=add(box,'details','');add(el,'summary','其他选区的记录 · '+others.size)
   for(const r of others.values())add(el,'button',fmt(r.a)+' – '+fmt(r.b)).onclick=()=>select(r.a,r.b)
  }
 }
 async function refresh(){
  clearTimeout(timer)
  const n=++seq,{id}=context()
  const data=await api(id+'/assistant')
  if(n!==seq||context().id!==id)return
  $('connection').textContent=data.available?'Codex · 已检测到本机客户端':'未找到 Codex'
  $('phase').textContent=data.phase
  $('cancelAI').hidden=!data.busy
  for(const b of [...tasks,$('submitAI')])b.disabled=data.busy||!data.available
  if(data.busy)timer=setTimeout(refresh,1300)
  else{rows=data.rows;update(true)}
 }
 $('ask').onclick=()=>{
  if(!panel.hidden)return tabs(false)
  tabs(false);panel.hidden=false;$('tracks').hidden=$('reset').hidden=true
  $('tabMix').classList.remove('chosen');$('ask').classList.add('on')
  rows=[];update(true);refresh()
 }
 async function send(task){
  const {id,a,b,ready,settings}=context()
  if(!ready)return message('请先完成吉他分离')
  if(a==null||b-a<4410||b-a>882000)return message('请选择 0.1 至 20 秒的片段')
  const question=[task,$('question').value.trim()].filter(Boolean).join(' · ')
  if(!question)return message('请输入问题')
  await api(id+'/assistant',JSON.stringify({a,b,question,settings}))
  $('question').value='';refresh()
 }
 for(const b of tasks)b.onclick=()=>send(b.dataset.task)
 $('submitAI').onclick=()=>send('')
 $('cancelAI').onclick=async()=>{await api(context().id+'/assistant','{"cancel":true}');refresh()}
 return {update}
}
