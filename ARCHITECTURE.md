# 运行结构

启动器使用相邻 Stem Separation/Runtime 下的 Python。server.py 在 127.0.0.1 上提供静态页面与同源 API，默认端口 8765，可用 COVERLAB_PORT 覆盖。worker.py 串行调用外部分轨环境，模型根目录可用 COVERLAB_STEMS 指定。具体模型和依赖见 worker.py。

player.js 管理视图、选区与播放，waveform.js 绘制双层波形与小节网格，session.js 读写控件。engine.js 在 AudioWorklet 中按 44100 Hz 计数，所有声部共享 WSOLA 偏移。选区用原速采样点表示，结束点不含在内。practice.py 负责 SQLite 快照、优先分析鼓轨的频谱通量与 FFmpeg 导出，Rubber Band 不可用时尝试 atempo。

单用户本地应用。请在一个标签页中编辑同一首歌，最后一次保存生效。整曲解码和导出占用内存，长曲需留足空间。

ai.js 负责片段历史与试听。jobs.py 一次只运行一个任务，按采样点范围关联问答，结果原子写入。assistant_ai.py 每轮启动临时只读会话，ear.py 提供选区试听和频谱测量。临时目录只存选区。只读模式并非系统级隔离，请使用可信的本地 Codex 配置。
test_ui.py 和 test_cache.py 在 Windows Chrome 临时配置中测试练习流程和缓存，使用合成音频，无需联网分析。test_flow.py 通过临时曲库执行两轮真实请求，会使用账号额度，需手动运行。
