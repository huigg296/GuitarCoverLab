// Render an hour offline in 128-frame blocks. This checks clock drift, not wall-time device stability.
const assert=require('node:assert/strict')
global.AudioWorkletProcessor=class {constructor(){this.port={postMessage(){}}}}
global.registerProcessor=(_,c)=>global.Deck=c
require('./engine.js')
const d=new Deck()
const pcm=Float32Array.from({length:44100*4},(_,i)=>.1*Math.sin(i*.05))
const opts={meter:4,period:22050,origin:0,metro:true,level:.35,gap:0,inc:0}
d.port.onmessage({data:{pcm:[pcm,pcm],k:0,opts,target:[1],loop:true,a:0,b:pcm.length,speed:.65,play:true}})
const frames=44100*3600
const out=[[new Float32Array(128),new Float32Array(128)]]
for(let i=0;i<frames;i+=128){
 if(frames-i<128)out[0]=out[0].map(x=>x.subarray(0,frames-i))
 for(const x of out[0])x.fill(0)
 assert(d.process([],out))
 if(i%44100===0)assert(out[0][0].every(Number.isFinite))
}
console.log(d.count,d.at,d.count*pcm.length+d.at-frames*.65)
assert(Math.abs(d.count*pcm.length+d.at-frames*.65)<1)
console.log('1 hour of looped audio, 65%, clock error under one sample')
