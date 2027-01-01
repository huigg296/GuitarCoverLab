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
const deck=new Deck()
const post=data=>deck.port.onmessage({data})
const render=()=>{
 const x=new Float32Array(44100)
 deck.process([],[[x,new Float32Array(x.length)]])
 return x
}
post({pcm:[tone,tone],k:0,target:[1],balance:{music:.5,level:.5},play:true})
const half=render()
assert(Math.abs(Math.max(...half)-.2)<.001)
deck.count=2
post({balance:{music:0,level:.5}})
assert.equal(deck.count,2)
assert(Math.max(...render().slice(4000))<.0001)
post({seek:0,play:true,opts:{metro:true,period:22050,origin:0,meter:4}})
const clicks=render()
assert(Math.max(...clicks.slice(22050))>.3)
assert(Math.max(...clicks.slice(2000,21000))<.0001)
console.log('Independent backing gain and click passed')

const settings={period:7350,meter:3,div:2,pattern:[2,1,0],bars:1,metro:false,origin:0}
const counted=run('Stereo',{speed:.5,opts:{...settings,level:.5}})
assert.equal(counted.d.at,0)
const amplitude=i=>Math.max(...counted.l.slice(i,i+900))
assert(amplitude(0)>amplitude(14700)&&amplitude(14700)>amplitude(7350))
assert(counted.l.slice(29400).every(x=>x===0))
const music=new Float32Array(128)
counted.d.process([],[[music,new Float32Array(128)]])
assert(music.some(x=>x!==0))
for(const repeatPre of [false,true]){
 const {d}=run('Stereo',{speed:1,loop:true,a:0,b:22050,opts:{...settings,repeatPre,gap:0}})
 assert.equal(d.remaining,repeatPre?3:0)
}
console.log('Count-in, accents, rests, subdivisions and repeat passed')
