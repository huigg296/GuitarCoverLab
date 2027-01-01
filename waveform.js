const sec=44100
const green='#116b55', ink='#125b4b', orange='#ed7047'
export function surface(c){
 const w=c.clientWidth,h=c.clientHeight,r=devicePixelRatio
 if(c.width!==Math.round(w*r)||c.height!==Math.round(h*r)){c.width=Math.round(w*r);c.height=Math.round(h*r)}
 const g=c.getContext('2d')
 g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h)
 return [g,w,h]
}
function fill(g,x,y,w,h,c,r=0){
 g.fillStyle=c
 if(!r)return g.fillRect(x,y,w,h)
 g.beginPath();g.roundRect(x,y,w,h,r);g.fill()
}
function line(g,x,y,end,c,width){
 g.beginPath();g.moveTo(x,y);g.lineTo(x,end);g.strokeStyle=c;g.lineWidth=width;g.stroke()
}
function text(g,t,x,y,c){
 g.fillStyle=c;g.textAlign='center';g.font='500 13px Bahnschrift, Consolas, sans-serif'
 g.fillText(t,x,y)
}
export function bars(g,w,h,v,start,len,color,top=0,step=3.5){
 if(!v||!w||h<=0)return
 g.lineCap='round';g.lineWidth=step*.65
 let last=''
 for(let x=step/2;x<w;x+=step){
  const a=Math.max(0,Math.floor((start+len*(x-step/2)/w)/128))
  const b=Math.min(v.length,Math.ceil((start+len*(x+step/2)/w)/128))
  let peak=0
  for(let j=a;j<b;j++)peak=Math.max(peak,v[j])
  const half=Math.max(.65,Math.pow(peak,.78)*h*.48),mid=top+h/2
  const c=typeof color==='string'?color:color(start+len*x/w)
  if(last!==c){
   if(last)g.stroke()
   g.beginPath();last=c;g.strokeStyle=c
  }
  g.moveTo(x,mid-half);g.lineTo(x,mid+half)
 }
 g.stroke()
}
function grid(g,w,y,h,s,X){
 const {left,span,beat,meter,offset,focused,compact}=s
 const beatWidth=w*beat/span
 const step=beatWidth>12?1:meter*Math.max(1,Math.ceil(44/beatWidth/meter))
 const first=Math.floor((left-offset)/beat/step)*step
 const origin=Math.round((left-offset)/(beat*meter))
 for(let i=first;offset+i*beat<left+span;i+=step){
  const t=offset+i*beat,x=X(t),strong=i%meter===0
  if(focused&&strong){
   const width=beatWidth*meter,active=s.pos>=t&&s.pos<t+beat*meter
   fill(g,x,y,width,h,active?'#cde9d8':(i/meter-origin)%2?'#f0f4ea':'#e4efe5')
   const center=x+width*.5
   if(!compact&&center>12&&center<w-12)text(g,i/meter-origin+1,center,y+20,green)
  }
  fill(g,x,strong?y:y+h-8,1,strong?h:8,strong?'#457b6528':'#568e7344')
 }
}
export function paint(canvas,rail,s){
 const {A,B,N,pos,span,left,focused,compact,hasRange,loop,v,parts,fmt}=s
 const [g,w,h]=surface(canvas),X=n=>(n-left)*w/span
 if(w<1||h<1||!N)return
 const y=compact?6:focused?14:48,H=h-y-9
 if(!focused&&!compact){
  const interval=[.1,.2,.5,1,2,3,5,10,15,20,30,60,120,180,300,600].find(t=>t*sec*w/span>98)||900
  for(let i=Math.ceil(left/sec/interval);i*interval*sec<left+span;i++){
   const x=X(i*interval*sec)
   if(x>w-20)break
   text(g,fmt(i*interval*sec).slice(0,interval<1?7:5),Math.max(21,x),17,'#526960')
   fill(g,x,25,1,7,'#c1ccc4')
  }
 }
 if(hasRange)fill(g,X(A),y,X(B)-X(A),H,loop?'#dfefe2':'#eaece4',5)
 if(s.grid)grid(g,w,y,H,s,X)
 const pad=focused&&s.grid&&!compact?22:0
 bars(g,w,H-pad-10,v,left,span,n=>{
  if(hasRange&&(n<A||n>B))return '#b7cabc'
  return n<=pos?ink:'#579b83'
 },y+pad+5)
 if(hasRange){
  const start=Math.max(0,X(A)),end=Math.min(w,X(B))
  if(end>start)fill(g,start,y-2,end-start,4,green,2)
 }
 for(const [n,label] of [[A,'A'],[B,'B']]){
  if(n==null||X(n)<-1||X(n)>w+1)continue
  const x=X(n),cx=Math.max(11,Math.min(w-11,x))
  line(g,x,y,y+H,green,2)
  if(!compact){
   fill(g,cx-11,y-10,22,21,green,5);text(g,label,cx,y+5,'white')
  }
 }
 const p=X(pos)
 line(g,p,y-3,y+H+3,orange,2)
 fill(g,p-4,y-7,8,8,orange,4)
 const [r,W,R]=surface(rail),U=n=>n*W/N
 for(const d of parts)fill(r,U(d.A),3,U(d.B-d.A),R-6,'#e5ece4',3)
 const leftEdge=U(left),width=U(span)
 if(span<N)fill(r,leftEdge,1,width,R-2,'#ddebe0',4)
 bars(r,W,R-10,v,0,N,n=>hasRange&&n>=A&&n<=B?green:'#b8c8bd',5,2.5)
 if(span<N){
  r.beginPath();r.roundRect(leftEdge,1,width,R-2,5);r.strokeStyle=green;r.lineWidth=1;r.stroke()
  for(const u of [leftEdge,leftEdge+width])fill(r,u-2,R/2-6,4,12,green,2)
 }
 line(r,U(pos),4,R-4,orange,1.8)
}
