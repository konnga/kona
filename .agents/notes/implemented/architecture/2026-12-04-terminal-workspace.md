# Agent Note: PTY 由后台持有并与写任务协调

Status: implemented

## Problem

用户希望在 Agent 工作目录运行检查并同时查看文件。一次性 shell 命令不能承载交互、Ctrl+C 和尺寸变化；窗口持有终端会导致重开时丢失运行状态，终端并发写入也会使 Git 和任务验收失去检查依据。

## Decision

[终端管理器](../../../../src/service/terminals.ts)持有 node-pty 的独立监督进程，渲染进程使用 xterm.js 并通过具名 preload 读取有序输出和提交输入。后台 headless xterm 保存有界屏幕，屏幕快照可重连，原始命令不重放。高流量通过 PTY pause／resume 与解析确认控制内存增长。

[监督进程](../../../../src/service/terminal-host.ts)在后台 IPC 丢失时停止 Shell 和常规作业组。终端输入／输出不写入数据库，Shell 自身历史遵循本机配置。窗口关闭保留终端，后台退出不能重建原 Shell，明确显示原实例不存在。Windows 当前禁用，macOS 真实验证，Linux 实现路径尚未验证。

打开的 Shell 统一视为可能写入，其初始仓库／目录与 Agent、Git 写入、任务验收互斥，纳入后台升级的活动计数。此选择不试图解析 Shell 提示符来判定“闲置”；终端可 cd，不能称为目录沙箱或 OS 级文件锁。

node-pty 原生模块和匹配平台的 spawn-helper 以受控构建产物打包，ASAR 中该目录展开。修复预构建 helper 缺少执行位的安装情况；原生库不进入渲染进程，生产包不依赖开发 node_modules。[界面](../../../../src/renderer/src/components/TerminalPanel.vue)沿用 Buddy 控件；文件分屏采用 Buddy SplitView，保留路径偏好与窄屏功能。

## Alternatives considered

**使用 child_process 管道模拟终端。** 没有真实 TTY、作业控制和终端尺寸，采用 PTY。

**原始输出无限落盘并在重连时重放。** 增加敏感内容副本且可能重放终端控制请求，改为有界内存屏幕与有序增量。

**根据提示符判断是否可并行写入。** Shell 与全屏程序行为不统一，后台命令也可能仍在运行；初版保守地要求结束终端后再执行 Kona 写任务。

## Consequences

用户可以在任务目录进行真实交互检查并恢复窗口连接。代价是引入原生模块、平台打包和进程清理边界，长期打开 Shell 会延迟后台升级。刻意脱离进程树的守护进程与跨目录写入不在可靠协调范围。当前验证和限制见[终端说明](../../../../docs/terminal.md)。
