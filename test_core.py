"""Only temporary data. Validate old libraries, offline writes and stale GUI state."""
import json,sqlite3,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from contextlib import closing
import soundfile as sf
import numpy as np
import core,practice

class Tests(unittest.TestCase):
    def test_collaboration(self):
        with tempfile.TemporaryDirectory() as tmp:
            old=Path(tmp)/'旧版'
            library=Path(tmp)/'Library'
            library.mkdir()
            key='d'*64
            p=old/key
            p.mkdir(parents=True)
            sf.write(p/'Original.wav',np.zeros((44100,2)),44100)
            (p/'meta.json').write_text('{"title":"test","created":1}')
            (p/'assistant.json').write_text('[{"description":"test"}]')
            with closing(sqlite3.connect(old/'practice.sqlite')) as db,db:
                db.execute('create table practice(id text primary key,value text)')
                db.execute('insert into practice values(?,?)',(key,'{"pos":365}'))
            self.assertEqual(core.migrate(old,library),1)
            self.assertEqual(core.migrate(old,library),0)
            self.assertEqual(core.records(library/key)[0]['description'],'test')
            version=practice.read(library/key)
            self.assertEqual(version['state']['pos'],365)
            req=dict(song=key,revision=version['revision'],a=0,b=44100,name='First')
            written=core.append_clip(library,req)
            with self.assertRaises(practice.Conflict):
                practice.write(library/key,{},req['revision'])
            with self.assertRaises(practice.Conflict):
                core.append_clip(library,req)
            live=core.Sessions()
            self.assertEqual(live.active(),[])
            changes=live.report(library,dict(song=key,client='abc',revision=req['revision']))
            self.assertEqual(changes['parts'],[written['item']])
            with patch('core.time.monotonic',return_value=10**12):
                self.assertEqual(live.active(),[])
            with self.assertRaises(ValueError):
                core.track_path(library,key,'../Original')
            self.assertEqual(json.loads((old/key/'assistant.json').read_text())[0]['description'],'test')

if __name__=='__main__':unittest.main()
