"""Desktop host. Web and programmatic operations share the loopback API."""
import os, sys, threading, time, traceback, json, ctypes
from pathlib import Path

TEST='--smoke' in sys.argv
if TEST:
    os.environ['GCL_HOME']=str(Path(os.environ['GCL_HOME'])/'smoke') if 'GCL_HOME' in os.environ else str(Path(os.environ['TEMP'])/'GCL-smoke')
    os.environ['COVERLAB_PORT']='18756'
    os.environ.pop('GCL_DATA',None)
    os.environ['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS']='--autoplay-policy=no-user-gesture-required'
BASE=Path(__file__).resolve().parent
HOME=Path(os.getenv('GCL_HOME',Path(os.environ['LOCALAPPDATA'])/'GuitarCoverLab'))
HOME.mkdir(parents=True,exist_ok=True)
os.chdir(HOME)
if getattr(sys,'frozen',False):
    os.environ['PATH']=str(BASE/'tools')+os.pathsep+os.environ['PATH']
    ctypes.windll.kernel32.SetDllDirectoryW(None)
    # External programs must use their own DLLs, not the bundled Python DLLs.
TITLE='GuitarCoverLab' if not TEST else 'GuitarCoverLab · validation'
class Preferences:
    def device(self,value=None):
        import core
        if value:core.save_settings(device=core.device(value))
        return core.device()

    def locations(self):
        import core
        gpu=core.gpu() or '未检测到 NVIDIA 驱动'
        return f'曲库  {core.DATA}\n分轨  {core.ENV}\nGPU  {gpu}\n切换目录后请重启。无 CUDA 时自动使用 CPU。'

    def choose(self,action):
        import core,webview
        if action not in ('migrate','libraryPath','stemsPath'):return
        picked=webview.windows[0].create_file_dialog(webview.FileDialog.FOLDER)
        if not picked:return
        folder=Path(picked[0]).resolve()
        try:
            if action=='migrate':
                count=core.migrate(folder,core.DATA)
                return f'已复制 {count} 首歌曲，已有歌曲已跳过。重启后生效。'
            if action=='stemsPath':
                if not core.valid_environment(folder):return '请选择含 Runtime 和 Models 的 Stem Separation 目录。'
                core.save_settings(stems=str(folder))
            else:
                if any(folder.iterdir()) and not core.songs(folder):return '请选择空目录或已有曲库。'
                if BASE==folder or BASE in folder.parents:return '请将曲库放到安装目录之外。'
                core.save_settings(library=str(folder))
            return '设置已保存，请重启应用。'
        except Exception as exc:return str(exc)

def main():
    import webview,server,core
    profile=HOME/'profile'
    profile.mkdir(exist_ok=True)
    if TEST:
        import numpy as np,soundfile as sf
        folder=server.DATA/('b'*64)
        folder.mkdir(parents=True,exist_ok=True)
        (folder/'meta.json').write_text(json.dumps(dict(title='Desktop test',duration=30,created=1)))
        for k in ['Original']+server.tracks:
            f=folder/(k+'.wav')
            if not f.exists():sf.write(f,np.zeros((44100*30,2)),44100,subtype='FLOAT')
        (folder/'complete').touch()
    import socket
    class LocalServer(server.ThreadingHTTPServer):
        allow_reuse_address=False
        def server_bind(self):
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
            super().server_bind()
    class Handler(server.Handler):
        def log_message(self,*args):pass
    try:http=LocalServer(('127.0.0.1',server.PORT),Handler)
    except OSError:
        if TEST:raise
        user=ctypes.windll.user32
        user.FindWindowW.restype=ctypes.c_void_p
        for _ in range(30):
            hwnd=user.FindWindowW(None,TITLE)
            if hwnd:
                hwnd=ctypes.c_void_p(hwnd)
                if user.IsIconic(hwnd):user.ShowWindow(hwnd,9)
                user.SetForegroundWindow(hwnd)
                return
            time.sleep(.1)
        raise
    threading.Thread(target=http.serve_forever,daemon=True).start()
    webview.settings['ALLOW_DOWNLOADS']=True
    os.environ.setdefault('WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS','--autoplay-policy=no-user-gesture-required')
    size=core.settings.get('size',[1180,790])
    user=ctypes.windll.user32
    w=min(size[0],user.GetSystemMetrics(0)-40)
    h=min(size[1],user.GetSystemMetrics(1)-70)
    point=core.settings.get('point',[None,None])
    if point[0] is not None and not (0<=point[0]<user.GetSystemMetrics(0)-100 and 0<=point[1]<user.GetSystemMetrics(1)-80):
        point=[None,None]
    window=webview.create_window(TITLE,server.URL,width=w,height=h,x=point[0],y=point[1],
       min_size=(720,540),background_color='#FFFEFA',js_api=Preferences())
    bounds={}
    def resize(width,height):
        if width>=720 and height>=540:bounds['size']=[width,height]
    def move(x,y):
        if x>=0 and y>=0:bounds['point']=[x,y]
    def closing():
        if any(s not in ('error','ready','idle','cancelled') for s in list(core.states.values())):
            ctypes.windll.user32.MessageBoxW(0,'分轨仍在进行，请在完成后退出。',TITLE,64)
            return False
    window.events.resized+=resize
    window.events.moved+=move
    window.events.closing+=closing
    def check():
        from smoke import run
        run(window,HOME,server,folder)
    discovery=HOME/'instance.json'
    discovery.write_text(json.dumps(dict(url=server.URL,pid=os.getpid(),key=server.sessions.token)),encoding='utf8')
    try:
        webview.start(check if TEST else None,gui='edgechromium',private_mode=False,storage_path=str(profile))
    finally:
        discovery.unlink(missing_ok=True)
        http.shutdown()
        http.server_close()
        if bounds:core.save_settings(**bounds)

if __name__=='__main__':
    try:main()
    except Exception:
        (HOME/'error.log').write_text(traceback.format_exc(),encoding='utf8')
        if TEST:raise
        ctypes.windll.user32.MessageBoxW(0,'无法启动，请确认 WebView2 已安装并检查端口和目录。日志见 '+str(HOME/'error.log'),TITLE,16)
