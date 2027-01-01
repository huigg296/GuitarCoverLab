// One sample clock and common WSOLA offsets for all stems.
const H=1024
class Deck extends AudioWorkletProcessor {
 constructor(){
  super()
  this.music=1;this.gain=1;this.ch="Stereo";this.count=0;this.wait=0;this.click=0;this.tracks=[]; this.vol=[]; this.target=[];this.speed=1;this.at=0;this.play=false;this.loop=false;this.i=0;this.tick=0
  this.port.onmessage=({data:d})=>{
   if(d.dispose){this.done=true;this.tracks=[];return}
   if(d.pcm){this.tracks[d.k]=d.pcm;this.end=d.pcm[0].length;this.vol[d.k]=0}
   if(d.balance){
    this.level=d.balance.level
    this.music=d.balance.music
    if(!this.play)this.gain=this.music
   }
   if(d.opts){Object.assign(this,d.opts);this.wait=0;this.count=0;this.lastBeat=null}
   if(d.target)this.target=d.target
   if(d.speed)this.speed=d.speed
   if(d.loop!==undefined){if(d.loop!==this.loop)this.count=0;this.loop=d.loop;this.a=d.a;this.b=d.b}
   if(d.seek!==undefined){this.at=d.seek;this.wait=0;this.count=0;this.lastBeat=null;this.i=0;this.prev=undefined}
   if(d.play!==undefined){
    if(d.play&&!this.play&&this.pre&&this.period)this.wait=Math.ceil(this.pre*this.period/this.speed)
    this.play=d.play
   }
  }
 }
 wrap(n){if(!this.loop)return n;let len=this.b-this.a;return n>=this.b||n<this.a?this.a+((n-this.a)%len+len)%len:n}
 align(){
  const x=Math.floor(this.at)
  if(this.prev===undefined)return x
  const ref=(this.tracks[this.target[1] && !this.target[0]?1:0]||this.tracks[0])[0]
  const goal=this.prev+H
  if(this.speed===1&&goal===x)return x
  let score=-Infinity,best=x
  // Normalized correlation around the desired analysis position.
  const check=(l,r,step)=>{
   for(let s=l;s<=r;s+=step){
    let ab=0,bb=1e-10
    for(let j=0;j<H;j+=8){
     let b=ref[this.wrap(s+j)]||0
     ab+=(ref[this.wrap(goal+j)]||0)*b;bb+=b*b
    }
    const v=ab/Math.sqrt(bb)-Math.abs(s-x)*1e-7
    if(v>score){best=s;score=v}
   }
  }
  check(x-480,x+480,6);check(best-5,best+5,1);return best
 }
 tickSound(l,r,j){
  if(this.click>0){
   const n=900-this.click--,v=this.level*Math.exp(-n/220)*Math.sin(n*6.283185*(this.hz||1200)/44100)
   l[j]+=v;r[j]+=v
  }
 }
 process(_,outs){
  if(this.done)return false
  if(!this.play||!this.tracks[0])return true
  const [L,R]=outs[0]
  for(let j=0;j<L.length;j++){
   if(this.wait>0){
    this.wait--
    if(this.pre&&this.wait<this.pre*this.period/this.speed&&Math.floor(this.wait/(this.period/this.speed))!==Math.floor((this.wait+1)/(this.period/this.speed)))this.click=900
    this.tickSound(L,R,j)
    continue
   }
   if(!this.i)this.start=this.align()
   const p=this.wrap(this.start+this.i),q=this.prev===undefined?p:this.wrap(this.prev+H+this.i),u=this.i/H
   const fade=n=>this.loop?Math.min(1,(n-this.a)/96,(this.b-n-1)/96):1
   const up=u*fade(p),down=(1-u)*fade(q)
   for(let k=0;k<this.tracks.length;k++){
    const t=this.tracks[k];if(!t)continue
    let g=this.vol[k]+=((this.target[k]||0)-this.vol[k])*.012
    if(g<.00001)continue
    L[j]+=g*((t[0][p]||0)*up+(t[0][q]||0)*down)
    R[j]+=g*((t[1][p]||0)*up+(t[1][q]||0)*down)
   }
   // Smooth only the backing bus, before adding the click.
   this.gain+=(this.music-this.gain)*.008
   L[j]*=this.gain;R[j]*=this.gain
   let l=L[j],r=R[j]
   if(this.ch!=='Stereo')L[j]=R[j]=this.ch==='L'?l:this.ch==='R'?r:this.ch==='Mid'?(l+r)/2:(l-r)/2
   if(this.metro&&this.period){
    const b=Math.floor((this.at-this.origin)/this.period)
    if(b!==this.lastBeat&&this.at-this.origin-b*this.period<128){
     this.click=900;this.hz=b%this.meter?950:1600
    }
    this.lastBeat=b
   }
   this.tickSound(L,R,j)
   const peak=Math.max(Math.abs(L[j]),Math.abs(R[j]))
   this.limit=Math.min(1,(this.limit??1)+.00006,.985/Math.max(peak,.0001))
   L[j]*=this.limit;R[j]*=this.limit
   if(this.loop&&this.at+this.speed>=this.b){
    this.lastBeat=null
    if(++this.count>=this.every&&this.inc&&this.speed<this.goal){
     this.speed=Math.min(this.goal,this.speed+this.inc)
     this.count=0;this.port.postMessage({rate:this.speed})
    }
    this.wait=Math.ceil(this.gap+this.pre*(this.period||0)/this.speed)||0
   }
   this.at=this.wrap(this.at+this.speed)
   if(++this.i===H){this.prev=this.start;this.i=0}
   if(this.at>=this.end){this.play=false;break}
  }
  if(++this.tick%10===0||!this.play)this.port.postMessage({pos:this.at,play:this.play,count:this.count})
  return true
 }
}
registerProcessor('deck',Deck)
