from contextlib import closing
import sqlite3,json,tempfile,subprocess
import numpy as np
import soundfile as sf

class Conflict(ValueError):
    pass

def transact(folder,value=None,revision=None):
    with closing(sqlite3.connect(folder.parent/'practice.sqlite',timeout=8)) as db, db:
        db.execute('create table if not exists practice(id text primary key, value text)')
        db.execute('create table if not exists revisions(id text primary key, rev integer)')
        if value is not None:db.execute('begin immediate')
        else:db.execute('begin')
        row=db.execute('select rev from revisions where id=?',(folder.name,)).fetchone()
        rev=row[0] if row else 0
        if value is not None:
            if revision is not None and revision!=rev:raise Conflict('练习记录已更新')
            rev+=1
            db.execute('insert or replace into practice values(?,?)',(folder.name,json.dumps(value)))
            db.execute('insert or replace into revisions values(?,?)',(folder.name,rev))
        else:
            row=db.execute('select value from practice where id=?',(folder.name,)).fetchone()
            value=json.loads(row[0]) if row else {}
        return dict(state=value,revision=rev)

def state(folder,value=None):
    return transact(folder,value)['state']

def revision(folder):
    with closing(sqlite3.connect(folder.parent/'practice.sqlite')) as db:
        row=db.execute('select rev from revisions where id=?',(folder.name,)).fetchone()
        return row[0] if row else 0

def read(folder):
    return transact(folder)

def write(folder,value,revision):
    if type(revision)!=int:raise ValueError('需要版本号')
    return transact(folder,value,revision)['revision']

def tempo(folder):
    # Spectral flux at 200 Hz, comb search over subdivision and half-time candidates.
    path=folder/'Drums.wav' if (folder/'complete').exists() else folder/'Original.wav'
    y,s=sf.read(path,dtype='float32')
    x=y[::4].mean(1)
    frames=np.lib.stride_tricks.sliding_window_view(x,512)[::55]
    if len(frames)<500:raise ValueError('请选更长的歌曲')
    parts=[]
    for chunk in range(0,len(frames),2048):
        a=frames[chunk:chunk+2048]
        z=np.log1p(10*abs(np.fft.rfft(a*np.hanning(512))))
        parts.append(np.maximum(0,np.diff(z,axis=0,prepend=z[:1])).sum(1))
    v=np.concatenate(parts)
    if v.max()<.01:raise ValueError('未找到明显节拍')
    v=np.maximum(0,v-np.convolve(v,np.ones(41)/41,'same'))
    rate=s/220
    spec=abs(np.fft.rfft(v,2**max(18,int(np.ceil(np.log2(len(v))))+2)))
    hz=np.linspace(0,rate/2,len(spec))
    bpm=np.arange(68,202,.01)
    def strength(k):return np.interp(bpm*k/60,hz,spec)
    score=strength(1)+.62*strength(2)+.28*strength(.5)+.15*strength(4)
    best=float(bpm[score.argmax()])
    period=60/best
    times=(np.arange(len(v))*220+1024)/s
    phase=np.angle(np.sum(v*np.exp(2j*np.pi*times/period)))/(2*np.pi)%1
    beats=np.round(times/period-phase)
    weights=v*np.exp(-((times/period-phase-beats)/.12)**2)
    strong=int(np.argmax([weights[beats%4==i].sum() for i in range(4)]))
    return dict(bpm=round(best) if abs(best-round(best))<.05 else round(best,2),offset=round((strong+phase)*period,3))

def export(folder,d):
    names=['Original','Guitar','Vocals','Bass','Drums','Piano','Other']
    i,j=int(d['start']),int(d['end'])
    speed=float(d['speed'])
    if not (0<=i<j<=sf.info(folder/'Original.wav').frames and .5<=speed<=1.25):raise ValueError('无效选区')
    mix=np.zeros((j-i,2),dtype=np.float32)
    for key,g in zip(names,d['levels'],strict=True):
        if not 0<=g<=1.2:raise ValueError('音量异常')
        if g:mix+=sf.read(folder/(key+'.wav'),start=i,stop=j,dtype='float32')[0]*g
    ch=d['channel']
    if ch!='Stereo':
        l,r=mix.T
        mix[:]=dict(L=l,R=r,Mid=(l+r)/2,Side=(l-r)/2)[ch][:,None]
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        src=tmp+'/mix.wav'
        sf.write(src,mix,44100,subtype='FLOAT')
        if speed!=1:
            dst=tmp+'/practice.wav'
            for effect in ['rubberband=tempo=','atempo=']:
                if not subprocess.run(['ffmpeg','-loglevel','error','-y','-i',src,'-af',effect+str(speed),'-c:a','pcm_f32le',dst],creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0)).returncode:break
            else:raise ValueError('变速导出失败')
            src=dst
        with open(src,'rb') as f:return f.read()
