# Agent Note: Git 继续与中止使用快照确认和原生操作

Status: implemented

## Problem

继续／中止方向于 2026-12-04 的开发计划提出，本切片于 2026-12-05 完成实现取舍与验证。

[三方冲突编辑](2026-12-04-git-conflict-editing.md)只能保存结果和清除文件的未合并阶段，无法完成或中止整个 Git 操作。继续可能创建多个提交并进入下一处冲突；中止可能还原人工编辑及暂存内容。Git 命令退出码不能单独说明 HEAD、index 和 sequencer 已处于什么状态。

## Decision

[后台操作模块](../../../../packages/service/src/git/operations.ts)实现标准 merge、merge 后端的普通 rebase、cherry-pick／revert 及多提交序列的 continue／abort。仅允许仓库根目录会话发起，其他同 worktree 会话仍参与 Agent／PTY／草稿协调。执行前展示当前／原始提交与分支、涉及文件、待处理提交和原生提交说明。

计划在后台绑定会话、动作、仓库／引用／worktree、HEAD、原 index、配置、完整操作元数据、文件内容与身份及已列出的未跟踪文件，五分钟有效，最多保留 16 个。新检查替换同会话旧计划，取消显式撤销，执行只消费一次。继续要求所有文件已标记解决、没有未暂存的已跟踪修改；非 merge 的空提交或 skip 留在原工具。界面阻止同 worktree 的普通文件及冲突脏草稿。

实际运行原生 git merge／rebase／cherry-pick／revert --continue 或 --abort；沿用钩子与签名，用已展示的原生说明退出文本编辑器，不启动交互编辑器。拒绝 apply 后端／git am、autostash、交互／exec／merge 等 todo 指令、批量 update-refs、no-commit 序列、稀疏工作区、特殊索引标记、子模块，以及涉及软硬链接、特殊权限或未跟踪／忽略文件占用的路径。历史读取的 partial clone／grafts 限制继续生效。

完整操作会修改 HEAD、引用、index、工作文件及 sequencer，因此不复用冲突模块的临时 index 事务。持自有 kona-operation.lock 并重验快照，让原生 Git 持有它自己的 index／HEAD／引用锁；不强制 reset、stash 或失败后回滚。Kona 的准入阻止本应用并发写入，无法冻结外部 Git 和钩子的全程行为。

继续和中止执行前均在 KONA_HOME/git-recovery 下写入独立、私有的恢复副本：原 index、split index 的共享文件、操作元数据、受影响工作文件和已列出的未跟踪文件、相关暂存 blob，以及原始／目标引用记录。文件与元数据落盘同步后再重验；副本创建失败不启动 Git。共享 index 的字节、身份与权限进入快照，Git 读取刷新其存活时间戳不使自身计划过期。副本只供手动恢复，不自动回放；不复制整个对象库或所有忽略文件，不替代完整仓库备份，历史仍依赖仓库对象与 reflog。副本不自动删除。

命令结束或失败后重新读取真实状态，核对中止的原始 HEAD／分支；继续核对首个新提交的完整 tree 与审阅 index、父提交及实际分支。分别返回完成、下一处冲突、仍在进行、失败与结果待核对；提交已生效而命令异常也按真实状态说明。记录结果文件，保留操作前副本，不自动重试。后续提交由原生 Git 重放，不声称每个重放结果都等于初始 index。

[Manager](../../../../packages/service/src/manager.ts)在检查／执行期间复用 Git 准入，执行前关闭同 worktree 空闲 Driver，下一次发送重连原生会话。实际返回操作结果后记录任务事件、撤销待验收状态，保留 nativeId、cwd 和任务 baseCommit。组件只展示检查／确认／结果，通过具名 preload 与校验 RPC 调用后台。

## Alternatives considered

**复用暂存模块的原 index.lock 与临时 index。** 完整 rebase／sequencer 同时改变引用和工作目录，临时 index 与真实操作元数据容易分离；采用原生完整命令及事后核验。

**点击继续后直接运行，或把非零退出视为没有改变。** 无法绑定审阅范围，也会误报已创建提交后的下一处冲突；采用一次性检查计划和分状态结果。

**中止前自动 stash，失败自动 reset。** 会引入额外恢复和冲突语义；保存明确的恢复副本，不自动执行新的 Git 恢复操作。

**允许所有 rebase todo 与自动 stash。** exec、交互编辑和隐式恢复扩大当前授权范围，本切片只处理可检查的普通序列。

## Consequences

用户能在 Kona 完成普通冲突后的继续／中止，并查看原生操作实际进度。文件／索引读取上限 32 MB，单 Git 命令输出 8 MB，文件快照和每次恢复副本上限 128 MB；操作元数据最多 100 个文件、每个 1 MB、总计 4 MB，最多 200 个提交、1000 个涉及路径，原生提交说明最多 10000 字符。命令限时 60 秒，超时终止进程组并核对状态，不自动重发。签名交互、复杂序列、恢复副本还原、skip／quit、推送及 PR 不在本决定范围内。

普通文件恢复保留字节和权限记录，不能承诺 ACL／扩展属性或全部外部副作用。用户需手动管理恢复副本；文件读取与外部程序仍有并发边界。真实 Git、Electron 和打包验收分别记录在[验收记录](../../../../docs/readiness.md)，当前使用说明见[Git 工作区](../../../../docs/git-workspace.md)。
