# 架构原则与运行结构

## 已确定的方向

[产品原则](PRODUCT.md)适用于 GUI、CLI 和今后的集成。人用图形界面，外部 Agent 或脚本用 CLI，两者共享一套本地音乐能力。交流、会话记忆、模型选择和研究策略归外部 Agent。CLI 可独立使用，不依赖特定模型、聊天客户端或桌面窗口技术。

- 优先开放已有用户能力，允许程序额外批量取材、精确定位和组合操作。提供可发现的帮助、结构化结果和明确错误。Skill 说明使用方法与副作用，避免规定分析流程。
- 将曲库、声部、选区、循环、标记和成果作为音乐对象。命令面向这些对象，禁止依赖 DOM、模拟鼠标、窗口私有桥或直接改写数据库。传输协议和安装位置可以演进。
- 分清持久项目、实时播放会话与独立只读取材。读取实时状态必须可辨认目标歌曲和会话。无播放器时不能拿旧快照冒充当前选区。写入须防止覆盖用户刚做的修改。
- 操作限于用户授权的本机音乐资源。区分读取、修改监听、持久写入和删除。开放研究方法不等于授予任意系统权限。

## 协作边界

CLI 与 GUI 使用同一份片段、备注、设置和播放逻辑。接口传递素材和操作，不给智能体安排分析流程，不按创建者区分对象。命令返回音频路径只能证明素材可取，不能证明模型听到了音频。

## v0.6.0 运行结构

- desktop.py 使用 pywebview 和 Edge Chromium，窗口持有本机服务生命周期。桌面桥只负责选择目录、复制旧库和显示配置。Web 与外部程序使用同一个 HTTP 服务。实时播放、变速和混音仍在 AudioWorklet。坐标是原速 44100 Hz 采样点，右端不含。
- core.py 管理曲库、原曲和声部路径、分轨任务、迁移、会话和新增片段。practice.py 提供 SQLite 事务和版本比较、BPM 与 WAV 导出。无播放窗口时可直接在受信任的本地进程中调用 core.songs、track_path、append_clip 等。同一歌曲的分轨由 Windows 文件锁互斥。
- player.js 每约 450 ms 报告活跃会话，5 秒过期，最小化后节流可能导致暂时过期。约 1.8 秒写入变化快照。离线快照不能代表实时状态。SQLite 版本不匹配拒绝覆盖。外部新增片段经心跳合并，如果已有片段被另一窗口改写则暂停自动保存并提示重新载入。保持一首歌一个编辑窗口。
- 仅绑定 127.0.0.1，默认端口 18750。不要暴露到公网。GCL_HOME 下的 instance.json 提供 url、pid 和临时 key。它属于本地私有数据，禁止提交或分享。调用方先验证存活状态，不能靠文件存在判断进程。GET /v1/sessions 需要 X-GCL-Key，POST /v1/clips 还需 X-GuitarCoverLab 值为 1，传 song、revision、a、b、name。过期版本返回 409。新集成使用 gcl 命令，内部 HTTP 路由可变。旧网页 API 仍假设单机可信用户。
- 设置、WebView2 存储和默认曲库位于用户本地数据目录，覆盖变量 GCL_HOME、GCL_DATA、COVERLAB_PORT、COVERLAB_STEMS。开发和稳定版不要共用曲库。records.js 仅展示本地历史成果，保留 assistant.json 原格式。
- 分轨通过独立 Python 子进程调用 worker.py。安装版与旧版分开管理，分轨环境由用户指定。只选择可信运行库。应用不下载模型或管理第三方账号。

## 外部操作

gcl.py 从同一用户的实例描述中找活动窗口。/v1/info 提供会话和曲库，/v1/control 经 bridge.Mailbox 向指定窗口投递命令，播放器校验歌曲和忙碌状态，操作后返回状态。超时不代表命令没有执行，先重读，避免重复写入。/v1/write 处理收藏、曲库和任务操作。离线时直接调用同一组 Python 函数。对自动编辑先读 clips list，再传 --revision 做乐观并发控制。

程序输出 UTF-8 JSON。成功时读取 data，失败时读取 error。退出码 2 表示错误，3 表示版本冲突。--help 为文本，--pipe 成功时仅写二进制 WAV。外部调用方应检查任务的 status，发起或查询成功不保证分轨完成。

## Windows x64 构建与验证

1. 准备 Python 3.12、WebView2、PATH 上的 ffmpeg 和 ffprobe。新建虚拟环境后安装 requirements-build.txt。开发运行 python desktop.py，或 python server.py 在浏览器调试。
2. 运行 node test_engine.js、python test_practice.py、python test_core.py、python test_ui.py、python test_cache.py 和 python test_cli.py。浏览器回归用 Chrome 和临时数据。python desktop.py --smoke 通过 WebView2 操作静音测试库，检查 probe.json 的 passed。需要验证 GPU 时额外设置 GCL_TEST_GPU=yes 和 COVERLAB_STEMS。
3. 执行 python build.py。使用 PyInstaller 目录模式。设置 ISCC 为 Inno Setup 6 编译器完整路径后还会在 dist 生成安装包。安装版可使用 --smoke 在隔离环境中自检。请勿提交二进制、用户数据、运行日志或模型。
4. 目前提供本机测试构建。公开分发前需处理签名、第三方依赖许可与源码提供义务，尤其是所选 FFmpeg 构建。模型及 CUDA 依赖不随包分发。
