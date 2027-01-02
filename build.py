"""Run with a clean build venv on Windows. Inno Setup 6 is optional for a folder build."""
import io, os, shutil, subprocess, sys
from pathlib import Path
from PIL import Image
import resvg_py

os.chdir(Path(__file__).resolve().parent)
Image.open(io.BytesIO(resvg_py.svg_to_bytes(svg_string=Path('logo.svg').read_text(),width=256,height=256))).save('brand.ico',sizes=[(n,n) for n in (16,24,32,48,64,128,256)])
cmd=[sys.executable,'-m','PyInstaller','-y','--noconsole','--onedir','--noupx','--name','GuitarCoverLab',
     '--icon','brand.ico','--exclude-module','tkinter','--exclude-module','PIL','--hidden-import','webview.platforms.edgechromium']
for name in ('index.html','logo.svg','style.css','audio-cache.js','engine.js','player.js','records.js','waveform.js','session.js','worker.py'):
    cmd+=['--add-data',name+os.pathsep+'.']
subprocess.run(cmd+['desktop.py'],check=True)
# Keep one copy of the Python runtime and shared modules.
subprocess.run([sys.executable,'-m','PyInstaller','-y','--console','--onedir','--noupx',
                '--name','gcl','--icon','brand.ico','gcl.py'],check=True)
dest=Path('dist/GuitarCoverLab')
shutil.copytree('dist/gcl',dest,dirs_exist_ok=True)
shutil.copytree('skills',dest/'skills',dirs_exist_ok=True)
tools=dest/'_internal/tools'
tools.mkdir(exist_ok=True)
for file in ('ffmpeg','ffprobe'):
    src=Path(shutil.which(file))
    shutil.copy2(src,tools)
for name in ('LICENSE','README.txt'):
    srcfile=src.parent.parent/name
    if srcfile.is_file():shutil.copy2(srcfile,tools)
if os.getenv('ISCC'):
    subprocess.run([os.environ['ISCC'],'setup.iss'],check=True)
