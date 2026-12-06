# Agent Note: 历史分页绑定引用快照，版本比较固定提交对象

Status: implemented

## Problem

用户指定 Git 交互参考 JetBrains。已有文件暂存与提交只能表达当前 HEAD／index／工作目录，还需要查看分支、提交历史和版本比较。分支会移动、文件会改动，读取历史时不能混用当前工作文件或失效的分页位置。

## Decision

[历史后台](../../../../src/service/git-history.ts)通过原生 Git 查询本地／远程分支、upstream、worktree 和提交对象，复用[有界 Git 命令执行器](../../../../src/service/git-command.ts)。所有操作只读，不 checkout、fetch、改 index 或写任务基线；考虑到 Apple Git 2.39 不支持 --no-lazy-fetch，先检查配置并拒绝 partial clone，避免对象读取隐式联网；旧式 grafts 也明确拒绝。

分支查询生成绑定仓库、HEAD、引用、worktree 和 shallow 边界的 revision，历史页以固定分支 tip、搜索／路径过滤和偏移读取，前后重新核验。引用变化拒绝继续翻页，界面保留已选的固定比较并提示刷新。

提交详情通过 cat-file 长度协议解析，不用可能出现在说明中的文本分隔符拆记录；读取精确 SHA-1／SHA-256 commit 对象并关闭 replace refs。保留原始父提交列表，合并提交要求选择明确父节点，浅克隆缺失对象不伪装根提交。

[Buddy UI 面板](../../../../src/renderer/src/components/GitHistoryPanel.vue)提供分支筛选、提交说明查询、文件路径历史和比较起点。比较使用两个具体 commit ID 的树；root 对比空版本，非 root 不接受模糊空基准。仅后台验证过的历史差异路径可以读取 patch；禁用外部 diff、textconv 和重命名推断，保持与现有提交工作区一致的差异方向。

## Alternatives considered

**根据动态分支名翻页与比较。** 分支移动后会重复、漏掉提交或比较了另一版本；先固定 tip，再绑定引用快照。

**用 git log 的文本说明分隔记录。** 提交说明可能包含换行和控制字符；使用只含对象 ID 的 log 列表和 cat-file 的字节长度解析。

**同时实现分支切换或恢复历史文件。** 会引入工作目录写入、未保存编辑和正在运行任务的协调；本次历史审阅以只读完整路径交付，写操作单独实现与验证。

## Consequences

用户能在不影响当前任务内容的情况下检查任一已有分支、合并父节点和历史版本。代价是边界变化会要求重新查询，有界读取会拒绝过大仓库；远程引用仅代表本机缓存。[分支创建与安全切换](2026-12-04-git-branch-operations.md)已作为独立写操作交付，浏览及比较仍只读。[远程与待推送检查](2026-12-05-git-remote-inspection.md)已独立补充配置绑定、地址隐藏和实际配置目标的本机比较，提交对象批量读取继续复用本模块。[单分支推送](2026-12-05-git-push-confirmation.md)使用独立真实目标核验和确认，[GitHub PR 交付](2026-12-05-pull-request-delivery.md)提供独立创建与任务关联。自动跟随重命名、图形 Log、批量／强制推送未实现。行为及验证见[历史说明](../../../../docs/git-history.md)和[验收记录](../../../../docs/verification.md)。
