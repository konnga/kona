# Agent Note: 右下角端口管理与多 Worktree 快速启动联动内置终端

Status: implemented

## Problem

多 Agent 并行使用 Git Worktree 开发时，代码目录虽已隔离，但人工运行和验收仍需用户手工切换目录、查找启动脚本、排查端口占用。此外，Kona 自动创建的独立 Worktree 目录位于 `<home>/worktrees/<12位随机串>`，底部全局终端原本直接截取末尾目录名作标签，多开终端时难以分辨对应任务，下拉菜单也仅列出项目根目录而未包含活跃 Worktree。

## Decision

在[底部状态栏](../../../../apps/web/src/components/AgentStatusBar.vue)的 `Git` 与 `终端` 之间增加[端口与快速启动弹窗](../../../../apps/web/src/components/PortManagerPopover.vue)，由独立后台[端口服务](../../../../packages/service/src/ports.ts)提供跨平台监听端口归属、脚本发现、冲突接管与空闲 `PORT` 分配，并复用[全局内置终端](../../../../apps/web/src/components/GlobalTerminalDock.vue)承载实际启动进程。

- **跨平台端口采样与归属识别**：[终端管理器](../../../../packages/service/src/terminals.ts)记录每个活跃 PTY 宿主的 `ptyPid`。`PortService` 在 macOS 使用 `lsof -nP -iTCP -sTCP:LISTEN` 配合 `ps` 与批量 `cwd` 查询，Linux 优先使用 `ss -ltnp` 与 `/proc`，Windows 使用 `netstat -ano` 与 `Win32_Process`。先按 `ppid` 祖先链精确归属到内置终端与会话，再按最长路径前缀匹配已注册项目与 Worktree 拓扑缓存；默认视图仅展示项目与终端关联端口，可切换查看本机全部非系统监听端口。仅在无法读取进程工作目录时，才按命令行中的绝对路径参数匹配目录边界，避免同名前缀的相邻仓库被误认。后台通过 Vite 父进程和 workerd 的 loopback 地址关联内部监听，Node.js 调试端口要求显式参数和唯一服务入口。保留完整监听用于端口分配，折叠的端口不单独计数或参与接管。
- **进程终止安全边界**：始终排除 Kona 后台自身与宿主 PID；终止前二次核验目标 `(port, pid)` 仍处于监听态。若服务运行在内置终端 Shell 下游且拥有独立进程组（`pgid !== ptyPid`），仅向该作业进程组发送 `SIGTERM`（超时未释放补发 `SIGKILL`），保留交互式 Shell 标签继续可用。
- **快速启动与冲突一键接管**：自动读取目标目录 `package.json` 的常用运行脚本（按 lockfile 识别 `pnpm`、`yarn`、`bun`、`npm`），合并持久化在[平台设置](../../../../packages/shared/src/platform-governance.ts)中的项目自定义启动命令。当同项目其他 Worktree 占用端口时提供一键「接管」（先释放旧 Worktree 端口再启动当前 Worktree），并支持勾选按当前终端 Shell 语法注入空闲 `PORT` 并行多开。无活跃会话的外部 Git Worktree 通过确定性短标识 `worktree:<projectId>:<hash>`（见[工作区标识](../../../../packages/shared/src/workspace.ts)）经后台核对 `git worktree list` 后安全打开终端。
- **全局终端 Worktree 语义化命名与直达**：[终端标签标题计算](../../../../apps/web/src/workspace-terminals.ts)对 Kona 自动生成的 `<前缀>/<12位目录哈希>` 分支优先展示会话标题，对自定义语义分支展示分支名；终端标签旁下拉菜单新增活跃 Worktree 分组，并支持从端口弹窗一键定位对应终端或复用空闲终端执行启动命令。

## Alternatives considered

**将快速启动作为隐藏的后台子进程管理，不进入内置终端。** 开发服务通常包含彩色编译输出、热更新提示与交互输入，另建一套日志缓冲和进程托管会与全局 PTY 终端重复且割裂体验；改为直接复用或新建目标 Worktree 的内置终端标签。

**启动新 Worktree 时无条件强杀同项目其他端口，或无条件改写 `PORT`。** 固定回调白名单（如 OAuth `localhost:3000`）不能随意改端口，而左右同屏对比又需要并行保留两个端口；因此默认原样启动，并在界面同时提供显式「接管端口」与可选「自动分配端口」。

**在 Worktree ID 中直接拼接完整文件系统绝对路径。** 长路径易超出 RPC 短标识限制且增加任意路径注入面；采用纯 JS 确定性摘要并在后台与 `git worktree list` 交叉核验。

## Consequences

用户无需记忆随机 Worktree 路径或手动排查端口占用，即可在右下角集中查看各 Worktree 活跃端口、一键接管或并行启动本地服务、跳转内置/系统浏览器预览并定位对应语义化终端标签。

窗口隐藏时自动暂停状态栏端口轮询，弹窗收起时使用低频采样与拓扑缓存控制子进程开销。macOS 已完成真实子进程、Git Worktree 与桌面界面验证；Linux 与 Windows 的系统命令解析已由单元测试覆盖，仍待对应原生桌面环境实测。详情见[工作区文档](../../../../docs/zh-CN/workspace.md)。
