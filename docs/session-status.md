# 输入框上方的会话状态栏

状态栏跟随当前会话，显示工作目录 Git、上下文占用、累计 token 和执行时长。数据按会话及原生 ID 隔离；底部账号额度栏仍用于 5h／1w 配额，与 token 消耗分开。

- **Git**：当前分支与具体改动构成，例如 `main* M4 A1 D2 R1 ?3`，以及本机已知的上游 ahead／behind。`M` 修改、`A` 新增、`D` 删除、`R` 重命名、`C` 复制、`T` 类型变化、`?` 未跟踪、`!` 冲突，只显示非零项；`*` 表示有未提交改动。一个路径只归类一次，暂存状态优先，所以 AM 计新增、MM 计一次修改、RM 计重命名，冲突单列。悬停和详情解释中文含义。点击查看已暂存、未暂存、未跟踪和冲突数量，再进入改动面板。数据包含工作目录中的外部编辑，不宣称都是当前 Agent 所作；未跟踪目录按目录计数，ahead／behind 不联网更新。
- **上下文**：有上限时显示占用圆环与百分比，否则只显示原生 token 数；读数未知时显示空环与“—”。Codex／ACP 使用 Agent 报告的占用；DSH 该读数来自其原生 tokenMeter，可能包含估算。Claude／Pi 显示最近一次模型请求的输入量，尚未包含后来新增内容。
- **Token**：采用原生累计统计，输入已包含缓存读取／写入，详情单列缓存但不重复相加。推理 token 属于输出子集，也不重复计入。缺失的字段显示“未提供”，不会将缺失当作零或用消息字数推算消费。
- **执行时长**：累计当前会话在 Kona 发起的各轮运行。包含启动、工具调用与等待确认，结束后的统计读取及文件快照整理不计入，排除轮次间空闲；导入前的原生运行不计入。详情显示当前／最近一轮和运行轮数；停止／失败也按实际开始、结束时间计入。强制中断沿用后台记录的中断边界，不提供 CPU 时间或精确模型计算时间。

## 每轮结束后的统计

每轮回复下方显示 `用量 3.9M tok  13:28 · 1 分 30 秒`。这里是本轮用量，输入框上方仍为会话累计。结束时间固定为该轮结束时刻，按本机时间显示小时／分钟，悬停可看完整日期；耗时按实际毫秒格式化为秒、分、小时。点击用量查看输入、输出和缓存，缺失字段明确显示未提供。失败、取消仍保留状态和可展开的原错误详情。

- Claude 使用 result.usage 的本轮主 Agent 计数；Pi 汇总本轮主 Agent 各条最终 assistant usage，同一条更新不会重复相加。详情说明不含独立子 Agent。
- Codex 对原生累计值取本轮前后差额。新线程的初始基准是零；恢复线程先只读其原生 rollout 的已有累计值，建立首次恢复轮次的基准。原生文件不可读或无法确认前值时显示未知，不能把此前全部消费算成本轮。计数回退时清除不可靠的本轮值。
- DSH 从原生 turn/start 到 turn/end 汇总模型 usage。执行前后只读核对原生轮次计数与标识，仅恰好新增一轮时关联本次运行；查询有超时，失败不改变 Agent 执行结果。原生历史的结束记录也直接提供该轮 token、时间和耗时。
- 其他未返回本轮统计的 Agent，仍显示结束时间、耗时和 `用量 — tok`。旧记录不会按当前会话累计值补造用量。

轮次统计作为数字元数据保存在原有运行报告中，不复制原生正文。Codex 的原生历史通过已记录的原生轮次 ID 和最终回复 ID 插入对应统计，避免分页或自动切换到历史后丢失；DSH 直接读取原生轮尾统计。Claude／Pi 原生历史尚无统一可确认的结束锚点，回看 Kona 运行记录可查看保存的统计，原生历史不按文本相似度拼接。

## 各运行时的数据来源

| Agent | 上下文 | 累计 token |
| --- | --- | --- |
| Codex | 实时 `thread/tokenUsage/updated` 的 last／modelContextWindow；空闲从绑定 rollout 补读 | 实时事件 total，或原生日志 token_count.info.total_token_usage；恢复时读取旧累计作为本轮基准 |
| Claude Code | 顶层 assistant 消息的输入量。实时优先按 `system.init.model` 匹配 `modelUsage` 的窗口上限，原生历史从 `requestedModel` 识别 `[1m]` 规格 | result 的 `modelUsage` 采用跨轮累计快照，原生历史汇总去重后的主会话助手 usage |
| Pi | assistant message usage 输入量；上限来自 get_state 模型 | get_session_stats 的原生累计 tokens |
| DeepSeek Harness | ACP `usage_update` 的 used／size | 空闲后经已有只读历史插件汇总 assistant/message 的 usage |
| Antigravity、WorkBuddy 等 ACP 运行时 | 如原生返回标准 usage_update 就采用 | 当前未收到可验证的累计接口时显示未提供 |
| ZCode、未接入运行协议的 Agent | 未提供 | 未提供 |

Codex、DSH 和 Claude 的已有原生会话可直接补读已持久化用量，无需先发送消息。Claude 历史记录里的 `[1m]` 表示当时选用的模型规格，自定义窗口覆盖值以实时上报为准。Pi 导入后，未在 Kona 收到统计前显示未知。Codex 通过当前账号的 thread/read 获取精确 rollout 路径，核对文件中的原生 ID、工作目录与 CODEX_HOME；只读取数值，不按最近修改时间猜测会话，也不复制消息正文。统计快照只保存少量数值、时间和原生 ID，不复制原生消息正文；Kona 后台重启后保留已读的最新统计和运行记录。

## 更新

会话用量弹层保留统计明细和更新时间，刷新图标位于右上角关闭按钮左侧；读取期间禁用刷新按钮。

统计来自现有运行协议事件，不为状态栏启动新的模型任务。当前会话可见时，执行中每 5 秒读取一次后台快照，空闲每 30 秒读取；显示计时每秒更新。会话／运行状态变化及窗口重新激活时立即请求，隐藏页面、隐藏对话或后台断开时暂停自动读取；迟到响应不覆盖其他会话。

Git 使用有界只读 `git status --porcelain=v2 --branch -z`，执行中每 5 秒、空闲每 15 秒读取，后台同目录合并请求并缓存 5 秒，最多 6 个并发进程、单次 5 秒超时。运行结束使缓存失效，手动刷新绕过缓存。它不会为展示状态遍历文件内容、哈希整个工作区或刷新 index。

Codex、DSH 和 Claude 的原生统计在空闲时读取，成功缓存 60 秒、失败 15 秒；新一轮完成、原生 ID 变化或手动刷新绕过缓存。运行中显示上次已完成统计与最新的上下文读数，累计 token 会在原生会话落盘后更新。读取失败保留已知数值并在详情中说明。Pi 的额外统计查询仅在轮次收尾执行，最长 3 秒，失败不会改变任务结果。

Codex 的补读采用日志头部元数据校验和从尾部向前的有界读取（最多 8 MB），跳过尚未写完整的末行及仅含额度的事件；取最新累计快照，不叠加历史累计值。读取失败保留已知值并提示，旧日志快照不能覆盖时间更新的实时读数。

## 参考与验证

参考 [dsh-hud](https://github.com/konnga/dsh-hud/tree/55e8eaac23fe9a79e2c8c6155743a1a43d8a20a1) 输入框上方的信息组织与会话隔离。其计时胶囊使用第一轮开始后的挂钟时间，包含空闲；Kona 此处按累计执行时长展示，并明确记录范围。

- `pnpm verify:session-status`：真实 Electron／preload／SQLite／Git，使用明确的 Claude 协议替身验证用量显示、弹层、Git 跳转、会话切换、后台重启及明暗／窄屏；并非真实模型用量证据。
- `KONA_VERIFY_DEV=1 pnpm verify:session-status`：检查链接源码开发态布局。
- `pnpm verify:session-metrics-native`：实际安装的 Codex、Claude、Pi、DSH 运行时，隔离账号和本地确定性模型服务；两轮计数、上下文、元数据持久化与原生正文不落 Kona SQLite。没有使用云端账号或付费模型。可通过 `KONA_CODEX_BINARY`、`KONA_CLAUDE_BINARY`、`KONA_PI_BINARY`、`KONA_DSH_BINARY` 指定已安装可执行文件。

Codex 会话累计的补读参考 [codex-hud 的 rollout 解析](https://github.com/konnga/codex-hud/blob/048c571fb0d9a250dc252cd77712d6c9696c47fe/src/codex/rollout-parser.ts)。`node --import tsx scripts/verify-codex-session-usage.mjs` 使用真实 Codex 和隔离的本地 Responses 服务验证无模型请求的旧会话补读、缓存拆分、原日志不变，以及首次恢复轮次的差额。
