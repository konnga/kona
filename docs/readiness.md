# Kona 当前交付与验收缺口

核对日期：2026-12-06。依据当前代码、原生运行记录、桌面测试和安装产物逐项核对。**完整目标尚未完成**：有八个本机 Agent 适配器（含 WorkBuddy 两种版本的兼容入口）、两个开放平台配置入口；ChatGPT 普通会话尚无实现，WorkBuddy 真实账号仍待验收。

本页用于确定下一步工作，不以接口握手、模拟回复或测试数量代替某个产品的真实任务验收。细节和历史失败见 [验收记录](verification.md)，范围与竞品取舍见 [开发计划](development-plan.md)。

用户已明确 **Antumi 为主要对标，Git 主要参考 JetBrains IDE，Orca／Zed 为其他专项参考**。任务模型／看板／人工验收已完成核心流程；文件预览、Markdown、消息引用、基础编辑器与终端已落地。Git 已有文件／差异块／所选行暂存、本地提交、分支浏览／历史／版本比较，以及本地分支创建／安全切换／已合入分支删除、三方冲突编辑、标准操作继续／中止、只读远程与待推送检查，以及真实目标核验与单分支确认推送。GitHub PR 预览／创建与任务关联已实现，线上账号验收待补。一层子任务分派、独立 worktree 与显式结果回传已实现。复杂序列、批量／强制推送，Skills／MCP 已有只读发现和启动策略说明，已补充可写来源的 MCP 增删改、Skills 导入／编辑／启停／移除、完整恢复及角色引用；Codex 原生能力清单已实测，其他 Agent 的未公开运行接口仍待核验；可复用角色和任务模板已实现；同级任务依赖与显式有界队列已实现；这些与账号和模型验收条件分别跟踪，详见开发计划 P1–P5。

## 最初的 Agent 清单

| 目标 | 当前实现与直接证据 | 未完成项与继续条件 |
| --- | --- | --- |
| Codex CLI | app-server；真实模型的回复、命令审批、停止、原生恢复和只存关联通过；`codex-runtime-live.json`、`codex-native-history-live.json`。新增私密问题一次性提交／跳过／停止及 Kona 不保存输入值，真实 CLI＋本地模型替身通过 | 额外权限通过真实 CLI＋本地模型替身；云端专项超时。标准 MCP 表单和私密问题也仅完成对应运行时／替身验证；URL 授权等未适配交互仍取消，全部工具和版本未验收；2026-12-05 子任务实际执行／回传曾通过，后续云端并发及完整恢复复核超时 |
| Antigravity | ACP；真实模型、原生历史／恢复、接收 Codex 移交通过；`acp-runtime-live.json`、`native-antigravity-live.json`、`handoff-live-result.json` | 2026-12-06 文件子任务、快照、验收与回传已通过；更多工具和其他运行版本仍需覆盖 |
| Claude Code | stream-json；真实 CLI＋本地模型替身的回复、实际写入审批及恢复通过；原生历史使用官方 SDK；`claude-runtime-fixture.json` | 已有登录可握手，但云端请求未收到 HTTP 响应，需可用模型连接后重验；不能将本地替身视为云端通过 |
| DeepSeek Harness | ACP 执行、官方查询服务冷读历史；真实 CLI＋本地模型替身的写入允许／拒绝／停止及原生恢复通过；`dsh-runtime-fixture.json`、`dsh-native-history.json` | 云端凭据失效，需有效凭据；其他原生日志版本尚未逐一验收 |
| Pi | RPC＋Kona 审批扩展；真实 CLI／SDK、本地模型替身、当前分支历史和正文不落盘通过；`pi-runtime-policy.json`、`pi-native-history.json` | 需原生 Pi 配置可用云端模型。独立二进制、自定义 session-dir 和外部扩展／MCP 尚不在已验证范围 |
| ZCode | app-server；社区分发所带真实 runtime 0.18.0＋本地模型替身的执行、审批、停止、原生恢复／历史通过；`zcode-runtime-fixture.json` | 云端余额不足；官方桌面分发及其他 runtime 版本仍待验收 |
| WorkBuddy 国内版 | 新增公开 CodeBuddy CLI 2.176.0＋独立 WorkBuddy 浏览器登录、原生目录关联与历史读取；旧开放平台入口保留。`workbuddy-acp-runtime.json`／`workbuddy-account-ui.json` | 真实 CLI＋合成 API Key／本地模型和合成登录界面已通过；真实 WorkBuddy 令牌登录、续期、云端任务未完成。账号登录入口无需第三方应用密钥；非公开客户端兼容风险见说明 |
| WorkBuddy AI 国际版 | 独立国际账号、原生目录及 ACP 适配已实现；登录状态接口实际返回国际官方登录页；真实 CLI＋本地模型的执行／审批／停止／历史／恢复通过 | 不需要运行桌面包，但真实国际账号登录、计费与云端模型仍待验收；不能用国内版账号或合成 API Key 的结果代替 |
| 豆包 | 独立开放平台配置、OAuth、原生会话／消息／定向停止的轮询客户端；`doubao-ui.json` 与配置加密验收 | 用户明确暂无开发者应用、先做配置入口。真实授权和任务等待具备应用后联调；SSE、附件、产物下载及审批扩展未实现 |
| ChatGPT 普通 Chat／Work | 仍为待接入；已明确其会话不能由 Codex 编码会话接入代替 | 尚无供 Kona 使用且已验证的个人会话控制／历史接口。电脑控制工具曾拒绝访问该应用，未绕过。工作区 Agent API 的可用性尚未得到用户确认，也不能据此替换个人桌面会话目标 |

以上 `.json` 位于本机 `.verification/`，用于开发验收，不打入安装包。证据分别注明真实云端模型、真实运行时＋本地模型替身、纯协议替身；账号、额度和网络变化后需重新验证相关项。

## 工作台要求

| 要求 | 当前证据 | 结论或范围 |
| --- | --- | --- |
| Electron＋Vue 3＋TypeScript，Buddy UI 软链接 | package.json 四个 link 依赖；`pnpm buddy:check`；构建与类型检查 | 已实现 |
| 链接源码热更新、生产使用包 exports | build/renderer.ts；`verify:buddy-hmr` 的真实 Electron／Vite 检查；生产构建与 ASAR 比对 | 已验证链接 SFC 连续两次样式更新、无页面重载、草稿保留，源文件恢复。依赖预优化首次加载可能刷新，与源码 HMR 分开 |
| 统一项目、会话、启动／消息／状态／审批 | 独立 service／各 Driver／具名 preload；原生与协议测试 | CLI 核心已实现；GUI 产品的能力差异见上表，不能声称已经统一控制所有产品 |
| 默认模型可用性检查 | 设置页主动触发、取消与结果时间；`model-check-live.json` 使用真实 Codex／Antigravity 默认模型通过 | 与协议握手分开；其他模型及工具能力不因一次检查通过而算完成 |
| 复用 Agent 原生会话，默认不复制正文 | schema v12 保留 native 模式；原生 ID 恢复；数据库和重启验收；新增 Manager 保留进程时的 idle 后原生读取 | 六类 CLI 新会话默认 native。Claude／DSH／Pi／ZCode 使用真实运行时＋本地模型替身，Codex／Antigravity 使用真实模型验证；旧 local 会话兼容保留，附件和元数据仍落盘 |
| 并行任务与可恢复后台 | 独立 cwd/worktree、同 cwd 限并发；窗口退出重连、升级、进程强杀测试 | macOS 已验证所列路径；不能推导全部操作系统和主动脱离进程组场景 |
| 文件、改动与交付检查 | 实际附件／worktree 写入、Git diff、反馈草稿；`attachment-worktree-live.json`、`review-feedback-live.json` 和桌面流程 | 已实现旧／新行号、范围及跨文件批注草稿，真实 Codex 按片段完成修改；未实现自动跨编辑定位或 Delta 式多人实时批注／CRDT |
| Git 文件／差异块／所选行暂存与提交 | 原生 HEAD／index／工作目录独立比较，文件、文本差异块与所选行暂存／取消暂存及本地 commit；真实 Git 单元与 Electron 操作 | 已保留部分暂存、未暂存文件和任务基线；拒绝过期状态、运行中 Agent、外部锁与冲突。同块及跨块选行、反向取消、精确提交已验证；冲突编辑已独立实现；标准操作继续／中止已独立实现；单分支推送和 GitHub PR 已独立实现，线上 PR 账号验收待补，详见 [Git 工作区](git-workspace.md) |
| Git 三方冲突编辑 | 原 index 三阶段、共同祖先、逐块／全文选择、CodeMirror 编辑、独立保存与标记解决；真实 merge／rebase／cherry-pick／revert 及 Electron | 保存不改 index，解决只处理选定路径；草稿、外部锁及文件／元数据过期已验证。标准操作有独立检查与确认；特殊文件只读，见[说明](git-workspace.md) |
| Git 继续／中止 | 原生 merge／rebase／cherry-pick／revert、一次性快照确认、操作前恢复副本与真实状态核对；真实 Git 和 Electron | 支持普通及多提交序列、后续冲突、原始目标还原、草稿／锁／过期保护；复杂序列留在原工具，恢复副本仅供手动使用 |
| 只读远程与待推送检查 | 展开的获取／推送地址、结构化凭据隐藏、独立推送远程／目标缓存、50 条分页与配置／引用快照；真实 Git／Electron | 不 fetch、push 或连接远端；缺失缓存、复杂规则、浅克隆等显示未知，保留原结果与比较起点，见[说明](git-history.md) |
| 单分支推送 | 真实推送地址、按需对象下载、固定提交／远端版本预览、后台一次性确认与结果核对 | 真实 bare／认证 HTTP Git 服务与 Electron 已验证快进／新建、取消、并发变化及失败脱敏；未验证托管平台账号或实际 SSH 服务，见[说明](git-push.md) |
| GitHub PR 与任务关联 | 原生 gh、固定 REST 创建参数、一次性确认、关联元数据与持久待核对状态 | 真实 Git／SQLite／Electron＋协议替身、官方 gh＋本机 TLS API 通过；未线上创建，需本机 gh 登录后验收，见[说明](pull-requests.md) |
| 任务与人工验收 | schema v12、任务列表／看板、目标／计划、待处理、会话关联；`tasks.json`、`tasks-live.json` | 真实 Codex 临时 worktree 通过执行→审阅→接受；重启保留状态，Kona 不复制原生正文。计划为用户输入，显式子任务分派已实现，自动拆分未实现；显式依赖队列已补充 |
| 文件与消息工作区 | 文件树、文本／图片／Markdown、标签路径恢复、代码与消息引用、已加载消息搜索；文件和 Markdown 安全测试 | 按需读取，不执行文件 HTML；已有真实 PTY、文件分屏与 CodeMirror 基础编辑，支持冲突保存和草稿保护；全局搜索、语言服务仍待开发 |
| 内置终端与分屏 | node-pty／xterm.js、后台屏幕、输入去重、窗口重连与 Buddy SplitView；真实 Shell 测试 | 支持当前目录检查、Ctrl+C、尺寸调整与显式结束。初始工作副本与 Agent／Git／验收互斥；Windows 暂禁用，Linux 未实测，见 [终端说明](terminal.md) |
| Git 分支与历史 | 本地／远程分支、upstream、worktree、分页与提交说明搜索、路径历史、merge 父节点及两提交比较；真实 Git 与 Electron | 浏览只读并绑定引用快照和完整提交 ID，不 fetch；图形 Log 待开发，见[说明](git-history.md) |
| 分支创建、切换与安全删除 | 固定起点创建本地引用、切换前文件检查、删除前合并／占用核验与显式确认；真实 Git／Electron、空闲进程回收和跨会话草稿测试 | 创建不切换，切换要求干净工作区；检查失效拒绝执行，保留原生 ID／任务基线并撤销旧的待验收状态。已合入分支可安全删除，保留工作内容与任务元数据。强制删除／重命名、上游设置及自动 stash 未实现 |
| 子任务分派与回传 | 固定父任务提交创建独立 worktree，一层最多 16 个子任务，独立执行／审批／验收，结果引用与草稿回流 | 真实 Git／SQLite／Electron 与协议替身并行／恢复已验证；2026-12-06 Codex 与 Antigravity 真实模型在两个独立 worktree 的文件执行、快照、人工验收和回传已通过，重启保留结果引用；不能由这两个会话推定所有供应商组合均通过，见[分派说明](delegations.md)；同级依赖与显式有界队列已补充，合并与嵌套分派待补 |
| 任务依赖与有界队列 | 同级 DAG、验收回传门槛、输入版本与结果哈希、显式批次、并发上限 1–4、暂停／取消与恢复保护 | 真实 Codex 运行时＋本机模型、配置云端模型的两原生会话依赖串行流程通过；协议替身验证并发与失败／恢复，其他供应商云端仍需分别验收，见[说明](task-queue.md) |
| 角色与任务模板 | 本机角色／模板库、默认 Agent／模型、版本化编辑与归档、普通任务／子任务固定副本、队列及手动发送使用相同职责 | 真实 Codex 运行时＋本机模型和配置云端模型通过；职责是普通输入，不增加权限，见[说明](task-presets.md) |
| 跨 Agent 移交 | Codex → Antigravity 真实模型验收 | 已验证这条路径；只传可见文本及共享文件，不迁移供应商内部状态 |
| Buddy UI 桌面、窄屏与深色 | 真实 Electron 截图与交互断言 | 主要工作流已验证；只代表桌面应用／视口检查，不代表手机或其他 OS 真机 |
| Agent Notes | 活跃决定与提案；`pnpm notes:check` | 含编辑保存、任务验收、文件／终端工作区、Git 暂存区、分支写操作、冲突保存／解决、继续／中止、会话共用工作区、只读远程检查、真实目标确认推送、PR 交付、子任务分派、依赖队列及角色模板决定；仓库尚无 Git HEAD，归档基线未核验 |
| 可运行安装产物 | macOS arm64 `.app`、ZIP；打包版桌面／升级与包内容检查 | 可本机测试；未签名、公证，Windows/Linux 未实测 |

## 2026-12-06 补充核验

已实现[每轮结果与验收记录](run-results.md)，实际 Codex 任务和 Codex／Antigravity 子任务通过文件版本、快照、显式验收和后台重启检查。原生正文表仍为空，执行依据保留结构化事实，工具退出成功不等于任务已被接受。

本日额外默认模型检测见 `.verification/current-extra-models.json`：Claude 超时，DeepSeek Harness 调用未完成；默认执行路径检测未找到 Pi 和 ZCode，不代表其他路径未安装。WorkBuddy 国内／国际账号和豆包在默认 Kona 配置目录没有已保存凭据文件（仅检查存在性）；真实账号联调仍待相应配置。配置入口与本地替身验证不算真实接入完成。

Codex／Claude 已增加原生账号状态与登录／取消入口，WorkBuddy 登录已整合到共用设置；选择 Agent 后保留任务上下文。实际 CLI 的状态、链接和取消已验证，完整新账号授权不由替身测试推定。详见[Agent 接入流程](agent-setup.md)。

## 账号、安装与发布条件补充

已完成[独立安装、API 服务配置与多账号绑定](agent-profiles.md)。实际 npm 安装 Codex、Claude、Pi、CodeBuddy 成功；真实 Codex／Claude／Pi／DSH 运行时通过本机模型服务验证了配置生效、切换默认后原会话仍使用旧凭据及原生历史。两套 WorkBuddy 账号隔离通过合成供应商协议验证，不能代替用户真实授权。

2026-12-06 再次调用原生云端默认模型：Codex、Antigravity 通过；Claude 超时、DSH 未完成调用。有效接口现在可以在 Kona 配置，外部账号／额度／网络条件仍需具备。

macOS arm64 分发预检查：没有 Developer ID Application 证书，也没有已配置的公证凭据。构建脚本已支持显式签名与公证并在缺项时拒绝正式构建；Apple Development 开发证书不能作为正式分发已完成的依据。Linux ARM64 Docker 已通过 25 项账号／任务／结果／WorkBuddy 后台回归；Linux 图形桌面、系统密钥服务、PTY 与 Windows 实机仍未验收。容器后端通过不代表全部跨平台通过。ChatGPT 官方 Workspace Agents 文档现提供已发布 workspace agent 的触发与 beta 状态轮询，要求管理员启用令牌；明确暂不能通过 API 读取 Agent 回复。它不等于个人普通 Chat／Work 的历史与双向任务控制，因此仍不能完成原目标。源码和接口证据不能由 Codex 或另一套 API 对话替代。

## 下一步按依赖推进

1. 持续完善可独立开发的协议交互与恢复边界，新增能力必须通过对应真实运行时验证；不能用对话列表或启动快捷方式替代任务控制。
2. 豆包等待用户在配置页准备应用与授权，WorkBuddy 等待对应账号登录，再做真实联调。凭据不通过聊天索取；保存配置不自动提交授权或任务。
3. WorkBuddy 两种版本通过新账号入口完成真实登录与模型验收；ChatGPT 继续核实个人会话控制契约。
4. 云端模型连接、额度以及签名／跨平台环境具备后完成相应验收。已有 macOS 测试包和局部通过不能代替这些证据。

2026-12-03 复核默认 macOS Kona 用户目录时，仅检查文件是否存在，未找到 WorkBuddy 或豆包已保存的加密配置；未读取凭据内容。自定义 KONA_HOME 不在该检查范围内。此前“稍后在配置页填写”的约定仍然有效，不在聊天索要密钥，也不重复尝试无凭据 OAuth。

多人同步、远程执行和正式分发的长期范围继续保留在计划／提案中，当前没有把它们写成已完成。此盘点不修改用户目标，也不构成新的部署或对外发布授权。

2026-12-03 本轮再次验证 Claude：原生会话创建／读取通过，模型回复仍超时；独立无凭据连通性检查确认其已配置网关 TLS 连接失败，未修改原生配置。WorkBuddy／豆包默认目录仍未发现配置文件。ChatGPT 官方 Sign in with ChatGPT 文档明确计划额度授权不提供既有聊天历史访问，不能用该入口代替个人 Chat／Work 会话接入。记录分别在 `native-claude-live.json`、`remaining-dependencies.json`、`workbuddy-international-recheck.json`。

本轮新增兼容路线见 [WorkBuddy 原生运行](workbuddy-runtime.md)。之前下载桌面包失败与缺少开放平台开发者配置，不再是这条新路线的前置条件。当前剩余条件是用户主动登录对应 WorkBuddy 账号后的真实端到端验收。
