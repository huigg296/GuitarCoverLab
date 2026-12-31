const assert=require('node:assert/strict')
global.AudioWorkletProcessor=class {constructor(){this.port={postMessage(){}}}}
global.registerProcessor=(_,c)=>global.Deck=c
require('./engine.js')
const tone=Float32Array.from({length:88200},(_,i)=>.4*Math.sin(2*Math.PI*440*i/44100))
function run(ch,opts={}){
 const d=new Deck(),l=new Float32Array(44100),r=new Float32Array(44100)
 d.port.onmessage({data:{k:0,pcm:[tone,tone.map(x=>-x)],target:[1],speed:.65,opts:{ch},play:true,...opts}})
 d.process([],[[l,r]])
 return {l,r,d}
}
const {l,r}=run('R')
assert.deepEqual(l,r)
assert(Math.abs(l.filter((v,i)=>v>0&&l[i-1]<=0).length-440)<=2)
assert(run('Mid').l.every(x=>x===0))
assert(run('Side').l.every((x,i)=>x===-l[i]))
const {d}=run('Stereo',{speed:.5,loop:true,a:0,b:4410,opts:{inc:.1,every:2,goal:.7,gap:0,pre:0}})
assert.equal(d.speed,.7)
// Two loops each at 50% and 60%, then one complete loop at 70%.
assert.equal(d.count,1)
assert(Math.abs(d.at-3822)<2)
console.log('Pitch, channels and loop ramp passed')
