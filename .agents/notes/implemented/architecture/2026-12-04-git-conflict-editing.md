# Agent Note: 冲突结果保存与索引解决分开执行

Status: implemented

## Problem

原[暂存工作区](2026-12-04-git-staging-workspace.md)在冲突和 Git 序列操作中禁用普通写入，用户只能转到外部工具。三方编辑需要读取真实未合并索引，避免混淆 rebase 两侧来源，也不能把写好工作文件当作整个 merge／rebase 已完成。

## Decision

[后台冲突模块](../../../../src/service/git-conflicts.ts)读取原 index 的第 1／2／3 阶段及其精确 blob。共同祖先按需展开，两侧标签由实际操作决定；rebase 的第 2 阶段是变基目标与已重放提交，第 3 阶段是正在重放的提交。没有阶段的 add/add、modify/delete 明确显示缺失，不凭 HEAD 或分支名称重建版本。

[冲突面板](../../../../src/renderer/src/components/GitConflictPanel.vue)复用 Buddy UI 与 CodeMirror，提供全文采用、完整标记块的左侧／右侧／双方选择和自由编辑。支持 diff3／zdiff3、自定义 conflict-marker-size；不完整标记仍阻止解决。两侧在窄屏纵向排列，编辑和解决能力保留。

「保存结果」只调用已有带版本核验的文件保存，持原 index.lock 但不发布 index；「标记已解决」重新读取磁盘，拒绝未清除标记，在临时 index 中运行原生 git add，或在文件已经外部删除时显式清除该路径。过滤后的 blob 也检查冲突标记，原文件与其他暂存内容保留。成功只清除选定路径的未合并阶段，不自动继续／中止 Git 操作，也不提交。

冲突版本绑定工作副本快照、文件保存版本、阶段 blob、HEAD／分支及 merge／rebase／sequencer 元数据。写入前后重验；同字节文件替换和仅元数据变化也拒绝旧版本。显式刷新重新读取冲突版本，不只依赖普通 Git revision 改变。

[内存草稿](../../../../src/renderer/src/file-drafts.ts)按会话和路径保留，最多 16 个脏冲突草稿；文件／会话／面板切换及过期拒绝不销毁。外部变化后比较磁盘并显式更新基准，放弃需确认。正文不进入 localStorage／数据库；正常窗口关闭沿用脏文件保护。其他普通编辑器或冲突面板的同文件脏草稿阻止冲突写入。

Manager 复用 Git 写操作的 Agent／PTY／文件保存／升级准入，冲突写入使同 worktree 的待验收任务回到进行中，保留任务基线与原生会话。失败可能已保存工作文件，因此已进入冲突写入的失败也保守撤销旧验收。普通暂存、提交和验收仍要求先完成或中止 Git 操作；标准流程已有独立的[检查与确认入口](2026-12-04-git-operation-control.md)。

## Alternatives considered

**固定 Yours／Theirs 为当前与外来分支。** rebase 的索引含义不同，改用实际操作与阶段来源标签。

**保存后自动 git add 并 continue。** 隐藏了暂存内容与操作边界；采用独立的保存和解决动作，整个操作由单独的检查与确认流程控制。

**从分支 tip 读取两侧、编辑界面直接写 index。** 分支 tip 不一定是当前冲突阶段，也无法保护外部写入；读取原 index 阶段，通过具名 preload 与后台版本核验写入。

**外部变化后自动覆盖或丢弃草稿。** 会丢失磁盘或人工编辑，改为保留两份内容并显式更新基准。

## Consequences

用户能在 Kona 检查并手动解决普通 UTF-8 文件冲突。阶段／工作文本限制 1 MB；二进制、软硬链接、不同阶段权限、子模块和路径结构冲突保留检查但拒绝写入。文件缺失时只能标记已有删除，不能由此入口新建文件。保存继承原编辑器对权限、混合换行、ACL／扩展属性与外部并发的边界；内存草稿在异常强杀时仍可能丢失。

Git 属性及 clean 过滤沿用原生 add 语义，过滤器的工作目录副作用不会自动回滚；未引用 blob 交给 Git 后续回收。[继续／中止控制](2026-12-04-git-operation-control.md)已独立实现，保存／标记解决不会自动调用它。stash、推送和 PR 未在此决定中实现。真实 Git、Electron 和打包验证分别记录在[验收记录](../../../../docs/verification.md)，操作和完整限制见[Git 工作区](../../../../docs/git-workspace.md)。
