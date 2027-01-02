import sys,hashlib,os
from pathlib import Path
import torch,numpy as np,soundfile as sf,yaml
from bs_roformer.inference import SafeLoaderWithTuple,ConfigDict
from bs_roformer.utils import get_model_from_config,demix_track
p,env=map(Path,sys.argv[1:])
base=env/'Models'/'BS-Rofo-SW-Fixed'
weights=base.with_suffix('.ckpt')
with weights.open('rb') as f:
    if hashlib.file_digest(f,'sha256').hexdigest()!='24e7d35ee9c64415673d3fd33e06a67cac2c103c5df6267ba1576459c775916e':raise ValueError('checksum')
config=ConfigDict(yaml.load(base.with_suffix('.yaml').read_text(encoding='utf8'),Loader=SafeLoaderWithTuple))
choice=os.getenv('GCL_DEVICE','auto')
if choice not in ('auto','cpu','cuda'):raise ValueError('Invalid device')
if choice=='auto':choice='cuda' if torch.cuda.is_available() else 'cpu'
if choice=='cuda' and not torch.cuda.is_available():raise RuntimeError('CUDA unavailable. Select CPU or auto.')
device=torch.device(choice)
if choice=='cpu':torch.set_num_threads(max(1,min(6,(os.cpu_count() or 2)-1)))
print('Device:',choice,flush=True)
model=get_model_from_config('bs_roformer',config)
model.load_state_dict(torch.load(weights,map_location='cpu',weights_only=True))
model.eval().to(device)
x,sr=sf.read(p/'Original.wav',dtype='float32')
mix=torch.from_numpy(x.T.copy())
with torch.inference_mode():
    tracks,_=demix_track(config,model,mix,device)
if set(tracks)!=set('bass drums guitar vocals other piano'.split()):raise ValueError('track count')
for name,y in tracks.items():
    if y.shape!=tuple(mix.shape) or not np.isfinite(y).all():raise ValueError('output')
    sf.write(p/(name.title()+'.wav'),y.T,sr,subtype='FLOAT')
if choice=='cuda':print('peak MiB',torch.cuda.max_memory_allocated()/2**20)
