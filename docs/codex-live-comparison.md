# Codex 运行中会话：Orca、Antumi 与 Kona

核查日期：2026-12-08。以下比较记录本轮修复前的诊断基线。后续已实施问答展示、独立当前轮次快照及 Kona 自有连接的活动轮次异步回答，见[实施记录](../.agents/notes/implemented/architecture/2026-12-08-codex-current-work-and-questions.md)。外部 Codex 会话仍未达到跨客户端完整实时交互；运行计时不能代表这些能力已经完成。

## 核查范围

- Orca 安装版 1.4.291；本次按官方 `v1.4.291` 标签核查，提交 `98bb6c116ee9f2844960515b787a1bfa1e281056`，源码 `package.json` 为 1.4.291。
- Antumi 安装版 0.23.0；本次按官方 `v0.23.0` 标签核查，提交 `842faeed8070f8d23ce07d75bd1be2aaa4e4db13`，源码 `package.json` 为 0.23.0。
- 最初读取的本地缓存版本与安装版不同；以下结论已重新对照上述标签的相关文件，不将缓存目录名当作版本证据。
- Kona：当前工作区源码、正在运行的后台 `native.read`、用户提供的 Codex 截图，以及实际 Kona 窗口。真实会话读取仅用于对照，没有向该会话发送消息、恢复轮次或回答请求。
- 竞品部分是固定版本源码走查，没有启动竞品的真实模型任务。因此不声称已经验证其所有运行场景，也不将其宿主连接的能力概括为可以控制任意外部 Codex 桌面会话。

## 比较

| 能力 | Orca | Antumi | Kona 当前外部 Codex 路径 |
| --- | --- | --- | --- |
| 正在输出的文字 | app-server 增量进入条目流；订阅结果合并未提交的 live text | daemon 接收 stdout，driver 追加消息，推送 chatDelta | 定时读取已保存的原生条目，没有订阅原 Codex 桌面的连接 |
| 工具、思考和文件变化 | 分别处理 message、reasoning、command、fileChange、plan 增量 | 分类型生成 ChatItem，另行发布当前 doing 和 activity | 已落盘记录可以读取；尾部工具和思考会折叠为执行过程，状态行只有通用提示 |
| 阻塞式提问／审批 | registry 保存原 requestId、thread、turn 和响应归属 | pending 保存原 rawId，回答经 driver 写回持有连接的进程 | 外部历史不具备原连接的响应权；Kona 自己启动的 CodexDriver 已有此能力 |
| 异步提问 | 识别 delivery=async 和 questions，使用后续消息回答 | 独立的 async question、asks 集合；可与 running 同时存在 | 只保存 historicalQuestions 展示字段，未建立异步请求生命周期 |
| 用户回答 | 问题与 resolution／receipt 成为结构化记录 | 先记录 reply，再在运行中 steer 或排队发送消息 | 本次真实回答的专用包装仍显示为原始 XML／JSON |
| 重连补齐 | journal cursor、batch／reset、live text 和当前工作快照一起恢复 | ChatLog 回放＋daemon buffer offset 补读；发现缺口会明确记录 | 最新历史页与旧条目按 ID 合并，没有独立恢复当前问题和操作能力的快照 |

## Orca 的具体实现

1. **连接归属。** `codex-app-server-connection.ts` 创建或经 relay 重新连接由其管理的进程，将通知和 server request 分派给宿主；`codex-app-server-relay.ts` 处理 terminal daemon 下保存的 app-server 及输出重放。
2. **增量输出。** `codex-structured-item-stream-events.ts` 明确处理助手消息、计划、命令输出、文件输出、思考摘要与正文增量，以及 patch 更新。它们具有条目身份，不能用一个 running 布尔值替代。
3. **恢复与订阅。** `agent-session-subscriber-catch-up.ts` 用 cursor 补发 batch；游标或视图需要重置时发送 reset，并合并 live text。发布帧还包含 latestTurn、actionablePromptIds、working 等当前字段，历史翻页与当前可操作问题相互独立。
4. **阻塞请求。** `CodexPromptRegistry` 绑定 requestId、threadId、turnId 和条目，回答时先验证 claim，再用原连接 respond。源码明确写明：回调归属是 session-local，不能从 journal 重建。回答前移除请求，避免重复提交。
5. **异步问题。** `codex-structured-item-translation.ts` 将 `agentMessage.delivery === 'async'` 的 questions 映射成提问；`codex-async-question-input.ts` 标记 `replyAsMessage: true`。问题投影保留 pending／resolved 记录，并处理与普通工具行的重复显示。
6. **历史观察补充。** `native-chat-live-status.ts` 将 hook 的 working／waiting／blocked 与原生轮次边界核对；恢复的旧状态需要新证据。`native-chat-streaming.ts` 可在有可靠状态预览时临时显示尚未追上的助手文字，并去除重复。这也不代表任意外部客户端都提供相同 hook 或响应连接。

源码：

- [连接](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/main/codex/app-server/codex-app-server-connection.ts)、[relay](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/main/codex/app-server/codex-app-server-relay.ts)
- [增量事件](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/main/codex/structured/items/codex-structured-item-stream-events.ts)、[订阅补齐](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/main/native-chat/agent-session-wire/publication/subscribers/agent-session-subscriber-catch-up.ts)
- [请求注册](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/main/codex/structured/prompts/codex-prompt-registry.ts)、[回答请求](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/main/codex/structured/prompts/codex-structured-prompt-replies.ts)
- [异步提问](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/shared/native-chat/input/questions/codex-async-question-input.ts)、[问题与回执投影](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/shared/native-chat/transcript/messages/structured-agent-question-projection.ts)
- [活动状态核对](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/shared/native-chat/transcript/streaming/native-chat-live-status.ts)、[助手文字预览](https://github.com/stablyai/orca/blob/98bb6c116ee9f2844960515b787a1bfa1e281056/src/shared/native-chat/transcript/streaming/native-chat-streaming.ts)

## Antumi 的具体实现

1. **常驻后台持有进程。** `pipe-session.ts` 用 pipe 启动 Agent，读取 stdout／stderr，接收写入。`ConversationService` 通过 daemon 的 spawnPipe 启动；UI 退出或 core 重连与 Agent 进程的生命周期分开。
2. **driver 将协议转成界面条目。** `codex-app-server.ts` 在首个 agentMessage delta 创建 streaming 消息，然后追加正文；item completed 覆盖为完成快照。命令、思考等各自处理。
3. **正文与活动分别发布。** `ChatHost.flush()` 推送改变的 items 和 deltas，同时发布 activity、doing、requests。前端 `chat-state.ts` 按帧合并 delta，在其他条目更新前先提交已排队的文本，减少乱序与后台恢复时的卡顿。
4. **问题分两种。** `item/tool/requestUserInput` 存入 pending 并保留原 rawId；`delivery=async` 的 agentMessage 进入独立 asks 集合，生成 `async: true` 的 question。异步问题不会被当作必须停止工作的阻塞请求。
5. **回答方式不同。** 阻塞式问题用原 JSON-RPC ID 回复。异步问题通过 `replyByMessage()` 生成用户消息；`ChatHost.respond()` 先保存 reply，运行中可 steer 时发送到当前轮次，否则排队／发送后续消息。与问题卡片完全重复的助手纯文本会被抑制。
6. **恢复有顺序依据。** `ChatHost.open()` 先回放 ChatLog，再 attach daemon；按 bufferStart／offset 接续输出，并合并 attach 期间到达的事件。如果缓冲区已经丢掉一段输出，会留下缺口提示。

源码：

- [daemon pipe](https://github.com/flyhero/antumi/blob/842faeed8070f8d23ce07d75bd1be2aaa4e4db13/packages/daemon/src/pipe-session.ts)、[启动与发布](https://github.com/flyhero/antumi/blob/842faeed8070f8d23ce07d75bd1be2aaa4e4db13/packages/core/src/conversation-service.ts)
- [Codex driver](https://github.com/flyhero/antumi/blob/842faeed8070f8d23ce07d75bd1be2aaa4e4db13/packages/core/src/agents/codex/codex-app-server.ts)
- [ChatHost 的恢复、推送和回答](https://github.com/flyhero/antumi/blob/842faeed8070f8d23ce07d75bd1be2aaa4e4db13/packages/core/src/chat-host.ts)、[前端 delta 合并](https://github.com/flyhero/antumi/blob/842faeed8070f8d23ce07d75bd1be2aaa4e4db13/packages/desktop/src/renderer/src/chat-state.ts)

## 本次在 Kona 确认的缺口

### 已有文字可以读到，当前活动缺少具体内容

实际后台最新一页返回了 50 条记录，包含截图中的进度正文、图片引用、用户回答和思考摘要。实际 Kona 窗口也已显示其中的助手进度。这说明不能把这些已保存内容一概归因于“Codex 没有同步”。本次观察不能证明截图拍摄时每条内容已经及时到达。

[会话投影](../src/renderer/src/conversation-presentation.ts)把相邻已完成工具和思考合成可折叠过程；历史读取把推理条目标为 done，而[外部状态行](../src/renderer/src/components/NativeTurnStatus.vue)只展示通用运行状态与计时。当前工作内容没有独立投影到尾部。

本次图片引用已返回，实际窗口的可访问性记录一度显示“正在读取图片…”。没有在这轮核实它最终成功或失败，因此图片链路不算已验收完成。

### 异步提问没有独立状态，回答包装未解析

[Codex 展示映射](../src/service/agents/codex-presentation.ts)提取了 historicalQuestions，但没有保留 delivery，也没有把问题身份、回答和解决状态关联起来。

真实提问的原生 item ID 对应异步调用；用户回答是 `send_user_message_question_reply` 包装，其中包含 questionItemId、question、answer。当前[用户正文处理](../src/renderer/src/conversation-user-text.ts)只识别附件包装，实际窗口仍把这条回答显示为原始 XML／JSON。

这次采样中，提问后已有 152 条记录，超出了初次读取的最新 50 条。持续停留时的增量补页能保留已加载内容，但重新进入会话没有独立查询当前问题；不能要求用户不断加载旧记录才能发现待回答内容。

### 外部观察与 Kona 自己运行的能力不同

[CodexHistory](../src/service/agents/codex-history.ts)通过独立 app-server 读取历史，[NativeTranscript](../src/renderer/src/native-transcript.ts)轮询更新，[rollout 观察](../src/service/agents/codex-rollout-state.ts)补充轮次生命周期。这三者都没有持有原 Codex 桌面收到请求的连接。

Kona 自己启动的 [CodexDriver](../src/service/agents/codex.ts)已有消息／工具／思考增量和阻塞提问／审批处理，不能说 Kona 完全没有实时协议支持。仍需补齐异步问题模型，并让两条来源路径使用一致的展示结构与明确的操作能力。

## 后续实施顺序与验收标准

以下为研究时确定的顺序；具体已交付范围与剩余边界以实施记录为准：

1. **统一展示问答。** 保留 delivery、问题身份、选项和回答回执；按结构化身份关联问题与回答，解析已知回答包装；普通正文和逐条记录保留原始信息。正常视图不重复输出问题卡与其纯文本替代内容。
2. **独立提供当前工作。** 将本轮最近输出、公开思考摘要、执行工具和问题状态与历史分页分开。异步提问可以与 running 同时存在；没有最新证据时显示未知，不能从旧日志推断某个工具仍在执行。
3. **补齐宿主实时路径。** 沿用现有后台和 CodexDriver，增加异步提问及其消息回答生命周期；恢复时同时补正文、当前工作和有效请求，防止重复回答、旧请求复活及正文倒退。
4. **明确外部路径能力。** 已落盘的正文、问题和回答应完整展示；原客户端仍持有连接时，不伪造可提交的阻塞请求。不把“日志里没有回答”自动等同于“现在仍可回答”。跨客户端逐 token、即时待输入和回答转发，需要额外确认可用的协议桥接与归属，当前未证明可行。
5. **用真实长轮次验收。** 问题后新增超过 50 条记录，切换会话后仍能找到有证据的当前问题；回答后正确显示回执；持续输出可见；断线恢复不漏、不重、不回退；图片实际加载成功。Kona 发起和外部 Codex 发起分别验证，不能用前者通过代替后者。

最初研究阶段只新增本对照文档。用户随后批准实施，交付与验证另记于实施记录，避免将研究基线和修复后能力混为一谈。跨客户端完整实时同步仍未解决。

## 2026-12-10：模型、目标与未完成条目补读

外部会话现在保留 `thread/read` 的 `model` 与 `reasoningEffort`，在输入框内显示。这是原生当前配置／最近持久化配置，不是逐轮路由的执行遥测，不用全局默认模型替代未知值。

最新历史页额外只读调用 `thread/goal/get`，在输入框上方显示目标的状态、内容和原生累计用时，展开后显示 token 用量与预算。目标清除后撤下；旧版本不支持或查询失败不阻断正文。目标的执行、自动续跑、暂停与删除仍由原 Codex 客户端管理，此处没有启动另一套目标调度器。

当前工作读取停在未完成条目之前，下次读取时能取得同一条目的新增文字或完成状态。打开长轮次时先显示最新页和目标，随后根据最近六段公开回复的条目身份补读连续历史页，连同中间的工具记录按原顺序显示。每次刷新最多额外补两页，较早记录仍可手动加载。工具组显示实际操作，当前轮次内的失败数随组显示，可展开查看具体错误。活动行显示最新的公开摘要标题；跟随实时输出时关闭滚动区底部的渐隐，让这行文字保持可读。

Kona 会短暂监听经后台核对身份的原生记录文件。文件变化唤醒当前可见会话的读取，两秒轮询继续补漏。外部客户端尚未写入原生记录的文字要等其保存后才能显示。Kona 自己启动的 Codex 则通过现有 app-server 连接接收文字增量，同时接收本会话的目标更新和清除通知。

验证时，旧桌面后台在同一原生会话中没有返回目标；新版读到了 active 目标，输入框显示 `custom/gpt-6.2-astra` 和 `ultra`。实际会话的三段公开进度跨越两个历史页，重新进入后按序显示，窗口继续接收新的活动。另用独立临时 Codex 账号目录和工作目录验证原生目标的暂停状态与清除通知。相关回归测试及 Electron 桌面、窄屏、深色走查通过。
