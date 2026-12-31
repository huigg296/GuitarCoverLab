import unittest, tempfile, io
from pathlib import Path
import numpy as np
import soundfile as sf
import practice

class Practice(unittest.TestCase):
    def test_audio(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'song'
            p.mkdir()
            y=np.zeros((44100*12,2))
            for i in range(0,len(y),22050):
                y[i:i+800,1]=np.sin(np.arange(800)*.3)*.4
            sf.write(p/'Original.wav',y,44100)
            self.assertAlmostEqual(practice.tempo(p)['bpm'],120,delta=.2)
            args=dict(start=0,end=44100,levels=[1]+[0]*6,channel='R',speed=1)
            z,s=sf.read(io.BytesIO(practice.export(p,args)))
            self.assertEqual(s,44100)
            np.testing.assert_allclose(z[:,0],y[:44100,1],atol=.00004)
            np.testing.assert_array_equal(z[:,0],z[:,1])
            with self.assertRaises(ValueError):
                practice.export(p,dict(args,start=-1))
            practice.state(p,dict(parts=[args]))
            self.assertEqual(practice.state(p)['parts'],[args])
            self.assertEqual(practice.state(p.parent/'other'),{})

if __name__=='__main__':
    unittest.main()
