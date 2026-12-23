# Agent Note: 原生会话引用与按需读取历史

Status: implemented

## Problem

用户明确希望沿用各 Agent 的会话，避免 Kona 维护另一套执行上下文。原实现已经保存原生 ID 并恢复，但只能打开 Kona 自己创建的会话；已有的原生历史无法统一发现，复制完整历史又会造成双份数据和状态分歧。

## Decision

在[统一运行后台](2026-12-03-runtime-workspaces.md)之外新增按能力逐个实现的原生历史读取器。[CodexHistory](../../../../packages/service/src/agents/codex-history.ts)：通过官方 app-server 的 thread/list、thread/read、thread/items/list 按项目发现和分页读取原生历史。Codex 浏览只执行读取请求，不启动、恢复或发送任务。当前可见的 Codex 主会话每两秒检查已写入的原生更新，隐藏或切换来源时暂停；按条目 ID 合并与补页保留旧阅读位置。图片通过 thread/items/read 核对原条目后读取，详见[图片与更新修正](../bug-fix/2026-12-08-codex-native-images-and-updates.md)。

[ClaudeHistory](../../../../packages/service/src/agents/claude-history.ts) 通过 [claude-jsonl](../../../../packages/service/src/agents/claude-jsonl.ts) 直接只读解析用户配置目录（`CLAUDE_CONFIG_DIR` 或 `~/.claude/projects/`）下对应项目的 JSONL 记录，按头尾分片读取列表元数据并严格核对目录边界、非软链接和 canonical cwd，不再依赖专有许可的 `@anthropic-ai/claude-agent-sdk`。执行继续使用用户安装的 CLI。

[Antigravity 历史](../../../../packages/service/src/agents/acp-history.ts) 协商 ACP v1 的 list/loadSession 后调用 session/load 捕获重放。它会初始化加载环境，但不发送 prompt；客户端不提供文件／终端能力，权限请求取消。读取器不直接解析或改写用户原生数据库。

[PiHistory](../../../../packages/service/src/agents/pi-history.ts) 从用户所选 npm CLI 的 manifest 解析对应官方 SDK，在独立 worker 中按公开格式发现记录，通过 SessionManager.inMemory 导航当前分支，旧格式迁移只作用于内存对象。不能使用 SessionManager.open，因为它会重写旧记录。读取前核对文件边界、头部 ID／cwd 和树引用；原生 ID 沿用可恢复的 session 文件路径。缺失／空文件拒绝恢复。独立 Pi 二进制、自定义包装脚本和 session-dir 暂不支持。

[ZcodeHistory](../../../../packages/service/src/agents/zcode-history.ts) 使用 runtime 的冷读取接口 session/list、session/messages(direction=forward)，不为浏览历史创建／恢复执行实例。其运行时仍可能维护自身数据库，Kona 不直接操作其存储。消息与项目双向核对，分页重复或范围超限明确失败。

[DshHistory](../../../../packages/service/src/agents/dsh-history.ts) 使用所选 DSH 的官方插件机制，临时关闭 acp bridge 并加载 [只读查询插件](../../../../packages/service/src/agents/dsh-history-plugin.ts)。它调用 sessionQuery 和 persistence 的冷读接口，将解压、校验及内存迁移交还供应商，不为浏览创建或恢复 Agent。插件与 overlay 放临时目录，退出删除，不修改用户 profile。完整默认 profile 仍初始化基础服务和用户插件，不能将查询不写日志推导为第三方进程完全无副作用；兼容范围与限额见说明。

读取前后核对 canonical cwd。普通浏览限制在用户选中的项目目录，已有 Kona 工作副本则通过保存的会话关联使用其实际 cwd。分页游标不作为文件路径；UI 防止重复游标和重复项，切换页面后丢弃迟到结果。历史按普通文本展示，历史权限事件不恢复成可点击授权。

[关联操作](../../../../packages/service/src/store.ts) 只存原生 ID、Agent、项目／cwd、标题和本地状态，schema v4 增加 native_linked。关联时不创建 runs／items、不把旧消息写入 SQLite；重复关联返回原本地会话。用户发送下一条消息才通过既有 Driver 恢复该 native ID。各 Agent 内部上下文继续由其原生会话持有，不把历史文本回灌成新会话。

运行中的原生会话同样允许打开查看。侧栏与原生会话面板不因 active 禁用打开，后台关联也不拒绝 active；打开仍只关联引用并读取历史。当前页保留原生 active，加载旧页不覆盖它，发送框在外部运行时禁用。Codex 真正创建恢复连接前再次读取绑定账号／cwd 的原生状态，确认外部运行中则拒绝新执行，绝不因为允许打开而调用 thread/resume。该核验不是跨客户端原子锁，仍受原生状态可见性限制。

[侧栏](../../../../apps/web/src/components/SessionNavigation.vue)使用 Buddy UI 的 BTreeView，默认按项目和 Agent 展示，可切换到按项目混排。项目顺序与会话最近活动独立保存。Agent 分组拖动共用应用的 Agent 顺序。手动排序保留项目内的完整会话顺序，分组中移动会话只调整该 Agent 的相对位置。置顶会话独立排列。项目和 Agent 分别记住展开状态，会话预览显示前 5 条并保留当前会话，每次显示更多追加 10 条，按需读取当前分组的列表页。收起时复位预览数量。桌面和窄屏共用[导航状态](../../../../apps/web/src/use-session-navigation.ts)，恢复旧版保存的项目和 Agent 收起状态。分组行提供按 Agent 新建会话的入口，扫描异常仍按来源提供重试。

[发现队列](../../../../apps/web/src/native-discovery.ts)首次读取所有已添加项目中已安装且支持历史读取的 Agent 的当前配置。启动、添加项目、路径／Agent／配置变化会触发扫描，窗口获得焦点时刷新超过 60 秒的列表。桌面和窄屏共用队列与结果。

自动发现只在内存中缓存供应商列表元数据，不读取正文、不批量关联、不发送 prompt；点击未关联行时才沿用原关联接口核对并创建引用，然后加载正文。关联请求固定开始时的账号配置，读取过程中切换配置会拒绝旧请求，避免将会话关联到错误账号。已有会话的本地标题、归档、工作副本与运行状态优先，去重按项目、Agent、配置 ID 与原生 ID；不能把其他配置中的相同 ID 当作同一会话。新配置和移除项目使旧扫描结果失效，重复游标停止继续翻页。刷新会按此前展开的页数从新游标重新读取；完整成功后替换列表，失败保留已有列表和翻页状态。窗口队列一次只发一个列表读取；[后台读取队列](../../../../packages/service/src/history-read-queue.ts)在异步初始化前预占最多 3 个原生进程名额，超出请求有界等待，正文读取优先于列表扫描。关闭后台会拒绝等待项，快速切换不因短暂占满名额直接报错。列表来源仍受各读取器能力、页大小和 canonical cwd 约束，不保证发现所有原生来源或扫描其他配置／远程主机。搜索过滤已加载列表，供应商全文历史不在此次范围内。

原「原生会话」面板保留为显式浏览入口，关联后主聊天区默认显示原生历史。[视图控制器](../../../../apps/web/src/native-transcript.ts)用选择代次丢弃迟到请求，运行时切到实时记录，成功结束后读取原生历史，仅在原生标识和完整内容可对应时自动切换，其他情况下保留实时结果与手动入口；失败／停止保留运行记录；手动选择运行记录时不会被后台刷新覆盖。两种来源分别呈现，不通过文本相似度拼接去重，避免把不同轮次的相同内容误删；原生读取失败保留快照并明确提示。后续正文保存方式由 [原生历史保存决定](2026-12-03-native-history-retention.md)补充：新 native 会话只保留内存显示，旧 local 会话继续持久化；附件与状态单列。没有删除旧记录，也没有宣称所有 Agent 已实现历史读取。跨 Agent 移交已关联会话时按需读取最多 200 个最新原生事件，再将可见对话裁剪至现有字符限额；省略更早内容会显式标识，读取失败不悄悄以空历史接替。

会话树开启 Buddy UI 的 `showLines` 和 `virtual`，连线位置与主题由组件统一处理。树内的 `BScrollArea` 按实测视口和固定行高渲染可见行及缓冲区，不改变原生分页、搜索范围和预览数量。由于屏外节点会卸载，[排序](../../../../apps/web/src/components/SortableList.vue)按完整展开顺序和分支跨度计算落点，拖动时由列表容器捕获指针；跨窗口键盘导航在目标行挂载后恢复焦点。

## Alternatives considered

**导入时复制完整历史。** 会生成新的长期副本，还可能和原客户端的后续更新分叉；采用原生引用加按需读取。

**立即移除所有 SQLite 消息记录。** 其他 Agent 尚无统一已验证的历史接口；审批、附件和中断状态也属于 Kona 运行管理。旧记录保持不变；后来新增的原生模式仅改变新会话的正文持久化，详见上述补充决定。

**继续依赖 `@anthropic-ai/claude-agent-sdk` 读取 Claude 历史。** 该包采用商业条款而非自由开源协议，随 AGPL-3.0-only 打包分发会引入许可证冲突；且实际仅用于读取本地 JSONL，改为纯只读本地解析即可避免合规风险并消除子进程启动开销。

**扫描所有供应商私有数据库。** 会耦合文件布局与内部版本，并绕过原生分页与兼容逻辑；优先使用正式协议。尚无可验证接口的 Agent 保留未实现状态。

**为 DeepSeek 自行解压和迁移日志。** 它的 ACP 没有历史重放，SDK 也未公开冷读 RPC，但运行时公开了查询服务和插件机制。通过临时只读插件复用原生兼容逻辑，避免维护第二套版本迁移；代价是依赖 acp profile 的服务布局，需随版本验证。

**只传旧消息给新建 Agent。** 这属于跨 Agent 交接，不能替代同一 Agent 的原生恢复；两条路径分别实现。

## Consequences

可以在 Kona 打开外部创建的 Codex、Claude Code、Antigravity、Pi、ZCode 和 DeepSeek Harness 会话，并在本地索引重启后继续同一原生上下文。原生库不可访问或历史接口版本不兼容时，读取明确失败，不伪装为空历史或本地最新副本。当前只列各读取器支持的交互来源，不涵盖子 Agent、远程主机或全部历史来源。

已通过真实 Codex 0.172.0 的创建、列表、历史读取、只保存关联、重启 Kona 后原生恢复及上一轮 token 回忆验证。初次验证末尾因 macOS /var 与 /private/var 别名比较失败，后续统一 canonical 路径后完整通过；历史内容不作为失败调试输出。测试会创建少量原生会话，成功验证后仅归档本次创建的测试会话。

Antigravity 真实列表、重放与两轮恢复通过；Claude 真实 CLI 产生的记录可以列出和读取；使用本地模型替身的真实 CLI 原生恢复、实际 Write 允许／拒绝通过，云端请求仍无 HTTP 响应重试，不将此计为云端完整任务通过。Claude／ACP 分页使用内容修订标识，外部更新使旧游标失效；读取大小与时间限额详见 [使用说明](../../../../docs/workspace.md)。Pi 真实进程、官方 SDK 的只读分支历史与本地模型替身驱动的恢复通过，但云端模型仍未通过；ZCode 真实冷读取与原生 ID 恢复通过，另用本地模型替身验证两轮正文与上下文仍保留；云端余额不足仍保留为失败。DeepSeek Harness 的实际 0.2.2-rc.3 进程验证了合成 V4 压缩历史、分页、目录过滤、中断补全只在内存、日志哈希不变、仅索引关联、后台重启和 ACP 同 ID 恢复；这项历史检查没有调用模型。另通过真实 CLI 加本地模型替身验证两轮上下文、实际文件权限与退出后完整回复；云端凭据仍失效。

原生 status 只能提供当前 server 可见状态，不能证明其他客户端绝对没有并发任务。界面明确继续前需结束其他客户端的同一任务；Kona 仍只保证自己管理的同一 cwd 不并行。其他 Agent 的会话发现、完整展示与持久缓存精简继续在[多 Agent 提案](../../proposed/architecture/2026-12-02-multi-agent-runtime.md)跟踪。
