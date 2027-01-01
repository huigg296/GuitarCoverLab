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
export function stop(){
 if(audio&&audio.state!=='closed')audio.close()
 audio=null
}
export async function openRecords(id,{$,api,fmt,toggle,select}){
 const rows=await api(id+'/records')
 const box=$('answers')
 box.replaceChildren()
 const add=(parent,tag,text)=>{
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el
 }
 for(const r of rows.slice().reverse()){
  const el=add(box,'details','')
  el.open=r===rows.at(-1)
  add(el,'summary',fmt(r.a)+' – '+fmt(r.b)+' · '+(r.question||'片段记录'))
  add(el,'small',r.settings||'')
  add(el,'p',r.description||'')
  add(el,'button','定位片段').onclick=()=>{$('archive').close();select(r.a,r.b)}
  if(r.notes?.length){
   add(el,'pre',tab(r.notes))
   add(el,'small','1 弦在上 · ? 表示存疑')
   add(el,'button','参考试听').onclick=()=>preview(r,toggle)
   add(el,'button','停止').onclick=stop
  }
 }
 if(!rows.length)box.textContent='暂无记录'
 $('archive').onclose=stop
 $('archiveClose').onclick=()=>$('archive').close()
 $('archive').showModal()
}
