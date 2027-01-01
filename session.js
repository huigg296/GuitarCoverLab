export function downloadBlob(data,name){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(data)
 a.download=name
 a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export function button(parent,label,fn){
 const b=document.createElement('button')
 b.textContent=label
 b.onclick=fn
 parent.append(b)
 return b
}
export function entry(parent){
 const el=document.createElement('div')
 el.className='entry'
 parent.append(el)
 return el
}
export const inputs=['channel','speed','bpm','meter','grid','snap','bars','repeatPre','division','pattern','accent','gap','inc','level','music','goal','every']
export function capture(){
 return Object.fromEntries(inputs.map(k=>{
  const e=document.getElementById(k)
  return [k,e.type==='checkbox'?e.checked:e.value]
 }))
}
export function restore(values){
 for(const k of inputs){
  const e=document.getElementById(k)
  if(k in values)e[e.type==='checkbox'?'checked':'value']=values[k]
 }
}
