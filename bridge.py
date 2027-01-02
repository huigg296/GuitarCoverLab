"""Same-user IPC. Only the live window owns its audio clock."""
import threading
import copy
import uuid
import core
import practice

class Mailbox:
    def __init__(self):
        self.pending={}
        self.guard=threading.Lock()

    def send(self,client,song,action):
        ready=threading.Event()
        msg=dict(client=client,song=song,action=action,id=uuid.uuid4().hex)
        entry=dict(message=msg,event=ready,sent=False)
        with self.guard:
            if client in self.pending:raise ValueError('Player busy')
            self.pending[client]=entry
        try:
            if not ready.wait(7):raise ValueError('Player did not acknowledge. Check status before retrying.')
            result=entry['result']
            if result.get('error'):raise ValueError(result['error'])
            return result
        finally:
            with self.guard:self.pending.pop(client,None)

    def poll(self,client):
        with self.guard:
            entry=self.pending.get(client)
            if entry and not entry['sent']:
                entry['sent']=True
                return entry['message']

    def acknowledge(self,data):
        with self.guard:
            e=self.pending.get(data['client'])
            if e and e['message']['id']==data['id']:
                e['result']=data['result']
                e['event'].set()


def edit_clip(folder,req):
    """CAS even across processes. A clip has exactly the same shape as a UI bookmark."""
    with core.lock:
        current=practice.read(folder)
        if req['revision']!=current['revision']:raise practice.Conflict('Refresh the song revision')
        state=current['state']
        clips=state.setdefault('parts',[])
        op=req['op']
        if op=='create':
            settings=req.get('capture') or state
            item={k:copy.deepcopy(settings[k]) for k in ('mode','mix','controls','offset','hasGrid') if k in settings}
            item.update(id=uuid.uuid4().hex,loop=True,note='',name='')
            item.setdefault('controls',{}).setdefault('speed','100')
            item.setdefault('mode',0)
            item.setdefault('mix',[])
            clips.append(item)
        else:
            item=next((c for c in clips if c['id']==req['id']),None)
            if not item:raise ValueError('Unknown clip id')
        if op=='remove':
            clips.remove(item)
            if state.get('chosenId')==item['id']:state['chosenId']=None
        elif op in ('create','update'):
            for key in ('name','note','A','B'):
                if key in req:item[key]=req[key]
            if not str(item['name']).strip() or len(item['name'])>120 or len(item['note'])>4096:
                raise ValueError('Invalid clip name or note')
            end=core.sf.info(core.track_path(folder.parent,folder.name,'Original')).frames
            if not 0<=item['A']<=item['B']-4410<=end-4410:raise ValueError('Clip must be at least 100ms and inside track')
            if 'speed' in req:item['controls']['speed']=str(req['speed'])
        else:raise ValueError('Unknown edit')
        if len(core.json.dumps(state).encode())>1800000:raise ValueError('Song state too large')
        return dict(clip=item,revision=practice.write(folder,state,current['revision']))

def library_edit(folder,req):
    with core.lock:
        if req['op']=='rename':
            name=req['name'].strip()
            if not name or len(name)>120:raise ValueError('Invalid title')
            meta=folder/'meta.json'
            data=core.json.loads(meta.read_text(encoding='utf8'))
            data['title']=name
            meta.with_suffix('.tmp').write_text(core.json.dumps(data),encoding='utf8')
            meta.with_suffix('.tmp').replace(meta)
            return dict(song=folder.name,title=name)
        if req['op']=='remove':
            if core.info(folder)['status'] not in ('idle','ready','error','cancelled'):raise ValueError('Busy')
            if folder.resolve()!=folder.parent.resolve()/folder.name:raise ValueError('Invalid directory')
            # Move atomically out of the index; preserve a recovery copy of the snapshot.
            saved=practice.read(folder)
            trash=folder.parent/'Removed'
            trash.mkdir(exist_ok=True)
            if trash.resolve().parent!=folder.parent.resolve():raise ValueError('Invalid trash')
            target=trash/(folder.name+'-'+uuid.uuid4().hex)
            (folder/'practice-backup.json').write_text(core.json.dumps(saved),encoding='utf8')
            folder.rename(target)
            return dict(removed=folder.name,recovery=str(target))
        raise ValueError('Unknown operation')
