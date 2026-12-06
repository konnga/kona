# 原生会话

Kona 的执行上下文由各 Agent 的原生会话持有。本地会话记录保存关联 ID、项目和运行状态，不把展示记录当成模型上下文重新发送。

## 打开已有会话

1. 在 Kona 添加会话所在项目，在 Agent 设置中配置相应 Agent。
2. 打开侧栏「原生会话」，选择 Agent 和项目，可搜索标题和加载更多会话。
3. 选择一条记录查看最近历史，按需加载更早消息。浏览不发送模型请求；ACP 历史需要加载会话进行重放，其他读取方式见下表。
4. 点击「在 Kona 中继续」保存关联，再发送下一条消息。Kona 使用该 Agent 的原生恢复接口，复用原生 ID。

新关联的原生会话和使用原生保存模式的会话打开后，主聊天区直接读取 Agent 的历史，不再先显示空白会话。可加载更早消息、手动刷新，或通过顶部「临时记录」查看后台内存中本轮执行、审批与错误信息；旧的 local 会话仍显示「运行记录」。发送任务后显示实时运行记录，成功结束后再读取原生历史；失败／停止会保留运行记录，避免隐藏 Agent 未保存的错误。读取失败时明确提示，并保留上次读取结果，不伪装为空历史；可切回运行记录。

在 Kona 内创建的 Codex、Claude Code、Antigravity、Pi、ZCode、DeepSeek Harness、WorkBuddy／WorkBuddy AI 会话也可点击顶部「原生历史」切换到供应商记录，包括工作副本会话。若已关联，重复打开返回同一 Kona 会话。归档是 Kona 的本地状态，不自动归档或删除原生会话。

当前实现：

| Agent | 历史读取方式 | 验证范围 |
| --- | --- | --- |
| WorkBuddy／WorkBuddy AI（公开 CLI 2.176.0） | 对应原生 projects 下 JSONL 只读解析；执行用 ACP session/load 恢复 | 真实 CLI＋合成 API Key／本地模型验证列表、历史、原生 ID 恢复；主进程登录／后台凭据桥接使用 HTTP／CLI 替身，真实账号未验收，见 [说明](workbuddy-runtime.md) |
| Codex CLI 0.172.0 | app-server 的 thread/list、thread/read、thread/items/list | 真实模型的历史读取与原生恢复通过；两轮结束后保留执行进程时历史可读；列非归档交互来源 |
| Claude Code 2.1.332 | 官方 SDK 0.3.335 的 listSessions、getSessionInfo、getSessionMessages | 本地模型替身驱动真实 CLI 原生恢复及两轮结束时立即读取通过，Kona 正文为空；云端模型仍无响应重试 |
| Antigravity ACP 1.5.18 | session/list 与 session/load 历史重放 | 真实模型的列表、历史和恢复通过；后台保留进程时两轮历史读取及正文不落盘通过 |
| Pi 1.7.0（npm 安装） | 所选安装的官方 SessionManager SDK，在内存中解析当前分支 | 真实 CLI／SDK 的读取与文件不变通过；本地模型替身验证恢复后仍传递前文，尚未验证云端模型 |
| ZCode runtime 0.18.0 | session/list 与 session/messages 的 forward 读取，不加载执行环境 | 社区分发运行时＋本地模型替身的执行、恢复、两轮结束时原生历史读取和正文不落盘通过；云端仍余额不足 |
| DeepSeek Harness 0.2.2-rc.3 | 临时插件调用所选 DSH 的 sessionQuery 与原生 persistence，只读冷日志 | 真实 CLI＋本地模型替身执行与恢复通过，后台保留进程时两轮历史可读且 Kona 正文为空；云端凭据仍失效 |

不包括子 Agent 或远程主机。接口缺失或路径不存在会显示错误。会话目录匹配使用真实路径，已有 worktree 使用保存的实际 cwd；项目列表不会自动遍历所有磁盘目录。Antigravity 实测未遵守 cwd 过滤，Kona 在本地再次核对。Claude 禁用 SDK 的 worktree 自动扩展，只显示所选路径；默认沿用后台继承的 CLAUDE_CONFIG_DIR 或标准目录，自定义启动脚本内部私设配置目录暂无法自动发现。

继续前请在其他客户端结束同一任务。读取器不会强制终止外部任务；原生状态不能保证跨客户端全局互斥。Kona 内仍按工作目录限制并发。

## 选择历史保存方式

新会话设置中的「历史保存」默认对 Codex、Claude Code、Antigravity、Pi、ZCode、DeepSeek Harness 选择「由 Agent 保存」。创建前检查原生历史接口；不可用时明确报错，不自动改成保存副本。你也可以选择「同时保留 Kona 运行记录」。未适配原生历史接口的其他 Agent 仍保存本地运行记录。已有会话保持原来的保存方式，不删除旧历史。

原生模式只在后台内存中保留最近一轮显示；最多保留最近 20 个已结束会话的临时记录，运行中的审批保持有效。只关窗口不会退出后台，因此重开窗口仍能接回当前任务；整个后台退出或缓存淘汰后，从 Agent 原生历史恢复，原生没有保存的输出不可找回。

## 本地保存哪些内容

| 内容 | 当前归属 |
| --- | --- |
| 原生上下文、历史会话文件 | 原 Agent 管理 |
| 已关联会话的原生 ID、Agent、项目、标题、归档状态 | Kona SQLite 索引 |
| 原生浏览器读取的旧历史 | 按需读取、只放界面内存；不导入 SQLite |
| 原生模式的新消息、工具、审批和错误正文 | 后台内存中的本轮显示，不写 Kona SQLite |
| 运行开始／结束、结果状态 | Kona 元数据，不含原生模式的原始错误正文 |
| 旧会话或显式选择保留运行记录的会话 | 仍保存本地 items，保持兼容 |
| 上传附件及其文件信息、会话绑定 | 仍保留本地文件与索引 |

原生模式不在 Kona 持久化消息正文，但仍保留会话标题等索引、运行状态和用户上传文件。自动新标题不提取 Prompt；导入的 Agent 标题或用户手动名称仍作为索引保存。这不是删除所有应用数据或控制供应商日志的隐私模式。

原生模式或已关联会话跨 Agent 移交时读取最近最多 200 个原生事件，再取可见用户／助手文本。超过字符限额会明确省略旧内容；不搬运隐藏推理或原生模型状态，读取失败则停止移交；目标 Agent 不支持保持原生历史方式时拒绝移交，不静默开启正文副本。Claude、ACP、Pi 和 ZCode 没有相同的条目分页契约，Kona 分页绑定当前历史快照；外部历史改变时要求刷新，不静默跳过消息。原生工具结果暂时没有专用 UI 的类型以提示表示；媒体内容不自动下载或执行。

## 读取边界

Claude 的官方历史 SDK 在独立 Node worker 中运行，仅调用历史接口，不调用 query/startup。进程堆上限 256 MB，单条 transcript 大于 32 MB、消息超过 20000 条或序列化输出超过 12 MB 时拒绝读取；执行仍由已安装 CLI 承担，pnpm 不安装 SDK 的可选 CLI 二进制。

Antigravity 读取前必须声明 ACP v1 loadSession 与 sessionCapabilities.list。读取会调用 session/load，因此会初始化加载环境，但不发送 prompt；不提供文件或终端能力，收到权限请求一律取消。重放流累计超过 8 MB 或 20000 项时明确失败。历史不自动执行工具。

Pi 使用所选 CLI 安装包中的公开 SDK 导出，只支持 npm 安装的官方 `@earendil-works/pi-coding-agent` 1.7+。Kona 不下载或复制 Pi SDK；独立二进制和自定义启动包装脚本当前不提供历史读取。SDK 在独立 worker 中运行，按项目的默认 session 目录发现记录；自定义 `--session-dir` 暂未接入。SDK 返回的目录与实际文件位置再次核对，拒绝越界软链接。读取使用 SessionManager.inMemory，不调用会迁移原文件的 open；旧 v1/v2 格式只在内存迁移，当前分支的前文与整理摘要可浏览，不显示被弃用分支。文件 32 MB／20000 个条目／12 MB 输出与 256 MB 堆限制分别生效；原生文件缺失或为空时拒绝恢复，避免 Pi 自动创建空会话。

ZCode 仅调用 session/list 与 session/messages(direction=forward)，不调用 session/read、resume 或 subscribe 来浏览历史。最多检索项目 1000 个会话，单会话最多 2000 条消息或 8 MB；超过时明确报错，不把截断内容显示成完整历史。权限状态不从历史恢复，供应商错误按原生错误记录展示。应用启动时供应商运行时仍可能执行自身数据库维护；Kona 不直接解析或写入 ZCode 数据库。

DeepSeek Harness 启动用户所选的 `dsh --profile acp --patch <临时文件>`，临时关闭 ACP bridge，挂载 Kona 的只读查询插件。调用官方 `sessionQuery.listSessions/readTitleSnapshots/readSession` 和 `sessionPersistence.stat`，不创建或恢复 Agent，不修改用户 profile，不直接解析压缩文件；退出删除临时插件。原生日志的解压、校验、中断回合的内存补全与历史格式兼容交由当前安装版本处理。当前验证的是官方桌面版 0.2.2-rc.3 的 V4 压缩日志；旧格式尚未逐个版本验收。插件依赖所选 acp profile 的服务和 ID，自定义 profile 删除或替换这些服务会明确失败。该 profile 仍按原生规则初始化基础服务和用户插件，读取日志不等于整个第三方进程没有初始化副作用。

DeepSeek 原生列表只含所选 canonical cwd 的根会话，按原生创建时间排序，列表显示原生标题时间；详情更新时间来自日志末尾。展示可见用户／助手消息和工具结果的完整日志顺序，注入上下文单列为提示，不把历史批准状态恢复成操作。分页绑定日志快照，历史变化时要求刷新。单记录压缩文件上限 32 MB、20000 事件、12 MB 序列化输出；列表上限 10000 个，标题搜索最多读取当前项目 1000 个。解压前的限制不等同内存硬限额，大型压缩记录仍可能产生较高内存峰值；进程隔离与任务期限保持生效。原生单写入锁负责执行恢复冲突，列表无法证明其他客户端未持有任务。

所有读取任务最多 45 秒，单次协议请求仍受 30 秒期限约束；关闭服务会回收读取进程。执行恢复优先使用声明的 session/resume，无需重放；缺少 resume 时才使用 loadSession。DeepSeek Harness 执行通过 ACP 的 session/resume，历史通过原生查询插件，不依赖缺失的 loadSession；WorkBuddy 等接口继续适配。

## 验证

`verify:dsh-retention` 和 `verify:antigravity-retention` 从 Kona Manager 创建 native 会话，连续两轮完成后在执行进程仍被保留时读取历史，再核对 SQLite 的 items 为零并重启后台读回。前者是本地模型替身，后者使用真实配置的云端模型。Claude／ZCode 的 runtime 脚本增加了相同 Manager 路径；Pi 的 history 脚本增加恢复后、关闭进程前读取。这里的“立即”指应用进入 idle 后首次历史查询，不是持久化耗时或断电耐久性保证。

`pnpm verify:dsh-history` 使用真实 DSH Session 服务在临时 DSH_HOME 写入合成日志，验证压缩历史分页、标题、目录／子 Agent 过滤、中断回合只在内存补全、日志哈希不变、ACP 同 ID 恢复，以及 Kona 只存关联、重启后重读。没有发送模型请求。`tests/dsh-history.test.ts` 用实际 Kona 临时插件和明确服务替身，回归只读方法、目录边界、分页失效、损坏／大记录拒绝与临时文件清理。

`pnpm verify:dsh-runtime` 使用真实 DSH 进程和临时配置，把模型端点指向本机确定性 Messages 替身。验证两段回复、同 ID 恢复后前文传到模型、关闭后原生历史完整，以及真实 `write` 工具的单次越界申请被拒绝／允许／停止时的文件效果。操作只发生在测试创建的目录，不修改用户配置或调用云端模型。ACP 原生关闭曾缺失导致已显示的回复丢失；现在声明 close 的 Agent 先执行 session/close，再退出进程。关闭超时或进程被强杀时，未落盘输出仍不能保证保留。

`pnpm verify:codex-history` 使用真实配置的 Codex 模型发送两个简短请求，在临时项目中验证外部创建、列表和历史读取、关联时 items 为零、重启 Kona 后恢复并记得前文。它会消耗少量实际模型额度，仅操作该次创建的测试会话，成功后归档测试会话。

`pnpm verify:additional-history` 对真实 Antigravity 与 Claude 各创建一次短测试会话，验证本地列表与读取，首轮模型成功后再验证原生恢复；结果明确区分模型成功和仅历史成功。测试原生记录保留在供应商历史中，临时项目会删除。

`KONA_PI_BINARY=/path/to/pi pnpm verify:pi-history` 使用真实 Pi 与安装包 SDK、临时配置和本地模型替身验证原生历史／文件不变／仅索引关联／重启后上下文恢复，不调用云端模型。`KONA_ZCODE_BINARY=/path/to/zcode pnpm verify:zcode-history` 使用临时原生数据库验证列表、历史、原生 ID 恢复，模型成功单独记录；不会把余额错误计为模型成功。

`pnpm verify:zcode-runtime` 把真实 ZCode 的模型端点指向本地 Chat Completions 替身，使用独立配置、凭据路径和会话库。验证原生多段回复和完整历史、同 ID 恢复后前文仍传到模型、实际写入的拒绝／允许／审批中停止。当前默认采用社区分发中的真实 runtime 0.18.0；不代表官方桌面分发或云端额度验收。真实成功状态为 completedSuccess，已修正早期协议样本错误使用 completed 而导致任务不结束的问题。

`tests/pi-zcode-history.test.ts` 验证 Pi 当前分支、旧格式内存迁移不改盘、路径越界与循环引用、ZCode 冷读取分页和错误保留。Pi SDK 测试需要 KONA_PI_BINARY 或本地验证 runtime，缺少时显式跳过；独立 SDK 定位与 ZCode 协议测试仍执行。

`tests/native-history-readers.test.ts` 使用真实官方 SDK 加合成 transcript，以及明确 ACP 协议替身，验证目录过滤、分页变更检测、重放合并与权限拒绝。

`tests/history-retention.test.ts` 检查原生模式消息／工具／审批／错误不落盘、崩溃状态提示、事务回滚、v4 迁移保留旧数据和临时缓存淘汰。Codex／Pi 的真实运行脚本额外验证运行后的 items 数为零，后台重启后能从原生历史恢复。

`tests/native-transcript.test.ts` 验证主界面切换会话后丢弃迟到历史、分页去重、快速结束任务、失败／停止保留运行记录、读取失败保留旧快照及返回身份校验。

`tests/native-history.test.ts` 使用协议替身验证分页、项目边界、工作副本映射、只读浏览、重复关联、重启恢复及旧审批不可执行。桌面测试另检查实际 UI 的分页、只保存关联、原生 ID 恢复，以及桌面／窄屏／深色布局；模型实测与替身证据分开记录。

协议依据为本机 `codex app-server generate-ts --experimental` 生成的类型，以及 [OpenAI app-server 官方源码文档](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)。Claude 使用 [官方 SDK TypeScript 文档](https://platform.claude.com/docs/en/agent-sdk/typescript)中公开的历史 API，Antigravity 依据 [ACP v1 session/load](https://agentclientprotocol.com/protocol/session-setup)与实际能力协商。没有复制或改写供应商数据库。

Pi 的格式和 SessionManager 依据 [官方会话源码](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/core/session-manager.ts)与安装包附带 `docs/session-format.md`、SDK 类型；ZCode 依据已安装运行时 0.18.0 的内置协议处理与实际响应，没有将社区分发宣称为官方桌面分发。

DeepSeek Harness 依据安装包中 `@deepseek-ai/dsh-session-query`、`dsh-session-persistence-jsonl`、`dsh-acp` 的官方 README 和对应源代码，核查日期 2026-12-03。本机只读查询不把 SDK 缺少的历史 RPC 臆造成现有协议。
