# Agent Note: 远程与待推送检查绑定配置和本机引用

Status: implemented

## Problem

[历史浏览](2026-12-04-git-history.md)中的 upstream 领先／落后不能直接表示默认推送范围。三角工作流可以从 upstream 获取、向 fork 推送；remote 的获取与推送地址也可能不同。远程跟踪引用只代表本机缓存，地址可能含凭据，不能为查看信息自动连接远端或把列表当作推送许可。

## Decision

[只读后台](../../../../packages/service/src/git/remotes.ts)通过具名 preload 与校验 RPC 提供远程配置和待推送提交范围。这些只读接口只使用本机 Git 配置、引用与提交对象，不运行 fetch、push、ls-remote、remote show 或 dry-run。读取无需 Git 写入准入，可以在 Agent 运行或终端打开时使用，不改变 HEAD、index、工作文件、任务验收、baseCommit 和原生 ID。

获取／推送地址通过原生 remote get-url --all 和 --push --all 读取，包含 insteadOf／pushInsteadOf 的实际展开。结构化 URL 隐藏 userinfo、查询参数与 fragment，scp 地址隐藏账号；自定义 helper、控制字符、超长或无法解析地址隐藏原值。原始配置与地址只参与后台内存计算和快照哈希，不发送到渲染进程，不传播可能含配置值的原始 Git 错误。地址以文本显示，不提供自动打开链接。

推送远程由 Git 的 push:remotename 读取，保留 branch.pushRemote、remote.pushDefault 与获取远程的优先关系。对 simple／current／upstream（含 tracking 别名）的单分支默认规则确定目标；simple 在三角工作流中按当前所选分支名，在同远程中检查唯一同名上游。目标缓存按 fetch 的精确／单通配符映射与负向排除查找，不拼接 origin/分支名。只有唯一普通 refs/remotes 引用和完整本机提交对象时计算范围。

mirror、matching、nothing、显式 remote.push 规则、多 push URL、本机 . 目标、未知模式、缺少或多重 fetch 映射、缺少目标缓存均不猜单一范围；已能确定的推送远程仍显示，但提交数为未知。缺失缓存不等于远端没有分支，不把所有本地历史冒充待推送。浅克隆不报完整关系，partial clone／grafts 沿用原历史模块的拒绝策略，避免按需读取隐式联网。

快照绑定仓库、当前 HEAD／分支、全部已有分支引用、worktree／shallow 边界、完整加载配置与展开地址。分页前后复核，URL 凭据变化即使显示文本相同也使旧快照失效。未提交工作文件不参与这个版本，编辑工作文件不会把已提交范围变成另一页。按目标缓存..所选 tip 读取提交，每页 50 条、最多 10000 条；双方独有提交分别计数，分叉不当作快进。提交详情复用原长度分帧读取，SHA-1／SHA-256 对象和原始说明保留。

[远程面板](../../../../apps/web/src/components/GitHistoryPanel.vue)由工作区「历史」中的「远程」入口打开，原历史组件保持挂载。面板分别显示上游、配置推送目标和本机缓存；选择其他本地分支只读取，不 checkout。可转回固定提交详情，保留已有比较起点。变化后保留已读结果并要求显式刷新；关闭或切换会话丢弃迟到读取结果。页面明确说明未连接远端，窄屏保留地址、分支选择和完整分页能力。

## Alternatives considered

**把 upstream 领先数直接标为待推送。** 推送远程可能不同，改为单独解析目标与缓存范围。

**使用 remote show／ls-remote／push --dry-run 获取真实状态。** 会连接远端、触发认证或辅助程序，超出本切片只读本机信息的范围；留给后续独立连接与推送检查。

**按远程名拼接 refs/remotes/name/branch 或缺失时列全部历史。** fetch 可以自定义前缀、排除目标或有多个映射，缺失缓存也不能证明远端不存在；无法确定时显示未知。

**将普通计数视为推送计划。** 本机缓存可能过期、来自上一份 URL 配置，获取／推送地址也不一定对应同一服务端引用；本页只展示本机比较，不提供执行许可或保证远端最新状态。

## Consequences

用户能检查实际加载的远程配置和所选分支的本机提交范围。切换分支可能改变 includeIf 等配置，本页不模拟 checkout 后的配置；不自动建立上游或拆解复杂 push refspec。[单分支推送](2026-12-05-git-push-confirmation.md)已独立核验真实目标、引用、并发及工作区状态，不能复用这个只读快照作为许可。

上限为 64 个远程、每类 16 个地址、Git 配置 2 MB、每份显示地址 2048 字符、每个目标最多检查 128 条 fetch 规则、输入引用 500 字符；分支／提交读取继续沿用原有界限。原始地址的路径不是通用秘密检测，隐藏结构化凭据不代表可安全公开任意配置或私有仓库信息。新功能未实现 fetch、推送、上游编辑、远程配置编辑和 PR。

真实 Git、带只读命令限制的 Electron 与打包证据分别记录在[验收记录](../../../../docs/readiness.md)，当前用法见[分支与历史说明](../../../../docs/git-workspace.md)。
