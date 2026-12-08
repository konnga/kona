# Kona

多 Agent 桌面工作台。使用 Electron + Vue 3 + Buddy UI，独立后台管理本机 Agent、持久会话、审批与工作目录。

侧栏「用量」提供本机／Kona 会话的 Token 趋势、模型／Agent／项目分布与预估费用。后台覆盖 42 个本机用量来源，支持大日志断点、小时趋势、日期联动与价格更新，并与已有运行统计去重，见[用量看板](docs/usage-dashboard.md)。

桌面默认三栏：左侧项目与会话、中间对话、右侧文件与工作区。侧栏可收起，分隔线可拖动或用键盘调整并记住宽度；窄屏切换查看对话与工作区，保留草稿和桌面布局偏好。

顶部地球按钮或「工作区 → 浏览器」可打开网页和 localhost 预览，支持多标签、前进后退、刷新、停止与链接引用。消息和终端链接进入内置浏览器，网页与本地 Agent 权限隔离；当前为手动浏览，未接入 Agent 自动操控。见[浏览器说明](docs/browser.md)。

侧栏按项目显示会话和执行 Agent。「总览」集中查看需要处理、正在执行和等待执行的工作，显示当前工具活动和待处理请求，可直接定位审批、单独停止、移交或检查结果。「工作区 → 结果」连接文件核对、任务验收和继续修改；新任务可只填写目标并直接开始执行。见[工作总览](docs/work-overview.md)。

macOS 窗口按钮融入侧栏顶部，会话、总览和任务的页眉可拖动窗口。窄屏导航与侧边弹窗为窗口按钮预留空间。

侧栏「任务」支持项目任务列表／看板、目标与计划、待处理和人工验收。已有任务可在会话右侧工作区查看目标、编辑计划、审阅改动和验收；顶部只保留工作区、终端和会话菜单。Agent 执行结束后，由用户提交验收、接受结果或继续修改；任务元数据由 Kona 保存，原生聊天正文仍沿用各 Agent。见 [任务说明](docs/tasks.md)。

会话顶部「工作区」中的「文件」提供目录树、文本／图片／Markdown 预览、文件标签和代码引用。连续已结束的工具与思考步骤默认收成摘要，运行中步骤和失败保持可见；已处理审批可展开查看原记录。助手回复支持 Markdown 与代码复制，会话菜单可搜索已加载消息；引用仅加入草稿，不自动发送。桌面可在右侧工作区同时查看文件与对话，窄屏可切换查看工作区或返回对话；内置终端支持真实 Shell、Ctrl+C、尺寸变化与窗口重连。文本文件支持代码高亮、编辑、撤销重做、查找替换和显式保存；外部修改冲突会保留草稿，详见[编辑器说明](docs/editor.md)。

「工作区 → 提交」：按未暂存／已暂存查看差异，暂存或取消暂存整个文件、独立差异块或勾选的改动行，填写信息后提交暂存区内容。「工作区 → 改动」展示整个任务的差异；提交保留未暂存修改和任务基线，沿用 Git 钩子与签名。「工作区 → 历史」查看分支、上游、提交记录、文件历史和两提交差异；支持从固定提交创建本地分支，检查文件影响后切换到已有本地分支，并在核对合并状态后删除已合入的本地分支。切换要求干净工作区且无未保存草稿，保留原生会话与任务基线，详见[分支说明](docs/git-history.md)。历史中的「远程」入口提供获取／推送地址和基于本机缓存的待推送检查，区分上游与配置推送目标，隐藏地址凭据，且不连接远端。冲突组支持三方查看、逐块选择、手动编辑、单独保存与标记解决；标准 merge／rebase／cherry-pick／revert 可检查并确认继续或中止，执行前保存本地恢复副本，见 [Git 工作区说明](docs/git-workspace.md)。远程面板中的「检查推送」可独立连接真实推送目标，核对提交并显式确认单分支快进或新建推送；取消、过期和结果待核对的边界见[推送说明](docs/git-push.md)。

任务详情和远程面板的 Pull Request 入口支持 GitHub 创建预览、显式创建草稿／正式 PR 和关联已有 PR；沿用本机 gh 登录，创建结果不确定时保留待核对记录，不自动重发。详情及线上账号验收边界见 [PR 说明](docs/pull-requests.md)。

任务详情中的「分派子任务」可从父任务固定提交创建独立 worktree，选择 Agent 后分别执行、审批和验收；验收后的摘要与文件引用可回传父任务，再检查并加入父会话草稿。父会话的协作卡可直接查看子任务进展、处理请求和检查回传结果，往返恢复消息草稿与阅读位置。父子关系和结果跨重启保留，详见[子任务分派](docs/delegations.md)。

父任务还可设置同级子任务依赖并安排执行队列：确认后按验收／回传结果自动调度，并发上限 1–4，支持暂停、取消和单项停止；失败不自动重试，后台重启后暂停。详见[任务队列](docs/task-queue.md)。

「任务 → 角色与模板」支持保存职责、默认 Agent／模型及任务目标／计划，载入后可编辑并用于普通任务或子任务。角色在创建时固定，库更新不改变已有任务；角色作为普通输入，不改变权限。详见[角色与模板](docs/task-presets.md)。

当前可用流程：选择项目和 Agent → 发送任务与附件 → 查看回复和工具记录 → 处理审批 → 查看 diff、反馈或移交。会话支持重命名、归档和原生恢复；支持原生历史的 Agent 新会话默认由 Agent 保存正文；编码任务可创建 Git worktree。真实接入状态与限制见 [验收记录](docs/verification.md)，完整范围见 [开发计划](docs/development-plan.md)。

已实测 Codex CLI 与 Antigravity 的模型调用、原生会话恢复及两者之间的交接。Claude Code 的真实 CLI 已通过本地模型替身驱动的工具审批和原生恢复，云端请求仍遇到无 HTTP 响应的重试；DeepSeek Harness 已通过真实进程与本地模型替身的文件审批、停止、原生恢复及完整历史验证，云端凭据仍失效。ZCode 已通过真实 runtime 加本地模型替身的回复、文件审批、停止和原生恢复，云端请求仍返回余额不足。Pi 1.7 的真实进程与审批扩展已验证，模型服务尚未配置。WorkBuddy 国内版已有独立开发者配置、OAuth 与本机助手消息接口实现，账号联调尚未完成。豆包已增加开放平台配置、原生会话／消息／停止的开发者入口，真实账号尚待联调；ChatGPT 继续开发，不将模型 API 或应用快捷方式冒充完整接入。

在「Agent」中填写已安装 CLI 的路径，然后选择「检查连接」。检查只启动协议和临时会话，不发送模型请求；连接成功不等于账号或模型调用可用。修改路径或更新 CLI 后应重新检查。Kona 不自动安装或复制第三方运行时。

会话设置可点击“读取模型”，从 Claude Code、Codex、Antigravity、DeepSeek Harness、Pi 或 ZCode 的原生目录选择，也可手动填写；其他 Agent 暂保留文本框。默认选项沿用 Agent 自身配置。目录按当前项目读取，切换项目或 Agent 清除旧选择。ACP Agent 的模型值以它实际公布的候选为准，接受唯一的原始标识或显示名称；无法匹配或未确认选择时停止发送任务。模型输出上限、轮次请求上限和未知结束状态会显示未完成，不作为成功结果。

WorkBuddy／WorkBuddy AI 新增「账号登录」入口：通过公开 CodeBuddy CLI、独立 WorkBuddy 登录及原生会话目录运行，不需要第三方应用密钥。真实 CLI＋本地模型替身已验证两种适配器，真实 WorkBuddy 登录和模型仍待用户授权后验收，见 [原生运行兼容接入](docs/workbuddy-runtime.md)。

WorkBuddy 原有开放平台入口在「Agent → WorkBuddy → 配置与连接」。当前供用户自有开发者应用本机联调，填写 Client ID、Client Secret 和已登记的本机回调地址；密钥与令牌使用系统密钥存储加密，不回传界面。保存后手动点击「浏览器授权」，授权成功后检查在线状态、发送消息，窗口内自动更新回复并可分页查看历史；授权失效会提示重新授权。账号实测及开放平台接受 loopback 回调仍待验证；这不代表正式商业 OAuth 接入。详见 [WorkBuddy 接入边界](docs/workbuddy.md)。

已有 Codex、Claude Code、Antigravity、Pi、ZCode、DeepSeek Harness、WorkBuddy／WorkBuddy AI 会话可从侧栏「原生会话」按项目浏览并继续，关联时只保存 ID 与工作目录等索引，旧历史不复制到 Kona，关联后直接显示在主聊天区；可切换原生历史与 Kona 运行记录。Codex／Antigravity 原生恢复已用真实模型验证，Claude 验证原生记录读取；Pi 使用真实进程和本地模型替身验证恢复，ZCode 模型仍余额不足；原生模式的新消息只在后台内存显示，运行后不写 Kona 聊天正文；旧会话保留原记录，新会话也可选择同时保存 Kona 副本。详见 [原生会话](docs/native-sessions.md)。

豆包入口在「Agent → 豆包 → 配置与连接」，使用自有开放平台应用及用户 OAuth，原生记录由豆包工作保存。当前已实现配置、会话列表／创建、历史读取、发送和定向停止的轮询流程，用户尚未创建应用，真实联调未进行。详见 [豆包接入说明](docs/doubao.md)。

会话「··· → Skills 与 MCP」可查看本机 Skills、MCP 配置和扫描来源，搜索、刷新、取消及按需阅读 Skill 原文。基于 SkillBuddy main 的规则，明确显示 Pi／WorkBuddy 的启动限制；配置发现不代表已加载或连接，支持可写用户／项目来源的 MCP 新增、编辑、移除和启停，以及 Skills 新建、目录导入、编辑、启停和移除；变更均有预览、版本检查及恢复记录。角色可固定所需能力名称，已有 Codex 进程可核验原生 Skills／MCP 状态和工具列表。插件、系统和原生只读来源保持只读。详见 [Skills 与 MCP](docs/agent-capabilities.md)。

每轮执行可检查文件版本、结束快照、命令依据和原生回复；人工验收另存审阅时的文件版本，支持重启后读取和保存副本。范围与存储限制见[每轮结果与验收记录](docs/run-results.md)。

选择 Agent 后可就近补齐程序与登录，返回原草稿或任务目标；模型验证按需进行。已支持独立 CLI 安装、加密 API 服务和固定会话账号，见[账号与安装](docs/agent-profiles.md)。见[Agent 接入流程](docs/agent-setup.md)。

## 本地开发

要求 Node.js >= 22.13、pnpm，以及 Buddy UI 和 SkillBuddy 的本地仓库（SkillBuddy 核心保持干净的 main）：

```text
code/
├── ai/
│   ├── apple-ui/
│   └── kona/
└── konnga/
    └── skill-buddy/
```

首次安装：

```sh
pnpm --dir ../apple-ui install
pnpm --dir ../../konnga/skill-buddy install
pnpm install
pnpm buddy:build
pnpm dev
```

`@buddy-ui/core`、`tokens`、`vue`、`agent` 在 package.json 中使用 `link:../apple-ui/packages/...`。pnpm 在 node_modules 中创建真实软链接，不发布 npm、不复制组件源码，也不添加全局 link。

开发时，Vite 将 JS/SFC 与样式入口指向软链接包的源码，组件修改可热更新；Vue runtime 通过 dedupe 统一。`pnpm dev` 同时监视 main／preload 的模块变化：后台或原生接口改动后重新构建并重启 Electron／重载 preload，避免新界面继续调用旧接口。组件库增删第三方依赖后，在 apple-ui 运行 pnpm install，必要时重启 Kona。

`pnpm build` 先构建 Buddy UI 及 SkillBuddy core，再从实际 exports 构建 Kona；开发源码别名不会进入生产构建。构建输出为 `out/`。`pnpm package` 将已打包依赖与界面放入独立产物；安装版无需相邻的 Buddy UI 或 SkillBuddy 源码。当前只实测 macOS Apple Silicon，发布签名、公证和其他系统验收尚未完成。

## 命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动桌面开发环境 |
| `pnpm dev:renderer` | 仅启动浏览器预览，原生项目选择器不可用 |
| `pnpm buddy:check` | 验证四个包均软链接到指定仓库 |
| `pnpm verify:buddy-hmr` | 真实 Electron／Vite 验证链接组件热更新及草稿保留，临时修改 BButton.vue 后恢复；勿与同文件编辑并行 |
| `pnpm skillbuddy:build` | 校验本地 main 并构建共享能力发现核心，记录来源提交与哈希 |
| `pnpm verify:capability-management` | Electron 验证 Skills／MCP 管理、目录导入、完整恢复与三种布局 |
| `pnpm verify:capability-runtime` | 真实 Codex 与隔离本地 MCP 验证管理结果、连接／工具清单、Skill 停用与恢复；不调用模型或工具 |
| `pnpm verify:mcp-configuration` | Electron 验证 Codex 项目 MCP 预览、应用、冲突拒绝和重启后恢复 |
| `pnpm verify:mcp-config-native` | 真实 Codex CLI 在隔离项目读取启停与恢复结果，不连接 MCP 或模型 |
| `pnpm verify:capabilities` | 真实 Electron 验证只读 Skills／MCP 发现、脱敏、取消和正文版本检查，不执行 Agent 或 MCP |
| `pnpm buddy:build` | 构建 Buddy UI 包及其依赖 |
| `pnpm notes:check` | 检查开发决策记录的格式、链接与归档基线 |
| `pnpm check` | 链接校验、类型检查、运行时测试与生产构建 |
| `pnpm verify:run-results` | Electron 验证每轮快照、执行依据、验收版本、导出及强制退出恢复；Agent 协议使用替身 |
| `pnpm test` | 持久化、迁移、协议审批、文件与附件边界测试，不调用模型 |
| `pnpm verify:claude-runtime` | 真实 Claude CLI 与本地模型替身验证多块输出、实际文件写入审批与原生恢复，不调用云端模型 |
| `pnpm verify:doubao-ui` | 隔离 Electron 中验证豆包会话／消息／停止界面，使用合成授权与 HTTP |
| `pnpm verify:workbuddy-ui` | 隔离 Electron 验证 WorkBuddy 已授权消息界面，使用合成授权／HTTP，不调用供应商 |
| `pnpm verify:desktop` | 在隐藏 Electron 窗口与临时目录验证桌面流程；使用明确标注的协议替身 |
| `pnpm verify:titlebar` | 真实 Electron 窗口尺寸、原生按钮位置、拖动区域及桌面／深色／窄屏弹窗检查；不请求模型 |
| `KONA_PI_BINARY=/path/to/pi pnpm verify:pi-history` | 真实 Pi／SDK 与本地模型替身验证原生历史和恢复，未调用云端模型 |
| `KONA_ZCODE_BINARY=/path/to/zcode pnpm verify:zcode-history` | 临时 ZCode 会话库验证真实冷读取与原生 ID 恢复，模型结果单列 |
| `pnpm verify:zcode-runtime` | 真实 ZCode／本地模型替身验证回复终态、写入审批、停止与原生恢复；临时配置及会话库，不调用云端模型 |
| `pnpm verify:dsh-history` | 真实 DSH 运行时、合成压缩历史验证只读查询、原文件不变、关联和同 ID 恢复，不调用模型 |
| `pnpm verify:dsh-runtime` | 真实 DSH 加本地模型替身验证写入允许／拒绝／停止、原生恢复和退出后的完整历史，不调用云端模型 |
| `pnpm verify:dsh-retention` | 真实 DSH＋本地模型替身，验证后台保留进程时的原生历史、正文不落盘及重启恢复 |
| `pnpm verify:antigravity-retention` | 真实 Antigravity 模型验证后台保留进程时两轮原生历史与重启恢复；会消耗模型额度 |
| `pnpm verify:model-catalogs` | 真实六类 CLI 的模型目录读取；Pi 使用临时模型配置，ZCode 使用临时会话库，不发送模型任务 |
| `pnpm verify:model-check` | 真实 Codex／Antigravity 的默认模型检查；会发送短消息，使用原生配置 |
| `pnpm verify:model-check-ui` | Electron 中检查模型验证状态、取消和窗口重连，使用协议替身 |
| `pnpm verify:acp-config` | 真实 DSH／Antigravity 的模型候选、配置选择和原生 ID 恢复，不发送模型请求 |
| `pnpm verify:additional-history` | 真实 Antigravity／Claude 的原生历史验收，分别记录模型回复与历史读取结果 |
| `pnpm verify:codex-history` | 真实 Codex 两轮短任务验证已有会话列表、原生历史与关联后恢复；会消耗模型额度 |
| `pnpm verify:codex-runtime` | 真实 Codex 模型在临时项目验证命令审批允许／拒绝、文件效果和启动中停止；会消耗模型额度 |
| `pnpm verify:review-feedback` | 真实 Codex 模型依据行级批注修改临时 worktree，验证片段变化后的定位与原目录不变；会消耗模型额度 |
| `pnpm verify:codex-permissions` | 在测试进程临时启用 request_permissions，验证真实模型的本轮只读授权／拒绝；会消耗模型额度，结果单独记录 |
| `pnpm verify:codex-permissions-fixture` | 真实 Codex 权限工具加本地 Responses 模型替身验证本轮授权及拒绝，不调用云端模型 |
| `pnpm verify:codex-mcp-form` | 真实 Codex、测试 MCP 服务与本地模型替身验证表单提交／拒绝和数据类型，不调用云端模型 |
| `pnpm verify:upgrade` | 真实 Electron 界面验证旧后台忙时保留、停止后自动升级及历史恢复，Agent 使用协议替身 |
| `pnpm verify:workspace` | 真实 Electron 验证统一工作区、计划和代码草稿、复审批注及重启恢复、键盘标签与桌面／窄屏／深色，Agent 输出使用协议替身 |
| `pnpm verify:three-column` | 真实 Electron 验证默认三栏、拖动／键盘调宽、侧栏收起、布局记忆与桌面／平板／窄屏切换，Agent 输出使用协议替身 |
| `pnpm verify:browser` | 真实 Electron WebContentsView＋HTTP 页面验证内置浏览、导航、隔离、链接草稿、弹窗与桌面／深色／窄屏 |
| `pnpm verify:tasks` | 真实 Electron 中验证任务创建、计划、审批入口、人工验收、继续修改和重启恢复；Agent 为协议替身 |
| `pnpm verify:tasks-live` | 真实 Codex 模型在独立 worktree 验证任务执行、原生历史与人工验收状态，不复制原生正文 |
| `pnpm verify:terminal-upgrade` | 真实 PTY 保留旧后台，显式结束后升级，不自动重放命令 |
| `pnpm verify:terminal` | 真实 Electron／PTY 验证交互输入、Ctrl+C、尺寸变化、重连、文件分屏和显式终止 |
| `pnpm verify:editor` | 真实 Electron 验证编辑保存、Git 暂存不变、冲突处理、草稿保留、退出保护和桌面／窄屏／深色 |
| `pnpm verify:files` | 真实 Electron 验证目录／文件／图片预览、代码引用、Markdown 安全和消息搜索 |
| `pnpm verify:task-presets` | 真实 Electron／SQLite／Git＋协议替身验证角色模板、过期草稿、任务／子任务快照、归档与恢复 |
| `pnpm verify:task-presets-runtime` | 真实 Codex＋本机 Responses 替身核对固定角色输入；KONA_PRESET_MODEL=live 使用配置云端模型 |
| `pnpm verify:task-queue` | 真实 Electron／Git／SQLite＋协议替身验证依赖、队列确认、并发上限、暂停／取消与重启 |
| `pnpm verify:task-queue-runtime` | 真实 Codex＋本机 Responses 替身验证队列；设置 KONA_QUEUE_MODEL=live 可核对配置的真实云端模型 |
| `pnpm verify:delegations` | 真实 Electron／SQLite／Git＋协议替身验证分派预览、独立目录、子任务验收、结果回传和父草稿保留 |
| `pnpm verify:delegations-live` | 真实配置 Agent 在两个测试 worktree 中执行并验证文件、原生历史、显式验收／回传和重启恢复 |
| `pnpm verify:pull-requests` | 真实 Electron／SQLite／Git 与明确 GitHub 协议替身验证 PR 预览、一次创建、关联与重启恢复 |
| `pnpm verify:github-cli` | 指定官方 gh 路径后，以隔离 TLS API 验证真实 CLI 请求格式、正文与断连不重发，不代表线上账号验收 |
| `pnpm verify:git-push` | 真实 Electron＋本地 bare 远端验证连接检查、单次确认、快进／新建推送、钩子／过期／锁与桌面布局 |
| `pnpm verify:git-remotes` | 真实 Electron＋只读 Git 命令限制验证远程地址隐藏、三角工作流、待推送分页／未知状态／过期保护及固定提交详情 |
| `pnpm verify:git-history` | 真实 Electron＋Git 验证分支／上游、worktree、历史分页搜索、merge 父节点、版本比较及只读不改盘 |
| `pnpm verify:git-delete` | 真实 Electron＋Git 验证已合入分支删除、未合入／占用／过期／外部锁拒绝、取消不删除及草稿保留 |
| `pnpm verify:git-operations` | 真实 Electron＋Git 验证原生继续／中止、恢复副本、下一处冲突及检查／确认／取消、草稿／过期／锁／钩子保护 |
| `pnpm verify:git-conflicts` | 真实 Electron＋Git 验证三方冲突编辑、独立保存／解决、草稿／过期／锁保护及 merge／rebase 来源 |
| `pnpm verify:git-lines` | 真实 Electron＋Git 验证单行／跨块选择、Space／Shift、暂存／取消暂存、过期保护与精确提交 |
| `pnpm verify:git-branches` | 真实 Electron＋Git 验证分支创建、切换前检查、过期／未提交／跨会话草稿保护、切换后文件刷新与任务基线保留 |
| `pnpm verify:git-workspace` | 真实 Electron＋Git 验证文件／块暂存、取消暂存、选块提交、部分 index、过期状态与钩子失败，包含桌面／窄屏／深色 |
| `KONA_PI_BINARY=/absolute/path/to/pi pnpm verify:pi` | 使用真实 Pi 1.7+ 进程和本地模型替身验证允许／拒绝实际文件写入，不调用云端模型 |
| `pnpm package` | 在当前平台生成本地安装产物，不上传或发布 |
| `pnpm verify:codex-private-input` | 真实 Codex＋本地模型替身，验证合成私密回答的提交／跳过／停止和 Kona 不保存输入值 |
| `pnpm verify:private-input-ui` | 真实 Electron＋协议替身，检查密码框、草稿生命周期与桌面／窄屏／深色 |
| `pnpm preview` | 启动已构建的桌面应用 |

## 边界

`src/main` 管理窗口、后台连接与 WorkBuddy／豆包的本机开发者凭据及 OAuth 网关；`src/preload` 暴露具名接口；`src/renderer` 使用 Buddy UI。`src/service` 在独立进程中持有 SQLite 和 Agent 子进程，客户端通过经过认证的本机连接访问。组件库不包含模型调用、登录或调度。

桌面窗口关闭后 CLI 后台仍可运行，再次打开可接回审批与输出。构建更新时先等待旧后台空闲再安全切换；仍有任务时保留停止与审批能力，暂停创建新任务。网络断开不会自动重发消息。WorkBuddy 任务由供应商应用持有；关闭 Kona 会结束本地授权监听，不宣称停止 WorkBuddy 任务。数据默认位于 Electron 的 Kona 用户数据目录，macOS 为 `~/Library/Application Support/Kona/`；`KONA_HOME` 可指定独立测试目录。数据库、后台日志、附件和 worktree 分开存放。CLI 沿用本机登录与配置，Kona 不复制其凭据。

Pi 接入显式加载 Kona 的审批扩展，允许读取工具，其他工具每次询问；不加载外部 extensions 与 MCP，以避免绕过确认。Pi 的模型与技能配置仍由 Pi 管理。ZCode 的 `build` 模式在新建和恢复时都需确认，历史快照不重复插入 Kona 对话。

附件保存为本地副本，通过文件路径交给 Agent 按需读取，并遵循其权限规则；每个文件最多 10 MB，每条消息最多 10 个、合计 30 MB。不是所有 Agent 都能解释所有文件格式。worktree 从当前 Git 提交创建，不包含原目录未提交改动；归档会话保留文件与分支。同一工作目录同时只运行一个 Kona 会话，独立 worktree 可并行。

在“改动”面板点击原／当前行号可添加代码批注，Shift 点击或“选择范围”可选同一差异块的多行。批注跨文件汇总后加入原会话的聊天草稿，再由你发送。未发送批注在本次窗口内保留。每批最多 20 条，单条最多 200 行。只有完整且格式有效的差异块支持行级选择。

点击消息草稿上方的文件和行号可跳回「改动」面板。差异一致时定位到原侧或当前侧的行号，差异改变或文件消失时显示批注时的原片段。「返回草稿」将焦点移回消息框。

发送后，仍保留原引用的批注会出现在「改动 → 复审批注」，重启应用后仍可查看。展开原审阅片段可以核对当时的代码，也可以打开对应的当前文件。行号对应原审阅片段，由用户手动标记已解决或重新打开。原生历史模式下，Kona 本地保存复审所需的原片段和实际发送的建议，完整对话仍由 Agent 保存。

## 开发决策

重要方案、备选方案与取舍保存在 [Agent Notes](.agents/notes/README.md)，按提案、已实施、否决与冻结历史区分。它用于仓库开发，不是产品会话历史或用户记忆；尚未实现的 Agent 接入仍是提案。

最初十个 Agent 目标的当前状态、验收证据和剩余依赖集中在 [当前交付与验收缺口](docs/readiness.md)。

Agent 设置中的“检查连接”只做协议握手；“验证默认模型”会主动发送一条测试消息，可能消耗模型额度。45 秒未完成、错答或需要工具／补充信息时均不通过，可随时取消；切换窗口后仍能查看或取消。Kona 只保留验证结果和时间，原生 Agent 可能保留测试会话。该检查使用独立目录和默认模型，不代表具体项目的覆盖配置、所有工具或其他模型均可用。

模型目录仅返回名称和原始标识，不复制 API Key。读取会短暂启动运行时；Claude 不保存探测会话，Codex 使用临时 thread，Pi 不保存会话，ZCode 使用延迟持久化会话，ACP 需要初始化空原生会话并关闭，供应商可能保留空会话元数据。实际模型可用性仍由原 Agent 的账号、额度与配置决定。

ZCode 模型选择同时提交它原生声明的默认推理等级；恢复相同模型时沿用当前有效等级。无法确认设置时不发送任务。ZCode 目录验证基于社区分发的真实 runtime，并非官方桌面分发验收。

Codex 发出额外权限请求时，Kona 展示准确的读写范围、网络范围和本轮有效期，使用“允许本轮权限”确认；不授予整个会话的权限。拒绝、停止或无法识别的权限范围返回空授权。Kona 不替用户开启 `request_permissions_tool` 实验特性。当前通过真实 CLI 加本地模型替身的协议验证，云端专项调用未在时限内完成。

Codex 的标准 MCP 表单可在会话中填写文本、数字、布尔值、单选和多选。提交前与后台均检查约束，选项标签不会替换原始值；拒绝、停止和过期不会提交草稿。URL 授权、嵌套表单、未识别约束以及没有当前轮次关联的请求暂不支持。Kona 不自动添加或配置 MCP 服务，使用原生 Codex 的现有设置。

Codex 原生问题标记为私密输入时，使用密码框填写。提交、跳过、请求过期或切换会话都会清空草稿；答案仅交给当前请求，不复制进 Kona 历史、不缓存重放。Codex、模型及其工具仍可能使用或保留答案，之后的 Agent 输出遵循所选历史保存方式。Kona 不自动开启 Codex 的问题工具实验特性；真实运行时与本地模型替身的验证不等同云端模型验收。
