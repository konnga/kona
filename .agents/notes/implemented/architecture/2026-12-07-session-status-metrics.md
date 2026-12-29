# Agent Note: 会话状态栏采用原生用量快照与轻量 Git 状态

Status: implemented

## Problem

用户需要在输入框上方查看每个 Agent 会话的 Git 改动、上下文、token 消耗和执行时长。账号配额与会话消耗不同，各运行时对缓存、累计范围和上下文占用的定义也不同。直接累加全部 usage 事件或把文本估算写入计费用量会产生误导。

## Decision

[会话状态栏](../../../../apps/web/src/components/SessionStatusBar.vue)位于输入框前，随当前会话切换。用量详情展示读数与更新时间，Git 可跳转既有提交／改动面板。数据通过[独立具名接口](../../../../packages/shared/src/session-metrics.ts)由后台提供；不在 renderer 读取文件、启动 Agent 或查询供应商余额。

[用量规范化](../../../../packages/service/src/session-usage.ts)将输入统一为包含缓存的总输入，缓存为输入子集；推理为输出子集。Codex total 与 Claude modelUsage 是累计快照，直接替换。Pi 从原生 session stats 读取累计值。ACP usage_update 只代表上下文，不当作累计消费。DSH 已安装运行时会发该上下文事件，累计 usage 则在空闲时复用[原生只读历史插件](2026-12-03-native-session-references.md)查询并汇总已提交的模型调用。

上下文与消费保持独立：Codex／ACP 采用 Agent 的占用读数，Claude／Pi 采用最后一次请求的输入，后台保留口径标记。数据缺失、无上限或字段不合法时保留未知，不用默认模型容量或字数推导。统计不影响审批或执行结果，Pi 的可选读数超时也不会使任务失败。

Claude 的[实时驱动](../../../../packages/service/src/agents/claude.ts)优先按 `system.init.model` 匹配 `result.modelUsage` 的窗口上限。网关回传的 `message.model` 可能省去 `[1m]` 或使用另一模型标识。[原生历史](../../../../packages/service/src/agents/claude-jsonl.ts)从同一条助手记录的 `requestedModel` 识别 `[1m]` 规格，窗口覆盖值以实时上报为准。

[Manager](../../../../packages/service/src/manager.ts)将经过校验的数字快照、更新时间与 nativeId 按会话保存为元数据，不复制原生正文、不改变[原生历史保存边界](2026-12-03-native-history-retention.md)。切换会话清理显示，迟到结果按代次丢弃；原生 ID 不同的旧统计不可复用。

执行时间使用既有 runs 开始／结束记录的累计值及当前运行起点，包含轮内等待，排除轮间空闲。原生导入前的运行不进入该累计，不按会话创建时间或首轮挂钟时间制造长时运行数字，并在详情明确口径。

[Git 摘要](../../../../packages/service/src/session-git.ts)使用单条有界只读 porcelain v2 status，不复用用于写入版本确认的文件哈希快照。状态栏按 M／A／D／R／C／T／?／! 显示非零改动分类；一个路径只归一类，暂存状态优先，冲突独立统计，重命名／复制的原路径不额外计数。总数与暂存／未暂存数量在详情中保留。其数量反映整个实际 cwd 的工作副本，不冒充 Agent 改动归因。缓存按 cwd 合并，5 秒 TTL、最多 6 个查询、5 秒超时，退出时取消并等待原生进程。运行结束和手动刷新可失效缓存；上游差额仅来自本机引用。

生成速度按同一批调用的输出 token 之和除以生成秒数之和计算。状态栏累计会话有效样本，回复下方仅计算本轮。Claude 取主消息首个有效增量到 message_delta 的输出量，Pi 取单条助手消息的增量到 message_end，Codex 核对相邻累计值与 last 的输出量并扣除不可计时的推理，工具或审批边界中断计时。DSH 从只读原生记录配对同一步的首个增量与 assistant/message，按快照替换，运行时由上下文变化触发后台补读，间隔至少 2 秒。只保存配对的数字，不记录流正文。缺少分段数据时用「整轮」区分包含等待的输出均速，没有可验证数据时隐藏。

生成期间，Codex、Claude、Pi 的主调用增量在后台累积粗略 token 估算，ASCII 字符每 4 个约 1 token，其他字符每个约 1 token。状态栏以「≈」标明当前调用均速，每秒更新，详情标记估算。估算只存在驱动内存，通过统计接口的可选 live 字段提供，不写入 usage、轮尾或原生历史。首个有效增量前不显示临时值，至少累计 250 ms 后显示。完成、失败、工具、审批、停止、进程退出与新调用均清理当前值，等待期间恢复已完成调用的会话平均值。

DSH ACP 的正文更新可能在调用结束后合并送达，因此不从 ACP 消息大小或到达时间推算速度。启动时加载只读观察插件，订阅主 Agent 的 agent/assistant-stream，最多每 200 ms 经私有 stdio 发送一个带会话、尝试 ID 与递增版本号的数字快照，结束时清除。正文不经额外通道传出，子 Agent 不参与。原生版本没有该事件时保持调用结束后的统计。

显示计时每秒更新，Codex、Claude、Pi 和 DSH 运行时每秒读取统计快照，其余运行时每 5 秒、空闲 30 秒，Git 运行 5 秒／空闲 15 秒。隐藏／断连暂停。DSH 原生冷读取成功 60 秒、失败 15 秒，新完成轮次、nativeId 变化或人工刷新绕过缓存。完整行为见[状态栏说明](../../../../docs/workspace.md)。

每轮回复下方使用[轮尾统计](../../../../apps/web/src/components/TurnCompletion.vue)，展示本轮 token、固定结束时间与耗时，和会话累计明确分开。Claude 使用 per-turn 的 result.usage，Pi 合并本轮主调用，Codex 对同一驱动生命周期内的累计值取差额；Codex 恢复时先用绑定 rollout 的累计值建立基准，无法确认基准、计数回退或缺失时不补造数字。DSH 复用只读插件逐轮累计 usage，并核对执行前后只新增一个原生轮次才关联实时运行。缺少任何模型调用 usage 时整轮用量保持未知。

数字统计保存在既有 RunReport 的可选 turnSummary 字段中，无新增正文副本或 schema 迁移。Kona 的结束时刻在 Agent 停止输出后固定，后续统计读取与文件快照整理不计入耗时。Codex 原生历史只凭原生 turnId 与最终回复 itemId 定位补充轮尾，不靠时间或文本猜测；DSH 原生结束事件直接承载统计。其余原生历史暂未确认的轮尾锚点保持原状，保存的统计可从 Kona 运行记录查看。旧记录未知字段保留未知。

[Codex 原生累计补读](../../../../packages/service/src/agents/codex-rollout-usage.ts)直接读取 `token_count.info.total_token_usage`，而非仅等待下一次实时事件。路径由当前账号 app-server 的 thread/read／thread/resume 返回，必须位于对应 CODEX_HOME 的 sessions／archived_sessions，并核对日志头部的会话 ID 与 canonical cwd。普通文件、软链接、读前后身份／修改时间检查与 8 MB 尾部读取上限保持在服务端；不扫描最近日志猜测会话，不向 renderer 传原生正文或任意路径读取能力。

空闲补读与 DSH 共用有界缓存／后台读取队列，更新时再次确认会话及最新运行没有变化；日志观察时间早于实时缓存时不覆盖。驱动恢复的原生基准仅用于该实际线程的后续差额，读取失败不阻止恢复任务。读取中途变动、格式不兼容或超限返回未提供／保留旧值，不用其他会话补齐。

[SessionMetricsService](../../../../packages/service/src/session-metrics.ts)统一拥有数值持久化、实时合并、并发补读和缓存；读取通过[NativeHistoryService](../../../../packages/service/src/native-history-service.ts)排队并绑定账号。Manager 只提供运行状态、事件和全局关闭顺序。后台停止后仍等待在途读取结束，但不提交迟到的补读值。

## Alternatives considered

**把账号剩余额度、上下文和 token 消费合并。** 三者语义不同，底部配额栏继续独立，此栏只显示当前会话事实。

**把所有 usage 事件求和。** Claude/Codex 会重复携带累计值；DSH/Claude 输入与缓存又是不同字段契约，统一为明确的快照与子集语义。

**轮询完整 Git 改动快照。** 完整版本确认会读文件并哈希，状态栏不需要写入凭据，使用原生轻量状态。

**按创建时间算执行时长。** 空会话和轮间空闲会让数字失去执行含义，使用 runs 累计并声明导入边界。

## Consequences

可在输入框附近核对当前工作目录、用量和耗时，已知统计随后台重启保留。只有原生提供且已核验的字段展示数值；Antigravity、WorkBuddy 等可接收标准 ACP 上下文，未验证的累计用量与 ZCode 读数仍显示未知。状态栏不新增 Agent 工具权限、不联网抓取账号账单。

[原生运行时验证](../../../../scripts/verify-session-metrics-native.mjs)使用真实本机 CLI 与隔离的本地模型服务，确认 Codex、Claude、Pi、DSH 的两轮统计及元数据恢复；这不代表云端计费核对。[界面验证](../../../../scripts/verify-session-status.mjs)使用明确协议替身，验证位置、统计明细、会话隔离、Git 与后台重启及三种布局。
