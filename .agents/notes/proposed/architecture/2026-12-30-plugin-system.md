# Agent Note: 面向全栈 Builder 的跨 Agent 插件系统与去中间商协同架构

Status: proposed

## Problem

Kona 核心聚焦多 Agent 运行时调度、分屏工作台、Git Worktree 隔离、行级 Diff 审阅、终端与内建浏览器，无法也不应将飞书、企业微信、Figma、Sentry、Vercel、GitHub、GitLab 等外部平台全部硬编码进核心代码。目前 [收件箱服务](../../../../packages/service/src/issue-inbox.ts) 与 [GitHub 模块](../../../../packages/service/src/github.ts)（见 [PR 交付决定](../../implemented/architecture/2026-12-05-pull-request-delivery.md)）已直接内嵌特定平台逻辑，继续按平台堆叠会导致核心膨胀与维护失控。

同时，单一 Agent 自身的扩展机制（如 Claude Code Hooks、DeepSeek Harness 插件等）绑定特定底层 CLI；一旦在 Kona 中并行编排异构 Agent 或跨 Agent 移交会话，单 Agent 扩展即告失效。现有的 [Skills 与 MCP 资源管理](../../implemented/architecture/2026-12-05-capability-resource-management.md) 也仅能解决“模型在对话时被动调用工具”，无法覆盖外部主动入站触发、关窗后台常驻监听、粘贴链接自动提取多模态上下文，以及“配一次凭据，宿主与 20+ Agent 全员共享”的体验。

更深层的产品演进问题在于**研发协作范式的代际切换**：

1. **跨岗位工单中间商（禅道、Jira、Linear）正在失去根基**：传统工单系统本质是细碎岗位分工（产品 → 设计 → 前端 → 后端 → 测试）之间的交接胶水。在多 Agent 时代，本地环境问题可由 AI 自治解决，岗位边界消融为统一的端到端 **Builder（全栈构建者）**——过去跨多岗位的串联交接，内化为单个 Builder 在 Kona 内的多 Agent 角色编排（规划 + 实现 + 异构盲审 + 验证门禁），团队从“串联流水线”转向“并联自治”。为禅道、Jira、Linear 维护复杂的工单同步插件已无长期价值。
2. **仅靠单机插件仍不足以让多人团队彻底淘汰工单系统**：对单人独立 Builder，「本地 Kona + 外部插件」即可闭环；但对 2 人以上的并联 Builder 团队，当前纯单机本地 SQLite 架构若直接砍掉 Linear／禅道，会立即遇到三个死穴：
   - **单机孤岛**：意图、队列与执行进度锁在各自电脑，团队看不见全局优先级，易发生多人重复认领同一问题撞车。
   - **公共信号掉线与抢答**：飞书群机器人、Sentry 线上告警属于团队公共入口，运行在个人笔记本上合盖即失联，多台电脑同时挂载同一群机器人则会产生抢答冲突。
   - **缺少极轻量信号分拣（Triage）**：海量原始用户反馈与监控告警不能未经筛选直接触发改代码，仍需极简的去重、分拣与目标对齐层。

## Proposal

完全放弃针对禅道、Jira、Linear 等传统工单中间商的兼容适配，采用**「本地超级工作台（Kona Desktop） + 官方线上服务（Kona Cloud）同构分工 + 四器官平台插件胶囊 + 跨 Agent MCP／Skill 自动桥接」**的整体架构：

- **单人默认基线（100% 本地零配置）**：无需注册账号或连接云端，本地 `kona-service` 即具备完整意图池、多 Agent 编排、Worktree 与插件运行时；重度代码执行、终端、内建浏览器、行级 Diff 与本地私有凭据永远留在本地，确保 0 延迟与代码隐私。
- **团队与在线加持（官方线上服务 Kona Cloud）**：承接个人笔记本在内网无法独立完成的四项在线能力——**24 小时公网 HTTPS Webhook 与 IM 云中继**、**官方一键扫码 OAuth 托管**、**多人实时防撞车的共享意图池**以及**插件市场签名分发**，使团队无需自行运维服务器即可彻底取代 Linear 与禅道。

### 一、未来主力插件的四大物种与划分原则

遵循**「一个外部平台 = 一个独立插件包」**原则（不按功能拆碎，确保用户每个平台只授权一次账号即可激活全部能力），主力生态聚焦赋能单人打穿全链路的四类平台：

1. **随身意图与远程分身（飞书、企业微信、Slack、Telegram）**：收发文字／截图／语音／文件远程拉起或追问会话，回推带验证对比截图的审批与验收交互卡片。*(注：飞书插件同时覆盖即时消息与飞书文档／多维表格／知识库，不拆分为多个插件。)*
2. **全栈上下文与设计直通（Figma、飞书文档、Notion、只读数据探针）**：粘贴链接即提取设计 Token、切图、文档正文或表结构，抹平单人跨栈知识鸿沟。
3. **真实世界自愈信号（Sentry、线上日志／指标监控、CI 失败回流）**：捕获线上异常或构建失败，去重后携完整堆栈投递至 Kona，按策略自动唤醒低成本只读 Agent 完成根因预检甚至在隔离 Worktree 生成热修草案。
4. **活体预览与一键交付（GitHub、GitLab、Vercel、Cloudflare、Docker 预览环境）**：绑定 Worktree 生命周期自动构建临时 Preview URL、同步远端 Checks 状态与行级 Diff 评审意见，一键合入上线。

### 二、插件的统一内部形态：「四器官能力胶囊」

插件不在 Kona 内塞入第三方管理后台页面，而是按自身平台特性在同一个插件包内自由组合实现 **1 至 4 个标准能力接口**，无形融入 Kona 现有工作流：

1. **① 感知器（`sensor` / 入站信号源）**
   - 监听外部长连接（如飞书 WebSocket）、Webhook 或定时轮询，将外部事件转化为标准化**可执行信号（`Signal`）**：包含来源引用、标题、Markdown／多模态附件上下文、关联仓库提示与建议动作（进分拣池、自动只读预检或直接拉起会话）。
2. **② 上下文解析器（`contextResolver` / 链接与引用直通）**
   - 声明 URL 匹配模式或引用前缀（如 `figma.com/design/*`、`*.feishu.cn/docx/*`、`sentry.io/issues/*`）。当用户在输入框粘贴匹配链接时，插件实时提取结构化摘要（在输入框上方渲染为原生轻量上下文胶囊）及供底层 Agent 消费的完整多模态上下文。
3. **③ 跨 Agent 工具与规范（`agentTools` & `skills/`）**
   - 复用 [内置编排 MCP](../../../../packages/service/src/orchestration-mcp.ts) 通过 `KONA_HOME/service.json` 本地鉴权 RPC 暴露工具的机制，将已启用插件注册的 `tools` 汇聚至 Kona 本地插件 MCP 网关（按 `<plugin_alias>_<tool_name>` 隔离命名，保留 `kona`／`kona_*`／`github` 等宿主内置前缀），自动注入给所有支持相应协议的底层 Agent（Claude Code、Codex、ACP 等）。
   - 插件可附带 `skills/` 目录；当前阶段一原型已由 `PluginManager` 识别与统计目录，接入 [能力发现](../../../../packages/service/src/capability-scan.ts) 的只读插件来源及各底层 Agent 加载策略将在能力视图合并时逐一核验。
   - 工具调用回流至插件进程执行，直接复用用户已配置的平台凭据，无需为 20+ Agent 重复配置外部 MCP 与密钥。
4. **④ 行动触角（`actuator` / 出站反馈与状态胶囊）**
   - 订阅 Kona 跨 Agent 归一化生命周期事件（当前协议支持 `session.created`、`turn.completed`、`turn.failed`、`approval.requested`、`approval.resolved`、`worktree.ready`），向外推送交互式卡片、触发预览部署，或在当前会话状态栏点亮极简状态动作胶囊（如 `PR #42 · Checks ✓`）。

所有由外部插件触发的会话创建、消息发送与权限审批，均对齐 [移动审批伴侣](../../../../packages/service/src/companion-server.ts) 的最小控制面，并强制经过 [平台治理服务](../../../../packages/service/src/platform-governance.ts) 的审批策略、命令黑名单与预算门禁校验，写入带 `plugin:<id>` 来源标识的 `AuditEntry` 审计日志。

### 三、插件包结构、安全凭据与进程模型

- **极简一体包与零依赖约束**：目录仅含 `kona-plugin.json`（身份、版本约束、`lifecycle: "on-demand" | "daemon"`、显式 `permissions` 白名单、`settings` 配置 Schema、四器官贡献声明）、由 `runtime.entry` 指定的入口（内置构建使用 `dist/index.mjs`，社区源码贡献使用根 `index.mjs` 及可选被静态引用的 `lib/*.mjs`，禁止保留裸包导入，用户端零 `node_modules` 安装依赖）及可选 `skills/` 目录。插件间严格禁止互相依赖。
- **声明式配置与命名空间加密凭据**：`apps/web` 用 `@buddy-ui/vue` 与 `--au-*` 变量统一渲染配置表单与连通性测试（阶段一原型先挂载于设置页，正式交互统一收拢至主页一级「扩展」入口）；`type: "secret"` 字段经 `apps/desktop` 的 [加密凭据存储](../../../../apps/desktop/src/main/credential-store.ts)（`safeStorage`）按插件 ID 独立加密落盘，运行时仅向对应插件作用域注入，绝不明文落入 SQLite，亦不可读取其他插件或 Agent 账号凭据。
- **分层归属与隔离 `plugin-host` 运行时**：
  - 新增 `packages/plugin-sdk`（含离线测试桩 `@kona/plugin-sdk/testing`，不启 Electron 即可用 `node --test` 验证插件）；协议与 Schema 置于 `packages/shared`；`PluginManager` 置于 `packages/service`；严守 [架构分层检查](../../../../scripts/check-architecture.mjs) 与 [启动准备与工作区资源生命周期](../../implemented/architecture/2026-12-08-runtime-and-workspace-responsibilities.md)。
  - 由 `packages/service` 使用内置 Node 运行时拉起隔离的 `plugin-host` 子进程（JSON-RPC 2.0 通信，随后台服务关窗保活，兼顾多插件低内存底噪与官方 npm SDK 兼容性，同时在协议层保留 `isolation: "process"` 独立 stdio 子进程选项），配套调用超时监控与连续崩溃熔断。
- **可逆生命周期与双轨激活**：所有注册项绑定激活代次（Generation），停用或崩溃重载时按代次全量清理零残留；宿主轨道（设置、感知器、解析器、行动触角）即时热生效，Agent 轨道（桥接 MCP 工具与 `skills/`）仅对新建或冷恢复会话生效，绝不热拆运行中的 Agent stdio 进程。

### 四、单人／团队同构协同与面向线上服务的三大预留契约

为了使插件编写一次即可同时运行于「单人离线模式」与未来的「Kona Cloud 在线／团队模式」，第一阶段设计本地内核时必须提前解耦以下三项契约，杜绝写死单机假设导致日后返工：

1. **鉴权双模解耦（`BYOK 自填凭据` + `Cloud OAuth 托管`）**：
   - 清单 `auth` 声明将“凭据获取方式”与“插件消费凭据”分离，插件业务代码仅通过 `ctx.auth` 读取有效令牌或签名头。
   - **纯本地阶段**：用户在设置表单填写个人 Token 或自建应用密钥（存入本地 `safeStorage`）。
   - **接入线上服务后**：同一插件直接解锁“通过 Kona Cloud 一键 OAuth 授权”，由线上服务完成开放平台回调与令牌刷新并安全下发至本地，插件代码零修改。
2. **入站传输同构（本地直连与公网 Webhook 云中继解耦）**：
   - 插件 `sensor` 统一暴露与传输层无关的标准事件／Webhook 处理入口（如 `onEvent` / `onWebhook`）。
   - **纯本地阶段**：使用客户端主动发起的长连接（如飞书 WebSocket）或本地定时轮询。
   - **接入线上服务后**：企业微信、Sentry、GitHub／GitLab 等要求公网 HTTPS 域名与固定 IP 白名单的 Webhook 由 Kona Cloud 统一接收验签；桌面在线时经加密长连接秒级中继至本地插件，电脑合盖离线时由云端先行入池缓存并推送移动端通知。
3. **意图存储接口化（`IntentStore` 本地与云同步解耦）**：
   - `packages/service` 与前端不直接耦合单机 SQLite 表查询，统一经 `IntentStore` 接口操作由工程事实驱动的**三态意图池**（零工时、零甘特图、零手工状态表单）：
     - **分拣池（Triage）**：汇聚感知器投递的外部信号与成员录入意图，支持聚类去重与静默只读预检，仅做 `采纳 / 合并 / 忽略` 决策。
     - **推进中（Active）**：任意 Builder 在桌面 Kona 认领并拉起本地 Worktree 后，自动映射占用状态（执行人、活跃 Agent、关联分支、实时预览链接），多人团队天然防撞车。
     - **已交付（Shipped）**：代码合入主干后自动关联验证截图与变更摘要归档，沉淀为交付时间线与发版说明素材。
   - 单人未登录态底层使用 `LocalSqliteIntentStore`；登录 Kona Cloud 团队空间后平滑切换为 `CloudSyncedIntentStore`（本地乐观缓存 + 云端 WebSocket 实时同步共享账本，完整代码与重度多 Agent 会话仍保留在各成员本地工作台）。

### 五、分阶段实施计划

#### 阶段一：本地插件内核、四器官契约与线上预留接口（单人全栈闭环）

- 落地 `@kona/plugin-sdk`（含离线测试工具）、`kona-plugin.json` 校验、`PluginManager` + `plugin-host` 运行时、治理审计收口及跨 Agent 内置 MCP／Skill 桥接。
- 按预留契约落地双模 `auth` 接口（首期激活本地 `safeStorage` 自填凭据分支）、传输无关的 `sensor` 事件入口与抽象 `IntentStore`（首期激活 `LocalSqliteIntentStore`）。
- 实现输入框 `contextResolver` 上下文胶囊与会话状态栏轻量动作胶囊，交付 **飞书一体插件** 与 **GitHub 插件** 验证单人全栈闭环。

#### 阶段二：真实世界信号自愈与活体交付生态

- 交付 **Figma 插件**（设计链接上下文胶囊 + Agent 设计节点／切图 MCP 工具）、**Sentry／监控信号插件**（异常信号投递 + 自动只读预检策略）及 **预览部署插件**（如 Vercel／Docker 预览链接直达状态栏与飞书卡片）。
- 清理 [收件箱服务](../../../../packages/service/src/issue-inbox.ts) 中历史遗留的硬编码 Linear 耦合，完全收敛至 `IntentStore` 原生信号／意图模型。

#### 阶段三：对接 Kona Cloud 官方线上服务（一键 OAuth、云中继与团队协同）

- 接入 Kona Cloud 账号与团队空间，激活 `CloudSyncedIntentStore` 多人共享意图池实时同步，实现零禅道、零 Linear 的并联 Builder 团队协作。
- 激活插件的 `Cloud OAuth` 一键扫码授权、24 小时公网 Webhook 云中继（覆盖企微、Sentry、GitHub Webhook 及离线合盖值守）与官方签名插件市场分发。

### 六、社区贡献与工作台入口（讨论稿）

已在工作台主页提供一级「扩展」入口，首屏聚合插件、Skills、MCP 与社区目录（`kona-plugins` 的静态 `registry.json`），沿用现有的[能力资源管理](../../implemented/architecture/2026-12-05-capability-resource-management.md)来选择 Agent、作用域和可写来源。后续在主题导入及 A2UI 渲染可用时再开放一键应用。设置页中的「插件／扩展」分组与搜索结果直接跳转至同一「扩展」视图，避免出现两份启停状态。

[社区仓库](https://github.com/konnga/kona-plugins)的 v1 贡献草案采用单仓收录可读源文件、统一生成目录的方式。每个扩展以 `extensions/<publisher>/<slug>` 定位，ID 为 `publisher.slug`。作者只维护各类型的原生主文件，市场读取统一的 `registry.json`。可独立升级的 Skill 单独收录，依赖特定插件的 Skill 随包维护。客户端同时支持「从本地目录安装」与「从 GitHub 仓库／子路径 URL 安装」双通道，新装用户插件默认停用以便审查权限与 `networkHosts` 后再启用。

- 插件清单由本仓 `pluginManifestSchema` 导出 JSON Schema。申请 `network` 权限的插件必须声明 `networkHosts` 公开域名白名单（宿主提供 `ctx.http.fetch` 运行时拦截），并支持可选 `i18n` 多语言名称与摘要。由于 Node.js 子进程仍具系统访问能力，插件源码仍需单独审核，启用需用户明确选择。
- 独立 Skill 和 MCP 服务配置复用现有导入预览与恢复流程。浏览目录不连接服务、不写入 Agent 配置。主题只提供浅色和深色色值及对比度。A2UI 先收录只读布局与文本，由宿主映射本地组件，禁止执行第三方渲染代码。
- 示例与正式索引分离。PR 仅做静态校验，正式分发仍需可信发布流程、固定版本和完整性校验。索引生成不代表已有在线签名验证。

### 待拍板的开放事项

1. **桌面离线期间的云端信号处理边界（阶段三）**：当个人或全组桌面 Kona 均处于合盖离线状态而线上收到紧急告警／飞书指令时，Kona Cloud 仅做“入池缓存 + 手机通知唤醒”，还是允许云端可选挂载轻量沙箱执行只读根因预检。
2. **线上同步的数据隐私红线**：明确 `CloudSyncedIntentStore` 仅同步高信噪比意图元数据、分支状态与用户显式附加的验收摘要／截图，默认不同步完整本地代码文件与私有 Agent 原始会话全量日志。
3. **自动预检（Auto-Triage）的预算护栏默认值**：外部监控信号自动唤醒只读诊断 Agent 时，需结合现有预算治理设定默认的单日自动触发次数与 Token 上限，防止线上雪崩告警烧穿额度。

## Alternatives considered

**开发禅道、Jira、Linear 过渡期同步与回写插件。** 传统工单系统服务于跨岗位人工交接流水线；为其定制同步与状态机映射不仅消耗精力，还会把过时的字段心智带入 Kona。直接放弃传统工单插件，专注打造直连一手信号、设计／文档上下文与活体交付的新一代主力插件，更能确立 Kona 的代际差异。

**按功能点拆碎同一平台的插件（如拆成“飞书聊天插件”与“飞书文档插件”）。** 会迫使用户对同一外部平台重复安装和重复配置 OAuth／密钥。采用「一个平台一个插件，内部按需组合四器官接口」，装一次飞书插件即可同时打通消息分身、文档上下文胶囊与 20+ Agent 知识库工具。

**继续在核心内硬编码外部平台，或仅依赖用户自行给各 Agent 配外部 MCP。** 硬编码无法扩展；纯外部 MCP 被动等待模型调用，无法维持飞书入站长连接、无法接收 Sentry 主动告警信号、无法在输入框粘贴链接时渲染即时上下文胶囊，且需为每个 Agent 重复配凭据。

**照搬 Dimo 式全量 UI 解构（20+ 贡献点、侧边栏第三方网页大杂烩与 Module Federation）。** 第三方自定义管理页面会破坏 Kona 克制纯粹的布局质感，Module Federation 更会击穿渲染进程 `contextIsolation + sandbox` 并锁死 Vue／`@buddy-ui/vue` 版本。以「四器官胶囊」在幕后与既有交互触点（输入框胶囊、状态栏胶囊、设置卡片、内置 MCP）无形融合，体验高度统一且维护成本极低。

**强制登录云端才能使用单人桌面端，或反过来完全不做线上服务而要求团队自搭内网无头服务器。** 强制云账号会伤害单人开发者开箱即用体验与本地隐私口碑；而要求每个团队自行购买云主机、配 HTTPS 证书与开放平台回调应用门槛过高，难以普及。采用「单人 100% 本地零配置 + 官方线上服务承接托管 OAuth、公网 Webhook 中继与团队共享意图池」，兼顾了开源单机爽感与团队开箱即用的商业闭环。

## Acceptance criteria

- 插件规范、SDK 与宿主实现通过 `pnpm arch:check` 与 `pnpm notes:check`，严守进程与包边界。
- 插件启停、卸载与崩溃恢复按激活代次完整清理宿主侧四器官注册项，不影响运行中的底层 Agent 会话；`plugin-host` 异常不拖垮 `packages/service` 主进程。
- 同一平台插件配置一次加密凭据（SQLite 与日志零明文泄漏），即可同时驱动宿主侧信号／链接解析／通知卡片，并经本地插件 MCP 网关在至少 2 种不同底层 Agent 会话中成功调用平台工具（真实协议与运行核验，不以模拟响应代替）。
- 粘贴受支持外部平台 URL（如飞书文档、GitHub PR、Figma）可在输入框稳定解析为上下文胶囊并向会话注入有效上下文；外部信号触发的所有会话控制与审批均通过治理门禁并留存 `AuditEntry` 审计记录。
- 本地内核预留的双模 `auth`、云中继 `sensor` 与 `IntentStore` 抽象在阶段三接入 Kona Cloud 时无需破坏性修改既有插件代码；多人团队登录线上空间后，可在不依赖任何第三方工单软件（禅道／Jira／Linear）的前提下，完整跑通公网信号云中继、共享分拣池、各自桌面 Kona 认领防撞车与合入归档全流程闭环。

## Risks

- **高频外部信号引发的自动预检费用激增**：线上监控告警风暴或群聊刷屏若直接触发 Agent 会话，可能迅速消耗额度；必须在感知器网关层内置指纹去重、速率限制，并与 [平台治理服务](../../../../packages/service/src/platform-governance.ts) 的预算上限强绑定，超限自动降级为仅入池不唤醒 Agent。
- **共享 `plugin-host` 阻塞与第三方 SDK 质量差异**：单个插件同步阻塞可能影响同进程其他插件响应，需配套超时监控、熔断及可选 `isolation: "process"` 独立进程降级能力。
- **各底层 Agent 对动态 MCP／多模态上下文支持度不一**：对于不支持 MCP 注入或图片输入的个别 Agent，`contextResolver` 需优雅退化为纯 Markdown 文本上下文注入，并在界面如实呈现工具可用范围。
- **本地与线上服务间的数据同步及中继安全边界**：阶段三接入 Kona Cloud 后，线上服务作为共享意图状态的单一权威源（桌面离线时本地会话照常运行，重连后同步状态摘要），云中继通道与托管 OAuth 令牌下发必须具备严格的租户隔离、签名校验与吊销机制。
