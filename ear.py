import json,base64,sys,io
from pathlib import Path
import soundfile as sf,numpy as np
root=Path(sys.argv[1])
tracks={'mix':'Original','drums':'Drums','bass':'Bass','left':'Guitar','right':'Guitar'}
def spec(name,desc,fields):
 return dict(name=name,description=desc,inputSchema=dict(type='object',properties=fields,required=list(fields),additionalProperties=False),annotations=dict(readOnlyHint=True))
common=dict(track=dict(type='string',enum=list(tracks)),start_ms=dict(type='integer'),end_ms=dict(type='integer'))
tools=[spec('listen','Hear the actual user supplied excerpt as mono WAV. Use clip duration in ms. Half speed lowers pitch one octave.',dict(**common,half_speed=dict(type='boolean'))),spec('inspect_peaks','Spectral measurements for any selection. Returns rows: time in ms, strongest local peaks as continuous MIDI:relative dB (includes harmonics). hop 15..160 ms. window 40..160 ms.',dict(**common,hop_ms=dict(type='integer'),window_ms=dict(type='integer')))]
def call(name,a):
 k=a['track']; x,s=sf.read(root/(tracks[k]+'.wav'))
 y=x[:,int(k=='right')] if k in ['left','right'] else x.mean(axis=1)
 i=max(0,a['start_ms']);j=min(round(len(x)/44.1),a['end_ms']);assert j>i
 if name=='listen':
  y=y[round(i*44.1):round(j*44.1)]
  f=io.BytesIO();sf.write(f,y*.85/max(.001,np.max(abs(y))),22050 if a['half_speed'] else 44100,format='WAV')
  return dict(type='audio',data=base64.b64encode(f.getvalue()).decode(),mimeType='audio/wav')
 assert name=='inspect_peaks'
 w=int(np.clip(a['window_ms'],40,160)*22.05);rows=[]
 for t in range(i,j,max(15,min(160,a['hop_ms']))):
  c=round(t*44.1);b=y[max(0,c-w):c+w];z=abs(np.fft.rfft(b*np.hanning(len(b)),16384))[:1180]
  h=np.flatnonzero((z[1:-1]>z[2:])&(z[1:-1]>z[:-2]))+1;h=h[h>13];h=h[np.argsort(-z[h])[:7]]
  rows.append(str(t)+' '+' '.join('%.1f:%d'%(69+12*np.log2(l*44100/16384/440),round(20*np.log10((z[l]+1e-8)/(z.max()+1e-8)))) for l in h))
 return dict(type='text',text='\n'.join(rows))
for line in sys.stdin:
 r=json.loads(line);m=r.get('method')
 if 'id' not in r:continue
 out={}
 if m=='initialize':out=dict(protocolVersion=r['params']['protocolVersion'],serverInfo=dict(name='earlab',version='1'),capabilities={'tools':{}})
 if m=='tools/list':out={'tools':tools}
 if m=='tools/call':
  a=r['params'];name=a['name']
  try:
   item=call(name,a['arguments']);out=dict(content=[item])
  except Exception as e:out=dict(isError=True,content=[dict(type='text',text=str(e))])
 print(json.dumps(dict(jsonrpc='2.0',id=r['id'],result=out)),flush=True)
