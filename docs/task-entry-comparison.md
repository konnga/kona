# 发起任务入口对照

核查日期：2026-12-06。范围为 Antumi 手动新建任务、Orca 快捷新建工作区、ChatGPT 普通对话，以及 Kona 当前任务表单。这是官方文档与固定版本源码走查，没有操作竞品安装版，也没有真人可用性测试；不能据此声称节省多少时间或点击。

## 核查版本与材料

- Antumi：`8814d9fa8d94b60352004b7af370c7761521cd58`。
- Orca：`2e1a1f53842c7d48a81b95d627fbc5359f119f1e`。
- ChatGPT：官方 FAQ 的普通聊天入口说明；不扩展为 Work／Codex 或多 Agent 任务行为。
- Kona：[任务工作区](../src/renderer/src/components/TaskWorkspace.vue)、[角色与模板选择](../src/renderer/src/components/TaskPresetPicker.vue)，以及本机新建任务的桌面／窄屏截图。仓库存在并行修改，以下描述对应本次读取。

## Antumi：创建一项可管理的任务

固定版本的 [NewTaskDialog](https://github.com/flyhero/antumi/blob/8814d9fa8d94b60352004b7af370c7761521cd58/packages/desktop/src/renderer/src/components/NewTaskDialog.tsx) 中，主要内容顺序为：标题输入、可选 Markdown 详情、项目与执行者属性、创建操作。打开后聚焦标题，标题非空才允许提交；项目可以有多个，执行者可以是 Agent 或团队。依赖放在更多选项，图片可以粘贴／拖入，支持连续创建且保留项目与执行者。

手动创建调用 `tasks.create`，成功后选择新任务并关闭弹窗；没有在这个提交函数中调用 `tasks.start`。任务详情通过独立启动操作选择规划、分析或执行，受 Agent 能力和依赖约束，见 [TaskActions](https://github.com/flyhero/antumi/blob/8814d9fa8d94b60352004b7af370c7761521cd58/packages/desktop/src/renderer/src/components/TaskActions.tsx) 和 [RPC 路由](https://github.com/flyhero/antumi/blob/8814d9fa8d94b60352004b7af370c7761521cd58/packages/core/src/rpc-handlers.ts)。

核查路径：打开手动创建 → 输入标题／补充详情 → 核对项目与执行者 → 创建 → 在任务中启动相应模式。

注意：[README 的快速开始](https://github.com/flyhero/antumi/blob/8814d9fa8d94b60352004b7af370c7761521cd58/README.md#三分钟开始) 把建任务与开始执行合并叙述，并提到先规划再批准。它适合说明整体流程，不能替代具体入口源码；此结论只覆盖手动对话框，不概括所有快速入口和自动来源。

可以借鉴：内容输入占主体，项目／执行者是紧凑属性，次要关系按需展开。不能由此推导 Kona 必须增加独立标题必填，或所有 Agent 都具备相同规划权限。

## Orca：先准备工作环境

[官方首次使用流程](https://orca.dev/docs/first-session) 是：添加仓库 → 在仓库旁新建 worktree → 选择默认 Agent 或空终端 → 在新工作区输入要求。工作区名称可留空，默认 Agent 可预选；分支来源用于决定从哪里开始。

固定版本 [NewWorkspaceComposerCard](https://github.com/stablyai/orca/blob/2e1a1f53842c7d48a81b95d627fbc5359f119f1e/src/renderer/src/components/new-workspace/composer/NewWorkspaceComposerCard.tsx) 的顺序为项目／运行位置、名称或任务来源、分支、Agent、高级设置和创建操作。[NameSection](https://github.com/stablyai/orca/blob/2e1a1f53842c7d48a81b95d627fbc5359f119f1e/src/renderer/src/components/new-workspace/composer/NewWorkspaceComposerNameSection.tsx) 把名称／来源标为可选；[AgentSection](https://github.com/stablyai/orca/blob/2e1a1f53842c7d48a81b95d627fbc5359f119f1e/src/renderer/src/components/new-workspace/composer/NewWorkspaceComposerAgentSection.tsx) 提供默认 Agent、Blank Terminal 和 Advanced。

关键边界：[NewWorkspaceComposerModal](https://github.com/stablyai/orca/blob/2e1a1f53842c7d48a81b95d627fbc5359f119f1e/src/renderer/src/components/new-workspace/composer/NewWorkspaceComposerModal.tsx) 的快捷入口显式使用空 `initialPrompt`。创建并启动 Agent 程序不等于已经交代任务目标并开始模型执行。GitHub／Linear／Jira 等来源与其他入口另外处理，不能以此概括它们全部行为。

[工作区文档](https://orca.dev/docs/model/worktrees) 还明确：创建耗时在后台展示进度；用户可切换其他工作区；失败提供重试。项目选择器可以直接添加项目，运行位置缺配置时可以在创建过程中补齐后继续。

可以借鉴：沿用项目上下文和默认执行者、创建中补齐缺失配置、隐藏高级设置、后台创建反馈。不能把名称输入框当成任务目标，也不应让 Kona 的文档／研究任务一律先创建 Git 分支。

## ChatGPT：直接发起对话

[官方普通聊天 FAQ](https://help.openai.com/en/articles/12677804-what-is-chatgpt-faq) 说明打开应用、在消息框输入需要、发送；随时新建聊天。这里只支持“以表达需求为入口”的参考，没有仓库、Agent 选择和任务验收模型的对应证据。

可以借鉴：主输入明确、低频配置不抢占开始位置。具体任务状态、审批和交付仍由 Kona 自己设计。

## Kona 对照基线（2026-12-06）

当时表单顺序是：模板／角色 → 目标与验收要求 → 任务名称 → 计划 → 项目 → Agent → 执行设置。项目来自当前任务筛选或首个项目；Agent 取当前可用列表首项。目标必填，任务名称已经可留空并取目标首行。已有「创建任务」保存待办和「开始执行」创建后发送两条路径；已经提供创建中补齐 Agent 配置并保留目标的入口。

因此，之前把“名称自动建议”列作待开发是不准确的。也没有证据证明两个按钮必须合并、任务和会话必须合并，或只调整字段顺序就能解决所有开始工作的障碍。

## 当时的候选方案

以下为 2026-12-06 根据证据提出的设计推导，当时尚未实施或验证：

1. 以目标输入为主要内容，打开后聚焦。借鉴 ChatGPT 的表达入口和 Antumi 的内容优先，但保留 Kona 的目标语义，不改成 Antumi 的标题必填。
2. 项目和 Agent 放在目标附近，沿用当前项目／合适的既有选择；保留显式切换和未就绪配置入口。借鉴 Orca 的环境选择，但不新增远程主机能力。
3. 模板／角色从顶部常驻表单改为可展开入口。依据是其他已核查入口把主要内容／环境放在前面；具体折叠位置仍是 Kona 的设计判断，不宣称竞品采用相同角色模型。
4. 名称继续自动建议并允许修改；计划保持可选、按需展开。执行位置／独立副本影响写入范围，必须能在开始前看见当前选择，不因精简全部藏入高级设置。
5. 保留「创建任务」和「开始执行」的不同语义。是否将前者改名为「保存待办」只做原型评估，不改变后端实体或自动发送行为。

建议下一步先做同一组数据的表单原型对照：快速交代任务、套用模板、保存待办、Agent 未就绪、窄屏开始。比较首屏是否可看到目标／项目／执行者／执行位置、是否需要重复输入、配置回来草稿是否保留，以及保存是否错误触发执行。通过这轮走查后，再决定产品实现。

2026-12-06 的研究只形成候选方案，没有修改运行代码或启动真实 Agent。

## 2026-12-09 实现

用户提供新建任务截图并要求参考 Antumi 后，Kona 改为内容优先的居中创建弹窗。名称与目标占据主体，底部显示项目、Agent 与执行位置；计划、角色模板和执行设置从更多选项展开。保留目标必填、名称首行建议及创建／执行两条路径，增加放大、连续创建和 ⌘／Ctrl + Enter 保存。窄屏沿用 Buddy UI 底部弹窗，详细行为与验证入口见[任务说明](tasks.md)。这次界面调整没有增加附件、无项目任务或新的 Agent 执行能力。
