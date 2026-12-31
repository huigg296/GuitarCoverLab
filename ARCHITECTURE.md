# 运行结构

启动器使用相邻 Stem Separation/Runtime 下的 Python。server.py 在 127.0.0.1 上提供静态页面与同源 API，默认端口 8765，可用 COVERLAB_PORT 覆盖。worker.py 串行调用外部分轨环境，模型根目录可用 COVERLAB_STEMS 指定。具体模型和依赖见 worker.py。

player.js 管理波形、选区与播放，session.js 读写控件。engine.js 在 AudioWorklet 中按 44100 Hz 计数，所有声部共享 WSOLA 偏移。选区用原速采样点表示，结束点不含在内。practice.py 负责 SQLite 快照、优先分析鼓轨的频谱通量与 FFmpeg 导出，Rubber Band 不可用时尝试 atempo。

单用户本地应用。请在一个标签页中编辑同一首歌，最后一次保存生效。整曲解码和导出占用内存，长曲需留足空间。
