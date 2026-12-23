# Agent Note: 全局独立终端解除与 Agent 及写任务的目录互斥

Status: implemented

## Problem

[初版终端架构](2026-12-04-terminal-workspace.md)将打开的 Shell 保守地视为并发写入方，只要目录存在活动终端即阻止同目录的 Agent 执行、任务队列、文件保存、Git 写操作、任务验收、会话归档，以及 Agent 运行期间新建终端。终端演进为应用级全局底栏面板后，开发者通常会常驻 dev server、日志监听或交互 Shell；这种互斥会频繁锁死日常 Agent 与编辑工作流，且终端本身可 `cd`、外部终端亦可并行修改文件，单靠 Kona 内部阻塞并不能构成文件锁。

## Decision

解除终端与 Agent 执行、任务队列、文件保存、Git 写操作、任务验收、会话归档、账号操作及能力变更之间的目录互斥，使全局终端成为与工作区并行的独立开发工具。

保留两类必要边界：
- 活动终端继续计入[后台管理器](../../../../packages/service/src/manager.ts)的 `activeCount()`，避免后台自动升级强行中断用户正在运行的 Shell；
- [Worktree 清理](../../../../packages/service/src/platform-governance.ts)继续检查活动终端，避免在 Shell 仍位于该目录时直接删除 Worktree 目录。

同时在后台 PTY 与渲染进程间引入实时 IPC 流推送（`terminal:data`），保留 `readTerminal` 断帧恢复与心跳兜底，并在 Zsh 下通过非侵入式 `ZDOTDIR` shim 提供 OSC 7 目录同步与默认提示符增强。

## Alternatives considered

**保留保守互斥并提示用户先关闭终端。** 常驻 dev server 或查看实时日志时无法与 Agent 并行，显著损害全局终端的可用性。

**为终端增加“只读模式 / 可写模式”开关。** 无法在 PTY 层面可靠约束 Shell 进程是否写入磁盘，徒增心智负担。

## Consequences

用户可以在同一工作目录一边保持终端常驻运行，一边自由使用 Agent、保存文件与执行 Git 提交。外部与终端并发修改由文件保存和 Git 自身的 revision 乐观校验兜底；详情见[终端说明](../../../../docs/workspace.md)。
