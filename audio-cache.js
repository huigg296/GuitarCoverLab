// Audio is disposable. Metadata and bytes change in the same transaction.
const LIMIT=2*1024**3
let opening, generation=0
function open(){
 if(!opening)opening=new Promise((resolve,reject)=>{
  const req=indexedDB.open('GuitarCoverLab-audio',1)
  req.onupgradeneeded=()=>{
   req.result.createObjectStore('meta',{keyPath:'key'})
   req.result.createObjectStore('wav')
  }
  req.onsuccess=()=>{
   const db=req.result
   db.onversionchange=()=>{db.close();opening=null}
   db.onclose=()=>{opening=null}
   resolve(db)
  }
  req.onerror=()=>reject(req.error)
 })
 return opening
}
async function transact(fn){
 const db=await open()
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(['meta','wav'],'readwrite')
  const meta=tx.objectStore('meta'),wav=tx.objectStore('wav')
  let result
  tx.oncomplete=()=>resolve(result)
  tx.onabort=()=>reject(tx.error)
  fn(meta,wav,value=>{result=value})
 })
}
function read(key,version){
 return transact((meta,wav,done)=>{
  meta.get(key).onsuccess=({target:{result:r}})=>{
   if(!r||r.version!==version)return
   wav.get(key).onsuccess=({target})=>done(target.result)
   meta.put({...r,used:Date.now()})
  }
 })
}
function maintain(remove,entry,blob){
 return transact((meta,wav,done)=>{
  meta.getAll().onsuccess=({target})=>{
   let size=entry?.size||0
   for(const r of target.result.sort((a,b)=>b.used-a.used)){
    if(remove(r)||size+r.size>LIMIT){
     meta.delete(r.key);wav.delete(r.key)
    }else size+=r.size
   }
   if(entry){meta.put(entry);wav.put(blob,entry.key)}
   done(size)
  }
 })
}
export function clearAudio(id){
 generation++
 return maintain(r=>!id||r.id===id)
}
export function reconcile(songs){
 const ids=new Map(songs.map(s=>[s.id,s]))
 return maintain(r=>ids.get(r.id)?.versions?.[r.name]!==r.version)
}
export async function audioBuffer(ctx,song,name,signal){
 const key=song.id+'/'+name,version=song.versions?.[name],epoch=generation
 if(version){
  try{
   const hit=await read(key,version)
   if(hit&&!signal.aborted)return await ctx.decodeAudioData(await hit.arrayBuffer())
  }catch{/* Storage unavailable or unreadable. Fetch a clean copy. */}
 }
 const res=await fetch('/'+key+'.wav',{signal})
 if(!res.ok)throw Error('音轨读取失败')
 const data=await res.arrayBuffer()
 signal.throwIfAborted()
 const blob=version?new Blob([data],{type:'audio/wav'}):null
 const decoded=await ctx.decodeAudioData(data)
 if(blob&&blob.size<=LIMIT&&!signal.aborted&&epoch===generation){
  const entry={key,id:song.id,name,version,size:blob.size,used:Date.now()}
  maintain(r=>r.key===key,entry,blob).catch(()=>{})
 }
 return decoded
}
