# Agent Note: Codex 原生会话按轮次与类型保留信息

Status: implemented

## Problem

此前逐点补图片和同步后，统一会话仍丢失多类信息：没有使用完成轮次的耗时与最终回复阶段；commandActions 被忽略导致整段 Shell 占据标题；空 aggregatedOutput 被转为字符串 null；网页搜索等类型退化为通用占位；延迟输出、执行时 diff、计划和子 Agent 信息缺少展示。

本次对用户指定的「继续审查当前代码改动」进行只读对照。Codex chat 连接器、安装的 Codex 0.172.0 app-server 及其生成类型是数据依据，用户提供的桌面截图是视觉依据。电脑工具明确禁止读取 Codex 自身窗口，因此没有声称完成所有桌面界面的逐像素对照。首次抓取共有 411 条原生事件、8 类实际出现的类型，以及 8 个已完成轮次。

## Decision

[Codex 展示适配](../../../../src/service/agents/codex-presentation.ts)由历史与实时驱动复用，保留 nativeType、消息 phase、条目时间、结构化动作、来源、记录差异与类型特有字段；[共享结构](../../../../src/shared/conversation-details.ts)与 ChatItem 只携带应用需要的信息。

| 原生信息 | 当前呈现与边界 |
| --- | --- |
| userMessage／agentMessage | 保留用户文本、图片和 Markdown；最终回复 phase 与进度 phase 分开，已知附件包装只影响普通显示，逐条查看保留原文 |
| turn status／duration | thread/turns/list 补读轮次，仅明确 completedAt 的完成／失败／中断才生成轮尾；无结束时间的 interrupted 不伪装为已结束 |
| reasoning | 可展开的公开 summary／content，支持 Markdown；不解密或编造未提供内容 |
| commandExecution | commandActions 提供读取／搜索／浏览摘要；详情保留完整命令、cwd、退出码、耗时和输出，null 不冒充实际输出 |
| fileChange | 原记录的逐文件 diff 可展开并区分增删行；跳转当前文件／Git 差异另用既有工作区入口，不混同历史快照 |
| mcpToolCall／dynamicToolCall | 标题优先真实 title／description，保留参数、结果、错误、耗时和图片引用；isError／success 的真实失败保持可见 |
| outputDeferred | 展开时经具名 nativeItem 接口调用 thread/items/read；绑定项目、配置、会话、轮次及条目，失败可重试，不开放任意路径读取 |
| webSearch | 搜索／打开网页／页内查找摘要，保留查询、结果与 HTTP(S) 来源链接，打开链接由用户显式触发 |
| plan | 原文计划或实时 turn/plan/updated 的步骤与状态；不会自动写入 Kona 任务计划 |
| collabAgentToolCall／subAgentActivity | 原生子 Agent 身份、状态、消息、模型等事实；不把它转成 Kona 委派任务或自动发送消息 |
| functionCallOutput | 原函数名与返回文本／图片，不凭相邻位置伪造配对 |
| imageView／imageGeneration | 原生图片引用及生成说明／失败；图片能力继续按已有后台身份核对和格式边界 |
| sleep／review／compaction／hook | 等待时长、审查内容、上下文整理与 hook fragments；不执行历史动作 |
| historical questions／memory citations | 展示原问题、选项和引用路径／行号／说明，历史问题不恢复审批权 |
| unknown | 可展开的有上限原始 JSON，避免只有“不支持”占位；data URI 隐去，未知结构不自动执行 |

[轮次投影](../../../../src/renderer/src/conversation-presentation.ts)将确认完成的原生轮次集中为「用时…」过程，最终回答保持在外，过程展开保留进度、工具、图片和其他事件。最新未结束部分继续按原顺序显示活动记录。只加载到轮次尾部时，过程内明确提示当前仅展示已加载记录；页面原有“加载更早记录”继续可用。

[工具组件](../../../../src/renderer/src/components/ConversationTool.vue)负责摘要及详情，[差异组件](../../../../src/renderer/src/components/ConversationDiff.vue)呈现执行时的原 diff，[类型详情](../../../../src/renderer/src/components/ConversationDetails.vue)展示计划／协作等。扩展原消息协议采用可选字段，其他 Agent 继续原有行为；Kona 自身实时 Codex 的 reasoning、plan 与 message phase 走相同映射。

供应商轮次查询属于补充信息。方法不存在或查询超时时保留可读取的正文，不因旧版本缺少元数据阻断全部历史。补页、只读同步、图片归属和原生正文不落盘继续遵循[已有修正](../bug-fix/2026-12-08-codex-native-images-and-updates.md)。

## Alternatives considered

**继续用通用 JSON／Shell 文本代替所有事件。** 保留了部分原文但抹掉语义层级，难以辨认用户真正关心的动作、结果与来源。

**按最后回复猜测一轮完成。** 进度回复和最终回复不同，独立历史进程还可能把外部运行标为 interrupted。使用 phase 与确实存在的结束时间。

**把只读历史变成原生桌面的控制接口。** thread/resume 可能影响执行归属，历史问题也没有有效审批生命周期，保持展示与实时操作分离。

**宣称完整复制 Codex 桌面。** 电脑工具不允许直接检查该窗口，MCP App 嵌入视图、远程媒体、内部 UI 及尚未落盘的实时数据也不完全由该接口提供。报告实际验证的字段、记录和能力范围。

## Consequences

首次真实会话样本的 411 条事件全部落入明确类型，8 个完成轮次可折叠并保留最终回复；工具全文和执行证据仍可核对。代价是每次历史页补读有界轮次元数据，展开延迟输出时增加一次只读请求。

外部运行提示后续通过[原生生命周期观察](../bug-fix/2026-12-08-external-codex-turn-activity.md)补充，和正文历史及 Kona 自身运行状态分开。

这不接管外部客户端审批，不制造工具成功、文件修改或 token 用量。未提供的音频／远程图片正文、交互式 MCP App、跨客户端逐 token 订阅仍有明确边界。验证区分实际原生数据回放、用户实际 Kona 窗口与协议替身的 Electron 行为，详见[对照说明](../../../../docs/codex-conversation.md)和[验收记录](../../../../docs/verification.md)。
