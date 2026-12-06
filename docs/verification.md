# Kona 验收记录

核查日期：2026-12-06；环境：macOS Apple Silicon。这是当前证据边界，不代表整个开发目标完成。后台与界面使用独立临时数据，模型测试只发送短任务与自行生成的测试文件。

## 总览活动与阻塞处理

2026-12-06 完成当前工具／命令、文件改动、待回答问题、明确重试和运行失败摘要，并接入总览移交入口、其他待处理展开以及返回位置和焦点恢复。摘要绑定当前会话与运行，已处理请求、已结束工具和停止的运行不再作为活动显示。原生正文不新增持久化，失败摘要在后台内存有界保留；私密交互后的活动使用通用提示。

`pnpm check` 272 项测试全部通过，链接、类型与生产构建通过，日志 `work-activity-check.log`。专项测试覆盖工具更新、文件证据、请求撤销、输出／思考正文隔离、私密交互、重试、并行运行、停止、旧轮次和重启后的摘要边界，以及移交的前端可用性约束。

`pnpm verify:work-activity` 通过真实 Electron、preload、后台、SQLite 和独立协议替身进程，验证请求目标与工具摘要显示、摘要搜索、多个请求展开和精确问题定位、回答一项保留另一项、审批与移交时另一 Agent 继续运行、单独停止、源会话绑定和新 Agent 启动，以及返回后的筛选／滚动位置／焦点／草稿保留。桌面、深色和 390 像素截图已查看；协议替身只作为界面与后台流程证据。

`pnpm verify:work-activity-live` 使用真实安装的 Codex 和配置模型，在临时目录的 ephemeral 会话实际执行一次只输出固定标记的 Node 命令。真实运行事件进入同一个摘要生成器，运行时显示命令，工具及回复结束后摘要清除。记录为 `work-activity-live.json`；这项没有启动 Electron，也不代表其他 Agent 的模型验证。

Agent Notes 37 条格式与本地链接检查通过；仓库尚无 Git HEAD，归档不可变性未核验。范围与当前行为见[工作总览](work-overview.md)。

## 每轮文件、执行依据与验收记录

2026-12-06 已实现[每轮结果与独立验收记录](run-results.md)，schema v12 保留文件版本、可用内容副本、原生引用及结构化工具事实。旧快照不随当前文件变化；人工在运行后修改的文件保存在独立验收记录，任务状态与记录同时提交。

`run-results.json` 通过真实 Electron／preload／后台／SQLite、实际文件和本地命令验证，Agent 协议使用替身，保存对话框的目的地选择由测试模拟。覆盖不同轮次文件、真实命令退出码、原始输出／回复匹配、非 Git 文件变化拒绝接受、旧快照准确导出、6 MB 二进制导出、历史选择和验收版本重启恢复；审批期间 SIGKILL 后运行标为失败、报告为中断、未结束工具为未知、旧审批失效，已接受内容仍可读取。桌面、深色和 390 像素窄屏已查看，另检查窄屏快照预览；不代表移动真机。

`tests/run-results.test.ts` 六项回归通过，覆盖事务失败回滚、不完整采集不虚构新增／删除、私密交互不复制文件内容、跨运行隐私继承、采集后文件变化拒绝验收、冲突启动互斥、关闭等待验收、结束采集期间停止仍为 cancelled、超过 50 次运行的分页和外部游标拒绝。新增功能没有以协议替身宣称真实 Agent 接入。

真实 `tasks-live.json` 通过配置的 Codex 模型，实际写入隔离 worktree，取得命令退出码及快照，人工验收后重启核对原生回复和准确文件内容，native items 为零。真实 `delegations-live.json` 的 Codex 与 Antigravity 同时在各自 worktree 写入并检查内容，分别生成快照／验收记录、显式回传，后台重启保留引用，父任务没有被自动执行、合并或接受。

完整 `pnpm check` 272 项通过；最终界面修复后类型检查、生产构建和 `verify:work-overview`、`verify:tasks`、`verify:workspace` 通过。总览回归发现并修复了接受后立即继续修改时的刷新／按钮时序问题：同轮背景读取不再短暂禁用验收动作，刷新调用等待共同的最新结果后恢复草稿焦点。`pnpm notes:check` 37 条格式与本地链接通过；尚无 Git HEAD，归档不可变性没有验证。

额外默认模型检查记录于 `current-extra-models.json`：Claude 超时、DeepSeek Harness 调用未完成；默认发现没有 Pi／ZCode 执行路径。WorkBuddy 国内／国际真实登录、豆包真实授权及 ChatGPT 普通 Chat／Work 接口仍未完成。详见[当前验收盘点](readiness.md)。

## 多 Agent 工作总览与结果路径

2026-12-06 完成项目分组导航、执行／待处理／队列总览、目标直接执行、结果检查与继续草稿。范围与设计走查见[工作总览](work-overview.md)，普通会话、任务、原生历史和人工验收仍沿用各自语义。

`work-overview.json` 使用真实 Electron、preload、后台、SQLite 和两个协议替身进程，验证不同项目与 Agent 的并行状态、限定会话的停止、定位原审批、运行中草稿编辑且 Enter 不发送、按项目／Agent 筛选和返回恢复、最近会话／项目与视图恢复、后台重启后的停止／完成元数据；另验证只填写目标后立即执行、文件预览返回结果、结果页提交验收／接受、继续修改回到有焦点的原草稿。桌面、深色和 390 像素结果布局已查看，操作可见且页面无横向溢出。协议替身不作为模型接入证据。已有 `verify:workspace` 与 `verify:tasks` 回归通过；任务脚本改为按「目标与计划」定位，避免新增结果按钮后的名称歧义。

真实 `tasks-live.json` 重新通过配置好的 Codex 模型、独立 Git worktree 和原生历史：按要求实际修改 `result.txt`，源目录保留原内容，成功结束不自动接受，经明确验收后接受，重启仍保留任务和原生关联，native 正文未写入 Kona items 表。

真实 `delegations-live.json` 重新通过 Codex 与 Antigravity 同时执行，各自在独立 worktree 写入准确内容并核对，读取各自原生历史，人工验收后显式回传文件与摘要，父任务不自动执行或接受；后台重启保留结果引用。UI／协议、真实模型和文件语义分别报告，没有开展真人可用性测试。

该阶段 `pnpm check` 262 项全部通过；Agent Notes 36 条格式与链接检查通过，仓库尚无 Git HEAD，归档不可变性未核验。Buddy UI 新增可选运行中草稿编辑，其组件与默认行为测试通过；本地软链接和生产 exports 构建通过。

Buddy UI 的 `pnpm check`、独立 tarball／源码消费与生产构建通过。全量功能浏览器回归初次 563 项通过、33 项 Chromium 示例交互失败；补充异步示例挂载就绪检查并按原并发设置复查后，33 项全部通过。源码消费端浏览器 22 项通过。输入框视觉比较的四项基准仍有尺寸差异：桌面从基准 776px 变为当前 690px，窄屏从 366px 变为 342px；实际图已查看，未更新基准，不宣称全部视觉基准通过。

本轮汇总、分次日志与证据保存在 `.verification/core-workflow.json` 和 `core-workflow-*.log`，UI 与真实模型报告单独保留。

## macOS 标题栏融入工作台

2026-12-06 完成原会话最后要求的原生标题栏移除：Electron 使用 `titleBarStyle: hidden`，保留系统关闭／最小化／全屏按钮，按钮位置为 `{ x: 16, y: 28 }`。会话、总览和任务页眉配置拖动区域，交互控件排除拖动；窄屏页眉与侧边弹窗为按钮预留空间，底部弹窗保持 Buddy UI 的正常顶部间距。其他平台保留原生窗口外壳，未作为本次 macOS 验收结果。

`pnpm check` 261 项测试全部通过，日志 `titlebar-resumed-check.log`；Agent Notes 35 条格式与链接检查通过，仓库仍无 Git HEAD，归档不可变性未核验。`titlebar.json` 使用真实 Electron 窗口、preload 和后台，核对内容边界与窗口边界完全相同，没有额外原生标题栏高度；保留 contextIsolation／sandbox 且 nodeIntegration 为 false。实际将窗口调整为 390 像素，检查三个页眉、导航／Agent／角色侧边弹窗和会话设置底部弹窗的布局、按钮交互、无横向溢出，以及系统最小化／恢复。浅色、深色和窄屏截图已查看。专项测试初次使用新会话中不存在的「工作区」按钮和角色弹窗的重复「关闭」名称，修正为实际控件与页眉作用域后通过，未更改产品行为来适配测试。

`titlebar-workspace.log` 与 `titlebar-desktop.log` 记录已有工作区和完整桌面流程回归通过，包含草稿、代码引用／批注、键盘标签、审批、停止、原生历史和后台重连；Agent 输出使用明确协议替身，不请求模型。电脑控制工具确认原生关闭／最小化／全屏按钮在可访问性树中，实际导航点击有效；拖动输入没有改变窗口边界，`titlebar-native-input.json` 的 `nativeInteraction` 单列结果，因此未将物理拖动记为实测通过。当前拖动区域验证仅覆盖实际渲染样式与控件排除规则。

共享仓库另一会话同步更新总览／任务／结果界面后，再次运行 `pnpm check`，最终 262 项全部通过，日志 `titlebar-final-shared-check.log`。当前源码的 `verify:titlebar` 与 `verify:work-overview` 再次通过。最终包使用相同打包脚本和配置，仅将临时 stage 与输出目录改为独立路径，避免覆盖另一会话的包；交付位置为 `release/titlebar/Kona-0.1.0-mac-arm64.zip`。包内 `verify:titlebar`、`verify:work-overview`、`verify:workspace`、`verify:desktop`、`verify:upgrade` 五组全部通过，日志 `titlebar-final-package-*.log`。`titlebar-package-integrity.json` 核对 29 个生产输出、16 个原生 PTY 文件、SkillBuddy 许可和 ZIP／ASAR 内容一致，165 个源码／构建文件与最终清单一致，构建标识 `111c26a1bc1ba173f84f4f8a`。包内浅色、深色、窄屏画面已查看；包仍未签名或公证。

## Skills／MCP 完整本机管理与原生核验

2026-12-05 基于 SkillBuddy main `2bf11b9a144a032ae0307bdd1af5fa2b9d7af8ce` 扩展可写用户／当前项目来源：MCP 新增／编辑／移除与支持的原生启停；Skills 新建、目录导入、正文编辑、启停／移除；完整资源恢复记录、角色所需能力固定引用，以及已有 Codex 进程的原生清单核验。插件／系统和只读原生来源保持只读，OAuth 托管／市场下载安装未作为本地管理的隐式行为。详见[能力说明](agent-capabilities.md)。

`capability-management.test.ts` 十组使用真实文件／SQLite／Git与明确的协议替身，覆盖不存在文件的创建、TOML／JSON 字段和秘密保持、MCP 增删改及重启恢复；Skill 二进制和脚本资源导入但不执行、正文局部编辑、禁用／启用、完整目录删除恢复；链接只移动引用并保持目标有效；预览取消、伪造来源、路径穿越、执行型 frontmatter、软链祖先／嵌套链接、同字节替换与跨会话恢复拒绝；私有 HMAC 备份篡改拒绝；已接受任务阻止写入；角色引用按任务固定，缺失要求在 Agent 启动前失败；已有 Codex 清单只返回名称／状态／工具名，原始描述／地址不回显，核验期间不允许新的任务发送。

`capability-management.json` 使用真实 Electron/preload/后台，验证 Skills 新建／编辑／停用、含脚本资源的目录导入、项目与用户来源、MCP 新增／编辑／移除、表单原命令留空以保留秘密、重启恢复记录与完整文件恢复、不存在 Agent 进程时明确拒绝核验。界面显示平台可支持的传输，并提示 Codex 环境引用不能重命名。初测发现 Vue 响应式资源数组无法跨 Electron structured clone，改为传普通数组；删除后自动扫描期间的测试检查改为等待清单更新。浅色／深色／390 像素窄屏已查看。

`capability-runtime-native.json` 使用真实 Codex CLI 0.172.0 app-server、隔离 CODEX_HOME／可信 Git 项目和真实本地 stdio MCP 服务。MCP 由 Kona 的管理 API 新建；原生 skills/list 找到项目 Skill，mcpServerStatus/list 返回 `connected` 和 `read_status` 工具；服务实际收到 initialize、notifications/initialized、tools/list、resources/list、resources/templates/list。随后通过 Kona 停用／恢复 Skill，原生 forceReload 分别不再列为启用／重新列为启用。无 tools/call 或模型请求。这证明此接口真实加载与发现，不代表所有服务认证或任意工具调用成功，也不将其他 Agent 标为运行核验通过。

最终 `pnpm check` 259 项测试全部通过，日志 `capability-management-resumed-check.log`；包含配置写入期间阻止模型验证、模型目录查询和 Agent 连接检查的回归。`pnpm notes:check` 35 条记录通过，仓库尚无 Git HEAD，因此未核验归档不可变性。真实 Codex 核验与开发版桌面操作链再次通过，日志分别为 `capability-management-resumed-native.log` 和 `capability-management-resumed-ui.log`。

最终 macOS arm64 安装包通过 `verify:capability-management`、`verify:capabilities`、`verify:mcp-configuration`、`verify:task-presets`、`verify:upgrade` 五组回归，日志 `capability-management-package-*.log`。打包版管理表单的浅色、深色和 390 像素窄屏已查看，操作可见且无横向溢出。`package-integrity.json` 核对 29 个生产输出、16 个原生 PTY 文件、SkillBuddy 许可和 ZIP／ASAR 内容一致；160 个源码／构建文件与最终清单一致，构建标识 `badea0cebf964882e620b5c8`。包独立运行，不依赖相邻 Buddy UI／SkillBuddy 源码。安装包仍未签名或公证，Windows／Linux 未实测。

## Codex 项目 MCP 启停与恢复

2026-12-05 在 MCP 条目增加显式启停检查，限定当前会话目录的 `.codex/config.toml`。复用 SkillBuddy main TOML codec，完整解析结果深比较确保只改变选中 enabled；两分钟预览绑定会话、文件内容与身份，单次应用。写入前保存权限受限的完整恢复副本及 receipt，重启后可检查恢复，当前文件变化时拒绝覆盖。不编辑密钥、不启动 MCP，不新增数据库 schema。详见[能力配置说明](agent-capabilities.md)。

`mcp-configuration.test.ts` 八组使用真实 Git、文件、SQLite 和明确的 Agent 协议替身，覆盖 LF／CRLF／inline TOML、注释与未知字段保持、预览脱敏且无写入、显式写入与精确恢复、Git index／HEAD／文件权限／原生 ID 不变；单次计划、取消和过期、跨会话拒绝、同字节文件替换与外部修改、软链／硬链／不可写文件／不安全恢复目录；备份与 receipt 篡改拒绝、默认 enabled 的省略状态精确恢复、只允许当前项目作用域；Agent／终端／已验收任务阻止，写入使待审任务重新进入进行中；空闲 Codex 在下一次发送才重新初始化并按原生 ID resume。日志 `mcp-config-tests.log`。新增重启测试最初未给临时 CLI 复制件添加执行权限，修正后通过。

`mcp-configuration.json` 使用真实 Electron/preload/后台/Git，验证取消不写入、预览不显示凭据、外部编辑后应用拒绝、明确启用与私有备份、重启后从恢复列表精确恢复，未保存编辑器草稿阻止应用且草稿保持，以及不启动 Agent。会话对象刷新曾使配置面板意外关闭，改为监听 open／会话 ID／cwd 的独立 getter 后回归通过。桌面浅色、深色及 390 像素窄屏已查看，操作可见且无横向溢出。

`mcp-config-native.json` 使用实际安装的 Codex CLI 0.172.0，隔离 CODEX_HOME 和 trusted Git 项目：`codex mcp get --json` 在修改前读到 disabled，预览后仍 disabled，明确应用后 enabled，恢复后 disabled；完整文件字节恢复，MCP 命令执行哨兵未触发，没有请求模型或改变真实用户配置。这验证配置被真实 CLI 解析，不代表 MCP 服务连接、认证或会话工具加载成功。

全量 `pnpm check` 249 项通过，日志 `mcp-config-check.log`；共同工作区并行更新待处理列表筛选后也已通过 249 项，日志副本 `mcp-config-shared-final-check.log`。Agent Notes 33 条通过，仓库仍无 Git HEAD，归档不可变性未核验。并行 UI 改动完整保留。打包回归首次遇到加载状态与成功提示同时存在的选择器歧义，改为定位正文状态提示；只读扫描有时在取消前已完成，检查改为同时接受请求取消或已完成扫描的缓存被撤销，后台取消边界仍由专项单元测试覆盖。

最终 macOS arm64 包通过 `verify:mcp-configuration`、`verify:capabilities`、`verify:editor`、`verify:upgrade` 四组回归，日志 `mcp-config-package-*.log`。打包版启停预览浅色、深色、390 像素窄屏已查看。`package-integrity.json` 核对 28 个生产输出、16 个原生 PTY 文件及 SkillBuddy 许可与 ASAR／ZIP 逐字节一致，154 个源码／构建文件与共同工作区最终清单一致；构建标识 `5d897a6ff2532eb73b2bb3cb`。安装包仍未签名、公证，Windows／Linux 未实测；无真实用户配置写入或 MCP 连接测试。

## Skills／MCP 只读发现

2026-12-05 新增会话「··· → Skills 与 MCP」，基于本地 SkillBuddy main `2bf11b9a144a032ae0307bdd1af5fa2b9d7af8ce` 的平台规则、来源与 MCP codec。Skills 元数据在捕获文本上使用严格 YAML 解析；不执行上游可执行 frontmatter 引擎，不递归读取附属资源。运行时加载与 MCP 连接均未验证，所有结果明确标记为磁盘候选；Pi／WorkBuddy 的 Kona 启动限制单列。详见[功能说明](agent-capabilities.md)。

`agent-capabilities.test.ts` 六组专项使用临时真实文件、Git/worktree、独立扫描进程及明确 Agent 审批替身，覆盖用户／项目／插件／系统来源、停用文件与停放链接、断链、同名差异、无效／超大／非 UTF-8／FIFO、可执行 frontmatter 与 YAML 别名膨胀拒绝；MCP 命令／参数／URL／Header／环境值不回传且可执行命令哨兵不触发，敏感值改变使扫描版本变化；Claude／WorkBuddy 自定义目录及 fallback 文件、Codex bearer 引用缺失、不可用平台提示；数量上限、并发名额、启动前取消、清单 ID／会话／版本／内容／链接目标绑定；已验收任务、原生 ID 和待处理审批在扫描前后保持一致。日志为 `capabilities-tests.log`。

`capabilities.json` 使用真实 Electron、preload、后台和合成本机配置，未启动 Agent 或 MCP：验证菜单、搜索、Skill 原文按文本显示、脚本及远程图片不执行、凭据值不进入面板、来源缺失提示、过期正文拒绝、刷新与取消、关闭后清理缓存、没有任务／会话正文写入，以及 contextIsolation／sandbox。浅色、深色、390 像素窄屏已查看，无横向溢出。初次脚本把现有 session 方法误写成 sessionDetail，修正脚本后通过。

`capabilities-native.json` 另用源代码扫描进程读取真实本机配置；八个平台入口均完成，Codex 发现 35 个 Skill／2 个 MCP，Claude 4／0，Pi 16／0，WorkBuddy 14／1，WorkBuddy AI 4／0，其余当前目录范围无条目。五类实际存在的 Skill 原文已读取；WorkBuddy 有一个无法解析的 Skill，保留为可见错误。每个平台重复扫描前后配置／Skill 文件内容哈希一致，报告仅保存计数与策略，不记录真实密钥或 Skill 正文。这是只读文件证据，不是原生实际加载、认证或工具调用证据。

最终 `pnpm check` 共 241 项通过，日志 `capabilities-check.log`；首次最终全量运行遇到并行代码审阅改动返回 SQLite 空原型对象的断言失败，对应会话修正后定向与完整回归均通过，本轮未覆盖或回退并行改动。能力发现自身不新增数据库表；共同工作区当前 schema v11 包含并行的代码审阅持久化。

macOS arm64 打包版 `verify:capabilities`、`verify:task-presets`、`verify:task-queue`、`verify:tasks`、`verify:desktop`、`verify:upgrade` 六组回归通过，日志 `capabilities-package-*.log`，报告为相应 `packaged-*.json`。打包版 Skills／MCP 浅色、深色、390 像素截图已查看。`package-integrity.json` 核对 28 个生产输出、16 个 PTY 文件以及 SkillBuddy MIT 许可与 ASAR／ZIP 一致；148 个源码／构建文件与检查清单一致，共享核心 main 源码保持干净，构建标识 `afd5411d9c818ab3b435b4e9`。包独立运行，无需相邻 SkillBuddy 或 Buddy UI 源码。安装包仍未签名、公证，Windows／Linux 未实测。

## 可复用角色与任务模板

2026-12-05 补充「任务 → 角色与模板」管理，以及普通任务／分派子任务表单的显式载入与角色应用。角色保存职责和默认 Agent／模型／历史方式，模板保存任务目标／计划及默认执行设置。任务创建时验证引用版本，保存固定角色正文与模板来源；库编辑或归档不追溯改变已创建任务、验收、原生 ID 或队列。职责通过后台统一入口作为普通用户任务输入发送，不改变原生审批权限。详见[角色模板说明](task-presets.md)。

`task-presets.test.ts` 七项测试使用真实 SQLite、Git 和 Agent 协议替身，覆盖版本化 CRUD、归档／恢复、并发编辑拒绝；任务固定副本与已接受结果保留；过期或归档引用在 worktree 创建前拒绝、分派确认绑定相同职责；手动和队列输入只加入一次当前固定角色，角色库更新不替换排队内容；拒绝真实替身 Write 请求仍不写文件；跨 Agent 移交后 ACP 实际收到任务固定角色；字段／历史／未知 Agent／缺失角色／100 条上限；原生模式正文不进入 Kona items；v9→v10 迁移保留任务、子任务、原生 ID 和旧队列，旧队列 role 字段归一化为空。

`task-presets.json` 使用真实 Electron、preload、后台、SQLite 和 Git，Agent 为明确协议替身：管理角色与模板，旧编辑页冲突保留草稿、取消编辑读取新值；有未保存修改时明确放弃才关闭；模板载入并保留手填模型、目标可改且不改库；新任务创建不执行，角色详情按文本展开；手动消息中包含原角色并且拒绝审批不写文件；子任务预览和持久状态包含原角色；库更新／归档后原任务不变，引用归档角色的模板不能直接用于新任务；重启后库和任务快照保留。最初角色说明缺少受控展开状态，已补充并重新通过。浅色、深色、390 像素窄屏已查看。

`verify:task-presets-runtime` 使用本机真实 Codex app-server 与隔离本机 Responses 模型替身，通过实际请求检查职责 V1 和普通任务消息；创建任务后把库改成 V2 并归档，手动父任务和队列子任务仍收到 V1。两原生回复与历史可读，文件／HEAD 未变，重启保留任务固定副本，数据库严格两个 run 且原生 items 为零，报告为 `task-presets-runtime.json`。

同一脚本以 `KONA_PRESET_MODEL=live` 使用本机配置的真实 Codex 云端模型，手动任务和队列子任务实际按固定职责回复 ROLE_EXECUTED_V1，库更新／归档后没有改为 V2；原生历史、不同会话 ID、源码不变、重启恢复和零聊天正文副本均通过，记录在 `task-presets-live.json`。这验证角色进入真实模型输入和本次短任务效果，不将角色提示视为权限控制，也不代表所有 Agent／所有任务都已验收。

最终 `pnpm check` 共 233 项通过，日志为 `presets-check.log`；Agent Notes 共 31 条检查通过。schema v10 新增角色、模板和任务固定副本，原有任务／原生历史／PR／依赖队列保留；仓库无 Git HEAD，归档冻结基线仍未核验。

最终包通过 `verify:task-presets`、`verify:task-queue`、`verify:delegations`、`verify:tasks`、`verify:workspace`、`verify:pull-requests`、`verify:git-push`、`verify:editor`、`verify:desktop`、`verify:upgrade` 十组回归，报告及日志保存在对应 `packaged-*.json` 与 `presets-package-*.log`。打包版另验证独立应用／移除角色、角色约定展开和模型默认值保留；浅色／深色／390 像素截图已查看。

`package-integrity.json` 核对 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；具名角色／模板接口、schema v10、统一角色输入和队列固定副本均已打包。133 个源码文件与最终检查前的哈希清单一致，构建标识 `bded2816a74bbb4841c106c1`；ZIP 内 ASAR 和原生文件也与应用目录一致。macOS arm64 安装包已更新，仍未签名、公证；Windows／Linux 未实测。

## 任务依赖与有界执行队列

2026-12-05 补充父任务中的同级依赖设置、队列检查／确认、1–4 并发上限、暂停／继续、取消待执行项和单项停止。每批最多 16 个子任务，全局一个活动／暂停批次。前置任务只有验收并回传最新结果才能放行，直接聊天发送也核对依赖；任务执行、后续验收与结果回传绑定输入版本、文件指纹和完整回传摘要哈希。执行前重新核对任务、CLI 文件身份、工作目录和父任务目标，后台重启不重放运行。

`task-queue.test.ts` 十项真实 Git／SQLite／Agent 协议替身测试覆盖：同级 DAG、自依赖／循环／跨父任务和过期编辑拒绝；检查／取消不运行；队列前置任务仅结束或仅接受仍不放行；验收回传后给后续运行传入准确引用；待审批占并发槽且手动运行不能突破上限；暂停保留已有审批、取消待执行项和单项停止；任务／目录／CLI 变化阻止排队执行，真实替身进程失败暂停队列且不重试；旧中间结果的传递依赖失效；外部文件变化阻止自动和手动执行；后台重启后的暂停与运行项中断；待依赖队列允许安全空闲升级；真实 PTY 占用等待释放；v8→v9 迁移保留父子关系和原生 ID；取消发生在异步依赖校验期间时，无论迟到成功或失败都不能复活队列项；父任务目标在 Agent 初始化期间变化时不发送原任务。

测试发现依赖校验失败可能发生在旧空闲 Driver 重新绑定之前，原异常路径仅清理本轮 Driver 会遗留进程；现清理已持有的原 Driver，测试进程正常退出。桌面测试发现 Vue 响应式数组不能直接通过 Electron structured clone，依赖与所选任务以普通数组发送后通过。

`task-queue.json` 使用真实 Electron、preload、后台、SQLite、Git 和明确 Agent 协议替身，验证 UI 设置依赖、队列预览／取消、确认自动调度、并发 2 包含待审批、前置验收回传后放行、暂停／恢复、准确依赖摘要输入、停止单项不停止另一任务、父草稿和原仓库文件保持不变，以及重启后暂停／不重放。桌面、深色、390 像素确认页和运行队列截图已查看。

`verify:task-queue-runtime` 默认使用本机真实 Codex app-server 与本机 Responses 模型替身，逐进程覆盖配置，不修改用户模型／账号配置。实际创建两个独立原生会话，第二会话等待第一任务接受并回传后才收到请求；本机模型收到精确摘要，数据库严格只有两项队列运行、各自 run ID 唯一；原生历史可读、Kona items 表为零，队列与原生 ID 重启保留。记录为 `task-queue-runtime.json`，不算云端模型通过。

同一脚本以 `KONA_QUEUE_MODEL=live` 另行使用本机已配置的真实 Codex 云端模型，两个短文本任务按依赖顺序实际回复 QUEUE_FIRST_OK／QUEUE_SECOND_OK；前置验收与回传后才启动后续会话，后续运行没有自动接受，原生历史、父目录不变、重启后队列／原生 ID 和零正文副本检查通过。报告为 `task-queue-live.json`。这是本轮真实串行依赖流程验收，不覆盖其他供应商、长任务、真实云端并发或文件整合；此前 Antigravity 额度失败和 Codex 复核超时仍保留在历史记录中。

最终 `pnpm check` 共 226 项通过，记录在 `queue-check.log`；Agent Notes 共 30 条检查通过。schema v9 的升级保留原有任务、PR、子任务结果和原生会话。当前没有 Git HEAD，归档冻结基线仍未核验。行为、授权范围和后台恢复边界见[队列说明](task-queue.md)。

最终包通过 `verify:task-queue`、`verify:delegations`、`verify:tasks`、`verify:workspace`、`verify:pull-requests`、`verify:git-push`、`verify:editor`、`verify:desktop`、`verify:upgrade` 九组回归，保存对应 `packaged-*.json` 与 `queue-package-*.log`。最终队列浅色／深色／窄屏和运行中窄屏截图已查看，等待审批显示为「等待确认」。

真实 Codex 本机模型补跑曾多出一次 HTTP 请求，使原“恰好两次 HTTP 请求”断言失败；这不能直接等同队列重复运行。验证改为严格核对数据库只有两个 run、两个队列项各绑定唯一 run ID，并单独记录模型请求类型和次数。最终重测通过且记录两次请求；前次失败单独保留为 `task-queue-runtime-request-count-failure.json`，没有据此调整产品重试行为。

`package-integrity.json` 核对全部 26 个生产文件与 ASAR／unpacked 一致，其中 16 个为 PTY 文件；schema v9、具名依赖／队列控制、已持久声明的运行项和原有交付能力均在包内。129 个源码文件与最终检查前的哈希清单一致，构建标识 `0374fbb6761c9eccc362cf5c`；ZIP 内的 ASAR 和原生文件也与应用目录一致。macOS arm64 安装包已更新，仍未签名、公证，Windows／Linux 未实测。

## 子任务分派与结果回传

2026-12-05 补充父任务中的「分派子任务」、固定提交独立 worktree、子任务独立执行／审批／验收、结果摘要与文件引用回传，以及重新核对后加入父任务草稿。首版一层、每个父任务最多 16 个；不自动执行、发送、合并或接受父任务。schema v8 保存父子关系与最新回传引用，子任务版本变化统一更新父任务版本并撤销旧的待验收／已接受状态，父任务验收前另核对实际子目录文件。

`delegations.test.ts` 九项测试使用真实 Git／SQLite／工作副本与明确 Agent 协议替身，覆盖检查／取消不创建、确认固定父任务当前 worktree 的提交、部分暂存与工作文件保留、排除未提交内容、禁用 checkout 钩子、输入／版本／配置／HEAD／文件／外部锁／过期拒绝；两个子任务在独立真实 worktree 并行，审批各自有效；成功后显式验收／回传和结果引用；停止／未接受任务拒绝回传；父任务版本、跨任务许可与迟到计划保护；回传后外部文件变化拒绝引用与父任务接受；子任务重开撤销父任务验收；已提交和未提交文件共同进入结果；16 个子任务与一层边界；数据库保存失败保留新目录且不自动运行／删除；v7→v8 迁移保留原生 ID、任务和已有 PR 元数据。

`delegations.json` 使用真实 Electron、preload、后台、SQLite、Git worktree 与 Agent 协议替身，验证预览／取消、来源变化拒绝、明确创建、子任务执行与审批、验收、结果预览／确认、回到父任务、保留旧草稿并追加结果而不发送、第二子任务独立目录、子任务重开后禁止复用旧结果，以及后台重启后的关系／结果恢复。已查看分派桌面／深色／390 像素窄屏和结果回传窄屏，确认按钮可操作；最初脚本重开表单时重复切换已展开的执行设置，修正测试的展开状态检查后通过。

本轮实际调用了本机配置的 Codex 与 Antigravity。两轮尝试中的 Codex 子任务实际将独立目录的 result.txt 写为指定内容，原父目录未变，原生历史含 DONE；其显式验收、回传和父任务引用断言均在进入下一子任务前通过。Antigravity 则返回 Individual quota reached，文件仍为 before，不能把 end_turn 当作任务结果成功。保存证据为 `delegations-live-initial-failure.json` 与 `delegations-antigravity-quota.json`，整套跨 Agent 验证为未通过。

后续两个 Codex 并行验证超时，另一次单 Codex 完整恢复复核也超时且未得到可核对的输出，分别记录 `delegations-parallel-timeout.json`、`delegations-live.json`。这些均保留 passed=false，不计作云端并发／完整重启流程通过；本地并行和恢复证据来自真实进程协议替身。当前真实模型证明范围为早先单个 Codex 子任务的执行、文件结果、验收和回传，Antigravity 文件任务及云端并发／恢复需运行条件恢复后补验。

最终 `pnpm check` 共 216 项通过，记录在 `delegation-check.log`；Agent Notes 共 29 条检查通过。无 Git HEAD，归档基线仍未核验。使用方式、外部写入／工作目录隔离边界与保留失败 worktree 的处理见[子任务分派说明](delegations.md)。

最终包通过 `verify:delegations`、`verify:tasks`、`verify:workspace`、`verify:pull-requests`、`verify:git-push`、`verify:editor`、`verify:desktop`、`verify:upgrade` 八组回归，报告与日志分别为对应 `packaged-*.json` 和 `delegation-package-*.log`。最终包的分派浅色／深色／窄屏及回传窄屏截图已查看，按钮完整可见；原本回传截图捕获了过渡动画，关闭截图动画后重新检查确认正常。

最终安装包包含 schema v8、具名分派／回传／草稿引用接口与原有 PR／Git 能力。`package-integrity.json` 核对 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；125 个源码文件与最终检查前的哈希清单一致。构建标识 `7c2d7f4b71a7abe61bb7d836`，ZIP 内 ASAR 与原生文件也与应用目录一致。macOS arm64 包仍未签名、公证；Windows／Linux 未实测。

## GitHub PR 创建与任务关联

2026-12-05 补充任务详情与远程面板中的 Pull Request 入口，支持选择来源／目标、默认草稿、标题／描述预览、显式创建、关联已有 PR 与更新关联快照。来源必须已推送到配置的 GitHub 仓库；只调用固定 REST 接口，不使用可能自动推送或 fork 的 gh pr create。计划绑定账号、CLI 身份、本机版本、远端提交和任务版本，五分钟有效、取消撤销、一次性执行。

`pull-requests.test.ts` 八项测试使用真实 Git、SQLite 与明确标注的 GitHub CLI／API 协议替身：普通远程与 PR URL 解析／拒绝；预览不 POST、精确多行正文与单次创建；已接受任务保持验收状态、原生 ID 与基线；Git HEAD／index／工作文件／配置不变；已有 PR 的重复阻止、显式关联和关闭／合并快照更新；账号、分支、配置、任务、CLI、过期、跨会话及取消使旧计划失效；创建响应丢失与失败记录跨重启保留，人工核对才允许新检查；来源未推送、fork 网络不一致、无新增提交、归档、缺少工具和脱敏错误；v6→v7 迁移；Manager 的 Git 准入和正在检查时的取消。协议替身没有模拟为真实线上账号。

另从 GitHub CLI 官方发布获取 gh 2.106.1 macOS arm64 可执行文件，仅放在 `.verification/github-cli/`，未全局安装或写用户登录配置；下载 SHA-256 与官方 release asset digest 一致。`verify:github-cli` 使用该官方二进制、合成 token、隔离配置和只允许 api.github.com 连接到本机的 TLS 代理，实际执行 user／repository／branch／PR list／detail／create API。核对 JSON 字段、stdin 多行正文、一次 POST，以及服务端断开创建响应后 gh 未自动重发。报告为 `github-cli.json`，本机 TLS 服务仍是协议替身，不证明真实 GitHub 账号权限或在线创建。

比较请求使用两端完整提交 SHA，避免同一账号多个 fork 的同名分支歧义。另以无认证只读 REST 访问公开 cli/cli 的跨 fork PR #15236，按该公开 PR 的两端 SHA 成功比较，返回 diverged、双方各 2 条独有提交；报告为 `github-public-compare.json`。这只验证公共比较契约，不是用户账号创建验收，没有提交或修改线上 PR。

`pull-requests.json` 使用真实 Electron、preload、后台、SQLite 和 Git，gh／GitHub 为明确协议替身。验证缺少工具的提示和路径保存，预览／取消不创建，修改标题撤销旧许可，远端变化拒绝确认，单次明确创建及任务关联，已有 PR 的重复阻止和重新关联，未知创建结果跨后台重启阻止重发，以及关联记录重启恢复。已查看桌面、深色、390 像素窄屏，确认按钮可见、无页面横向溢出，描述中的 HTML 作为文本显示。

`pnpm check` 共 207 项通过，记录在 `pr-check.log`；Agent Notes 共 28 条检查通过，仓库无 Git HEAD，归档冻结基线未核验。任务 PR 元数据和未确认请求使用 schema v7，保留历史任务、原生引用和验收。当前没有本机已登录 gh；没有在用户 GitHub 仓库创建 PR，线上登录／组织规则／私有仓库／跨 fork 创建仍待验收。详见[PR 说明](pull-requests.md)。

最终包通过 `verify:pull-requests`、`verify:git-push`、`verify:git-remotes`、`verify:workspace`、`verify:tasks`、`verify:editor`、`verify:desktop` 与 `verify:upgrade` 八组回归，保存对应 `packaged-*.json` 与 `pr-package-*.log`。最终 PR 确认页的浅色、深色、窄屏截图已查看；原只读远程面板仍通过禁止网络／写操作的 Git 命令限制验证。

最终包的 `package-integrity.json` 核对 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；具名 PR 读取／配置／检查／取消／执行／人工核对接口、schema v7 与待核对请求表均在包内。构建标识为 `1d4516157c0b06ffe39d4056`，121 个源码文件与最终全量检查前的 SHA-256 清单一致，ZIP 内 ASAR 与原生文件也与应用目录一致。官方 gh 下载和 GitHub 协议替身没有进入产品包。macOS arm64 包仍未签名、公证，其他操作系统未实测。

## 真实目标检查与单分支推送

2026-12-05 补充「工作区 → 历史 → 远程 → 检查推送」。显式选择已配置远程和远端分支，读取实际推送地址的引用，必要时只下载缺失对象；确认新分支或快进关系后，后台一次性计划固定提交与目标旧版本。原有本机缓存面板仍保持只读、无网络访问。行为与兼容边界见[推送说明](git-push.md)。

`git-push.test.ts` 十二项测试使用真实 Git 与隔离 bare 仓库，覆盖精确 55 条提交／前 50 条预览、部分暂存与未提交文件保留、不跟随标签、不设上游、不更新本机引用或 FETCH_HEAD；SHA-256 与非当前分支到新目标；缺失真实远端对象的下载、落后／分叉／相同状态；本地配置、工作文件、index、引用、钩子、过期及外部锁使计划失效；检查后及 pre-push 中途的远端并发写入；原生 pre-push、pre-receive 拒绝与 post-receive 再次改写的不同结果；认证错误脱敏、连接取消及禁止执行自定义 helper；镜像、多地址、push options、签名推送、浅／partial clone 与输入边界；客户端请求 ID 重用也不会复用后台确认；实际协议替身、PTY 与正在检查／推送时的准入互斥；正常推送保留已验收任务和原生 ID，钩子确实改文件时撤销旧验收。

带 Basic 认证的本机 HTTP 服务转发到原生 `git http-backend`，实际完成读取和一次确认后的推送，核对服务端引用与写请求次数；成功计划不含地址凭据。它验证真实 HTTP Git 传输，不能代替托管平台账号或真实 SSH 服务验收。另用无响应 HTTP 连接验证取消，使用服务端钩子和真实远端状态验证拒绝／不确定结果，没有模拟 Git 响应。`insteadOf`／`pushInsteadOf` 连续改写的专门回归确认地址不会在执行时再次换目标。

`git-push.json` 与 `packaged-git-push.json` 使用真实 Electron、preload、后台和两个临时 bare 仓库：获取与推送地址不同，仅选定的推送目标改变；打开、检查与取消不推送；真实提交预览、工作文件变化及外部锁拒绝；编辑目标撤销旧确认；新分支检查／取消／明确创建；原生钩子拒绝不泄漏输出、重新检查后才能再次确认；实际快进成功，重新联网显示无需推送。HEAD、index、工作文件、FETCH_HEAD、配置、本机引用和任务基线保持不变。已查看最终包桌面、深色、390 像素窄屏，确认按钮可见，无页面横向溢出。

最终 `pnpm check` 共 199 项通过，记录在 `git-push-check.log`；`pnpm notes:check` 共 27 条活跃记录通过，归档基线因没有 Git HEAD 仍未核验。新增真实目标确认推送决定，更新 README、开发计划、盘点和历史说明。网络命令回执处理保留“结果待核对”：没有明确回执时，读到旧远端也不证明服务端一定未更新，不自动重试。

最终包通过 `verify:git-push`、`verify:git-remotes`、`verify:git-history`、`verify:git-branches`、`verify:workspace`、`verify:editor`、`verify:tasks`、`verify:desktop`、`verify:upgrade` 九组回归，分别保存对应 `packaged-*.json` 与 `push-package-*.log`。只读远程回归继续使用命令限制，证实新增推送入口没有使原刷新、分页或历史读取隐式联网。

`package-integrity.json` 核对全部 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；具名推送检查／取消／执行接口、固定对象和精确远端条件、只下载对象与二次地址改写保护均在包内。构建标识 `ae474dfa5ea1005712222730`，116 个源码文件的 SHA-256 与全量检查前清单一致，ZIP 中的 ASAR 与原生文件也与应用目录一致。macOS arm64 ZIP 已更新，仍未签名、公证；Windows／Linux 未实测。

## 只读远程信息与待推送检查

2026-12-05 补充「工作区 → 历史 → 远程」的本机配置与缓存检查。获取／推送地址经原生 Git 展开并隐藏结构化凭据，单独解析配置推送远程及目标缓存，不把 upstream 的领先数当作待推送范围。读取和分页绑定 HEAD／分支／worktree、引用及完整加载配置；缓存或凭据变化拒绝旧页面，未提交工作文件不参与已提交范围。应用不运行 fetch、push、ls-remote、remote show 或 dry-run。

`git-remotes.test.ts` 八项真实 Git 测试覆盖：实际临时 bare 引用已经更新而本机缓存仍旧时的精确 63 条范围和 50＋13 分页；三角工作流与 branch.pushRemote 优先关系、原生文件路径 dry-run 对照；simple／current／upstream／tracking、mirror／matching／nothing、显式 refspec、多 push URL、本机 . 目标及缺失上游；fetch 精确／通配符映射、排除、多重映射、缺失目标、分叉和引用过期；URL 重写、显式 push URL、凭据／查询／fragment 隐藏、opaque helper 不执行及配置错误不反射敏感原值；非 Git／无提交、实际浅克隆、promisor 拒绝、SHA-256／非当前分支、非法输入及有界配置；协议替身 Agent 等待确认期间、真实 PTY 打开时和已接受任务下的只读状态；非 commit 缓存对象及超限规则不报零提交。临时 bare 初始化和原生对照只访问测试文件路径，不执行真实服务端推送。

Manager 验证实际收到协议替身的 fixture-native ID，读取期间仍为 awaiting，停止后原生关联／任务基线保留；已接受任务的 revision、事件和 index 字节不变。这验证后台兼容，不算新增云端 Agent 能力验收。

`git-remotes.json` 与 `packaged-git-remotes.json` 用真实 Electron、preload、后台和 Git，通过只读 Git 命令限制验证：获取与推送地址隐藏、origin 上游／fork 推送目标分开、62 条提交的 50＋12 分页、缺失缓存显示未知而非零、相同与分叉缓存关系、选择其他本地分支不 checkout、凭据变化即使显示文字相同也拒绝旧分页、目标引用变化后保留旧结果再显式刷新、显式规则保留推送远程但不拆范围。点击待推送提交转回精确历史对象，原比较起点保留，HTML 说明仍是文本。HEAD、index、工作文件、FETCH_HEAD 和任务 baseCommit 保留；远程辅助程序及受限命令均未执行。已查看桌面／深色／390 像素窄屏，无页面横向溢出。

`pnpm check` 共 187 项通过，记录在 `git-remotes-check.log`；`pnpm notes:check` 当前 26 条活跃记录通过。新增独立远程检查决定并更新历史决定、README、开发计划和盘点。工作区公共组件在本轮期间更新后，已用最新 Buddy UI 与 Kona 源码重新整体检查、构建和打包；无 Git HEAD，归档冻结基线仍未核验。

打包版 `verify:git-remotes`、`verify:git-history`、`verify:git-branches`、`verify:workspace`、`verify:editor`、`verify:tasks`、`verify:desktop`、`verify:upgrade` 八组回归通过。工作区脚本原先固定启动开发 Electron，现明确支持 KONA_EXECUTABLE 并单独保存 packaged-workspace.json；桌面脚本已适配当前折叠审批记录和交互式「等待确认」入口，再验证过期状态与标题布局，没有改动协议许可。远程脚本修正了头部／页脚同名关闭按钮的定位，并验证进入历史详情时保留既有比较起点。

最终包纳入工作区关闭按钮的键盘焦点修复后，类型检查、生产构建与打包再次通过；在该包补跑 `verify:git-remotes` 和 `verify:workspace`，后者实际验证窄屏从活动标签按 Tab 聚焦关闭按钮、按 Enter 返回对话。对应日志为 `git-remotes-final-ui.log` 和 `git-remotes-final-workspace.log`。再次查看远程面板浅色／深色／窄屏及窄屏工作区截图，111 个源码文件的 SHA-256 与本次构建前清单一致。

`package-integrity.json` 核对最终包的 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件，包含具名 gitRemotes／gitOutgoing、原生地址展开、独立推送远程解析及现有 Git 能力；构建标识 `eaa0c1db79ead9cfbac7169f`。ZIP 内的 ASAR 和解包 PTY 文件也与应用目录一致，最终 ASAR／ZIP 的 SHA-256 已重新记录。macOS arm64 ZIP 已更新，仍未签名、公证；Windows／Linux 未实测。计数只描述当前加载配置对应的本机缓存，不保证缓存属于最新地址或真实远端状态；复杂规则、配置编辑、fetch、实际推送与 PR 未实现，见[分支与历史说明](git-history.md)。

## Git 操作的继续与中止

2026-12-05 补充 P3 的标准 merge、merge 后端普通 rebase、cherry-pick／revert 及多提交序列的继续／中止。检查页绑定动作、真实仓库／worktree、HEAD／分支、index、配置、操作元数据与文件身份，五分钟有效；取消撤销，执行只使用一次。完整操作运行原生 Git，执行前保存私有恢复副本，结果按真实 HEAD、index、分支和剩余冲突区分完成、下一处冲突、仍在进行、失败及结果待核对。

`git-operations.test.ts` 十二项真实 Git 测试覆盖 merge 的精确暂存内容／真实父提交和中止前工作文件／index／暂存 blob 副本，rebase 多提交进入下一处冲突、重新确认后完成，以及部分进度后的精确原始分支／提交还原；cherry-pick／revert 的单次继续／中止及多提交序列的后续冲突与 sequencer 起点还原；同字节文件替换、index、配置、引用和仅操作元数据变化使旧计划失效；过期和外部锁拒绝；恢复副本创建失败不启动；钩子拒绝、提交后文件副作用和钩子改变提交 tree 时按实际结果报告；真实 autostash、exec todo、忽略文件占用和软硬链接拒绝；linked worktree／split index 隔离及共享文件副本。

Manager 测试通过实际协议替身进程验证会话绑定、取消／一次性计划、Agent／终端准入、Git 执行期间禁止新消息、空闲 Driver 实际退出、原生 ID／任务基线保留与 Git 任务事件。没有新增云端 Agent 模型验收。Git 查询刷新 shared index 的存活时间戳曾使自身快照误报过期，已改为核对其字节、身份和权限，并保存共享文件；原 index 与工作文件仍核对时间戳。忽略文件用例调整为在真实 rebase 暂停后创建占用文件，避免夹具的普通 checkout 提前覆盖它。

`git-operations.json` 与 `packaged-git-operations.json` 通过真实 Electron、具名 preload、后台及临时 Git 验证检查／取消不执行、未解决文件禁止继续、普通与冲突草稿禁止确认、中止目标／涉及文件预览、仅元数据变化及外部锁拒绝和重新检查、明确确认后的 merge 中止及精确恢复文件／index、钩子失败不自动重试、包含既有暂存内容的 merge 继续、rebase 进入新冲突后重新确认完成，以及中止回到原始 feature 分支与提交。保留任务 baseCommit，没有模型或远端请求。修复了恢复副本分组缺少受控 open 状态，以及旧冲突草稿在新版本读取中仍可编辑而被误判过期的问题；读取中保留内容并暂停编辑，读完后恢复。

`pnpm check` 共 179 项通过，记录在 `git-operations-check.log`；`pnpm notes:check` 共 23 条活跃记录通过。新增独立操作决定，按首次计划提出的 2026-12-04 命名并注明 2026-12-05 实施；既有冲突决定、README、开发计划和盘点同步更新。无 Git HEAD，归档冻结基线仍未核验。

打包版 `verify:git-operations`、`verify:git-conflicts`、`verify:editor`、`verify:git-workspace`、`verify:git-lines`、`verify:git-branches`、`verify:tasks`、`verify:desktop`、`verify:upgrade` 九组回归全部通过。操作确认页已查看桌面／深色／390 像素窄屏，目标和确认／重新检查／取消可见，无页面横向溢出。`package-integrity.json` 核对 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；包含具名 prepare／apply／discard、原生操作、快照、共享 index 恢复和现有冲突／行／分支能力，构建标识 `3f9799dfeb12376343ce9eb5`。

macOS arm64 ZIP 已更新，仍未签名、公证；Windows／Linux 未实测。恢复副本仅供手动恢复，不自动删除，不替代完整仓库备份。复杂序列、交互签名、skip／quit、恢复副本还原、推送及 PR 的边界见[Git 工作区说明](git-workspace.md)。

## Git 三方冲突查看与手动解决

2026-12-04 补充 P3 的真实未合并 index 三阶段、两侧版本／共同祖先、CodeMirror 合并结果、逐块左侧／右侧／双方与全文采用。保存只改工作文件，标记解决只清除所选路径的未合并阶段；保留其他暂存内容、HEAD、任务基线及 Git 操作元数据。merge／rebase／cherry-pick／revert 按实际阶段标注来源，继续／中止仍在原工具完成。

`git-conflicts.test.ts` 九项真实 Git 测试覆盖上述四类冲突、特殊文件名、BOM／CRLF／无末尾换行、既有部分暂存、原生完成 merge／rebase、add/add、modify/delete 的保留与显式外部删除、同字节文件替换、工作文件／index／操作元数据变化、外部锁、二进制／软硬链接／阶段权限差异／超限版本拒绝、linked worktree／split index 及 clean 过滤失败。Manager 通过协议替身与合成已完成 run 验证终端拒绝、写入期间禁止 Agent 消息、旧验收失效、基线保留和已接受任务禁止写入；不构成新增云端 Agent 验收。

原会话剩余两项失败是测试夹具问题：权限用例只改 index 权限却保留额外工作区修改，改为实际 chmod 后 add／commit；验收用例在 merge 未结束时尝试进入 review，现明确断言拒绝，再由原生 Git 完成 merge 后验收。桌面检查发现仅 Git 元数据变化时普通 revision 不变，显式刷新未重新读取冲突版本；面板已增加独立刷新触发，过期拒绝与刷新恢复均实际通过。

`git-conflicts.json` 与 `packaged-git-conflicts.json` 使用真实 Electron、preload、后台及临时 Git，验证共同祖先、两块选择、全文采用、Cmd+S 精确保存且原 index 字节不变、标记与脏草稿拒绝、文件／面板／会话切换保留草稿、锁原样保留、仅操作元数据变化拒绝和显式刷新、所选路径解决、外部磁盘／草稿比较与更新基准／确认放弃、普通编辑器草稿阻止写入、二进制只读、实际 rebase 来源与解决后仍保留操作。打包版还实际触发 Electron 窗口 close，以原生确认选择「继续编辑」验证脏冲突草稿保护，并确认正文不进入 localStorage。最初桌面夹具的 merge --abort 因 keep.txt 同时有 staged／unstaged 内容被原生 Git 拒绝；保留断言完成后仅恢复临时夹具的 keep.txt，再开始独立 rebase 用例，没有增加产品自动还原能力。

`pnpm check` 共 167 项通过；`pnpm notes:check` 共 22 条活跃记录通过，新增独立冲突决定并更新暂存决定与开发计划；仓库无 Git HEAD，归档冻结基线未核验。打包版 `verify:git-conflicts`、`verify:editor`、`verify:git-workspace`、`verify:git-lines`、`verify:git-branches`、`verify:desktop`、`verify:upgrade` 七组回归均通过，浅色／深色／390 像素窄屏已查看，无页面横向溢出。没有模型请求或远端 Git 操作。

`package-integrity.json` 核对全部 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；包含具名冲突读取／保存／解决、真实 index 阶段处理及现有行／分支操作，构建标识 `a47fbd036160d47312e8ba5f`。macOS arm64 ZIP 已更新，仍未签名、公证；Windows／Linux 未实测。操作及特殊文件边界见[Git 工作区说明](git-workspace.md)。

## 安全删除已合入本地分支

2026-12-04 补充 P3 分支删除。检查页固定目标提交与当前分支，只有全部提交已合入当前分支以及已配置的本机上游时才能确认；未合入时显示总数与最近 20 条摘要，每条最多 200 字符加省略标记。执行使用原生 git branch --delete，无强制删除回退；确认前重验快照，之后核对引用是否已不存在。

`git-branch-delete.test.ts` 六项真实 Git 测试覆盖删除后本地引用／配置／reflog 清理，远程引用、HEAD、部分 index、未提交和未跟踪文件不变；已合入上游但未合入当前分支时拒绝，上游落后／缺失拒绝；当前分支、worktree 占用、远程引用、分离 HEAD 和实际浅克隆拒绝；未合入列表与摘要有界；引用／HEAD／上游／工作文件／worktree 变化和过期计划拒绝，原生 ref 锁与 reference-transaction 钩子拒绝。另创建实际冲突中的 rebase worktree，确认原生删除仍保护被 rebase 占用的分支。Apple Git 将该情况报为 checked out，测试按原生结果核对拒绝，不限定错误必须含 rebase 字样。

Manager 测试通过协议替身完成一轮并进入待验收，删除检查绑定会话且仅可使用一次；Git 写入期间拒绝新消息。删除后 nativeId、baseCommit、cwd 和待验收任务的状态／revision 不变。该测试不构成新增云端模型验收。

`git-delete.json` 通过真实 Electron、preload、后台与隔离 Git 仓库，检查当前／远程分支没有删除入口，未合入提交可见且确认禁用，其他 worktree 占用拒绝；检查与取消不删除；检查后移动目标引用拒绝执行，重新检查按新状态禁用；外部 index 锁原样保留；显式确认后删除本地引用、配置与 reflog，原远程引用、HEAD、index 字节、未提交文件、未保存编辑草稿和任务基线保留。桌面、深色与 390 像素窄屏均已查看，无模型请求或远端操作。

## Git 单行选择暂存与取消暂存

2026-12-04 补充 P3 的改动行复选框、Space 切换、Shift 连选和同一文件跨块选择。新增与删除独立，后台只接收绑定 revision／文件／方向／原始 patch 的行标识，重新核对 index blob 的精确字节与位置后更新临时 index；不写工作文件，不自动配对替换，不重跑已规范化内容的 clean 过滤。

`git-lines.test.ts` 新增七项真实 Git 测试，覆盖同块四行的全部 30 种正向／反向非空组合、其他已暂存内容、最终 commit 的精确 tree、多个块插入／删除带来的行号变化、空已跟踪文件、BOM／CRLF／无末尾换行、可执行权限、含换行与特殊字符的文件名、属性规范化及不重复过滤、错误／重复／超限／跨文件／方向／过期标识、外部锁与 index 更新、worktree 和 split index。无末尾换行的无效部分选择拒绝且原 index 逐字节不变。原有 Git 测试补充 Agent 准入、行写入期间禁止新消息、特殊文件与超长差异不暴露选行操作。

初次测试发现新配置 clean filter 后普通 git add 会因文件 stat 缓存保留原内容；验证夹具改为显式 add --renormalize，再断言标准化后的 blob，避免将时间戳相关的夹具行为当成产品回归。末尾无换行用例也明确保留上下文分隔；连续整组增删不推断行号配对。

`git-lines.json` 使用真实 Electron、preload、后台和临时 Git 仓库：检查复选框及 Space、Shift 选择、两块一次暂存、保留已有 staged 文件与工作字节、反向取消、切换文件／方向／刷新清空选择、外部修改后拒绝写入并保留旧选择、提交精确内容和保留任务基线。已查看浅色／深色／390 像素窄屏；长行水平滚动后复选框仍可操作。没有模型调用或远端操作。

本轮 `pnpm check` 共 152 项通过；`pnpm notes:check` 共 21 条活跃记录通过，沿用原暂存区决定补充按行设计，没有新增重复 note；仓库无 Git HEAD，归档冻结基线未核验。打包版 `verify:git-lines`、`verify:git-workspace`、`verify:git-branches`、`verify:desktop`、`verify:upgrade` 五组回归均通过，打包后的浅色／深色／窄屏也已查看。

`package-integrity.json` 确认全部 26 个生产文件与 ASAR／unpacked 逐字节一致，其中 16 个为 PTY 文件；包含具名 gitApplyLines 和精确 blob 处理，构建标识 `fd3f57c2f47059b1a6ca2074`。macOS arm64 ZIP 已更新，仍未签名、公证；其他系统未实测。普通文本修改之外的选行限制见[Git 工作区说明](git-workspace.md)。

## Git 分支创建与安全切换

2026-12-04 补充 P3 的本地分支创建和切换，采用检查→预览→显式确认。`git-branches.test.ts` 的六项真实 Git 测试覆盖固定起点创建、保留部分暂存和工作文件、普通干净切换、非法／大小写／层级冲突名称、远程提交创建但不自动跟踪、worktree 占用与隔离，以及未跟踪／已修改／被忽略冲突文件、过期计划、外部引用变化和锁。另覆盖 skip-worktree／assume-unchanged、稀疏配置、进行中的 merge、子模块、目标缺少当前子目录、post-checkout 失败但目标已经生效。

Manager 测试验证检查计划绑定会话且只能执行一次，操作占用阻止新 Agent 消息，运行中的同仓库 Agent 或打开的终端阻止分支操作。实际启动协议替身进程，切换前确认其存活，切换后确认其已退出；原生 ID 和任务 baseCommit 保留，待验收任务退回进行中并记录分支切换。这只验证进程生命周期与管理协议，不算供应商模型或云端 Agent 新增验收。

`git-branches.json` 使用真实 Electron／preload／后台及独立 Git：界面检查不会提前创建分支；创建完成仍在原分支；切换前显示变动文件；检查后外部修改使确认失败且内容不被覆盖；其他会话的未保存草稿阻止切换且保留；明确放弃草稿后切换成功，文件树和已打开预览刷新，任务总差异仍按原基线计算。已查看桌面、深色、390 像素窄屏截图；没有横向页面溢出，没有模型请求或远端操作。

打包版 `verify:git-branches`、`verify:git-history`、`verify:git-workspace`、`verify:editor`、`verify:tasks`、`verify:desktop` 和 `verify:upgrade` 七组回归全部通过，分别保存 `packaged-*.json`。分支测试初次在成功提示与加载指示器同时出现时触发严格定位冲突，修正测试选择器并等待刷新结束后通过，实际切换无异常。`package-integrity.json` 确认 26 个生产文件与 ASAR／unpacked 内容一致，其中 16 个为 PTY 文件，包含分支具名接口、后台检查和任务事件；构建标识为 `dac1fd6d2271c2daee93adbd`。macOS arm64 ZIP 已更新，仍未签名、公证，Windows／Linux 未实测。

本轮 `pnpm check` 共 145 项通过，Agent Notes 共 21 条通过；无 Git HEAD，归档冻结基线仍不可用。当前限制及外部进程／草稿检查边界见[分支说明](git-history.md)。

## Git 分支与提交历史

2026-12-04 补充 P3 的只读分支浏览、Log、文件历史与固定提交比较。`git-history.test.ts` 使用真实 Git 覆盖本地／远程分支、上游领先／落后、相同 tip 不同 upstream、不存在上游、含换行路径的 worktree、历史分页与字面消息搜索、文件过滤、引用变化拒绝旧分页、root／merge 父提交、特殊文件名、二进制和 SHA-256 仓库，以及展示截断。历史查询前后核对 HEAD、index 字节和工作文件状态，既有部分暂存保持不变。

Git 读取复用有界命令执行器，关闭 replace refs、外部 diff 和 textconv。提交说明按对象字节长度解析，正文中的控制字符不充当记录分隔。测试还覆盖未初始化／无提交／分离 HEAD、实际浅克隆和缺失父对象；当前 Apple Git 2.39 不支持 --no-lazy-fetch，partial clone 和旧式 grafts 在对象读取前明确拒绝，避免隐式联网或祖先含义不一致。

`git-history.json` 使用真实 Electron、preload、后台及隔离 Git 仓库，检查 50 条分页与更早记录、提交说明搜索、分支与 worktree 占用、明确 merge 父节点、固定两提交比较、路径历史、根提交差异、外部引用变化后的刷新，以及说明中的 HTML 不执行。浏览远程／其他本地分支不会 checkout；最终 HEAD、index 字节、工作目录内容及任务基线保持不变。测试自身 Git 状态读取也显式禁用可选锁，避免 stat-cache 刷新干扰只读断言。

打包版 `verify:git-history`、既有暂存／块提交、编辑器、完整桌面和后台升级均已通过；`package-integrity.json` 确认 26 个生产文件与 ASAR／unpacked 内容一致，包含历史浏览和固定提交比较的具名接口。macOS arm64 测试包已更新，仍未签名、公证；Windows／Linux 未实测。

历史浏览切片交付时 `pnpm check` 共 139 项通过，Agent Notes 共 20 条通过；无 Git HEAD，归档冻结基线仍不可用。后续分支创建／切换已补充，图形 Log、重命名跟随等边界见[历史说明](git-history.md)。

## 基础代码编辑器

2026-12-04 补充 P2 的 CodeMirror 编辑器、语法高亮、折叠、撤销／重做和文件内查找／替换。文件读取提供独立保存版本，绑定路径、文件身份、权限和内容；保存只改工作文件，不自动暂存或提交。成功保存使同工作目录的待验收任务回到进行中，非 Git 目录也覆盖。

`editor.test.ts` 使用真实文件和 Git，覆盖 UTF-8 BOM／CRLF／末尾无换行、可执行权限、既有部分暂存保留、同字节替换／权限变化、并发保存只允许一个成功、外部修改不覆盖、删除不重建、路径穿越／软硬链接／二进制／混合换行／只读拒绝，以及 Agent／PTY／Git／验收的协调。`pnpm check` 共 131 项通过。

`editor.json` 使用真实 Electron、CodeMirror、preload、后台和临时 Git，验证 Cmd+S 精确落盘且 index 不变、撤销重做、查找、标签／会话／分屏保留草稿、关闭脏标签取消、外部冲突保留两份内容、显式合并并更新基准后再保存、正常窗口关闭保留草稿、放弃只影响草稿、保存出现在任务 diff。实际编辑 CRLF／BOM／无末尾换行文件与 6001 行文件也通过，没有截断保存。窗口关闭测试触发真实 Electron 事件，仅替换原生对话框的返回选择为“继续编辑”，不模拟文件保存。

初次界面验证发现 Buddy AlertDialog 的关闭事件早于确认处理，修正独立确认目标后放弃草稿正常；CodeMirror 默认隐藏辅助行号，预览中的可交互行号已向可访问树暴露。搜索验证改用键盘确认，长文件定位使用 macOS 的文档末尾键位，不把测试键位误用算作编辑器故障。桌面、深色与窄屏均已查看，原文件引用／预览回归通过。本轮不调用模型。

打包版 `verify:editor`、文件预览、完整桌面、终端、任务验收、Git 提交与后台升级均已通过，CodeMirror 和具名文件保存接口完整打入生产包；`package-integrity.json` 比对 26 个输出（含 16 个原生 PTY 文件）与 ASAR／unpacked 内容一致。macOS arm64 测试包已更新，尚未签名、公证；Windows／Linux 编辑器和保存行为尚未实测。

Agent Notes 共 19 条，新增版本核验保存与内存草稿决定；无 Git HEAD，归档冻结基线仍不可用。更完整行为与保存的并发／文件元数据边界见[编辑器说明](editor.md)。

## 内置终端与文件分屏

2026-12-04 补充 P2 的真实 PTY 终端与 Buddy SplitView 文件分屏。后台使用 node-pty 1.1.0、xterm headless 6.0.0 及有界屏幕，显示端使用 xterm.js 6.0.0。终端默认工作目录来自会话，窗口重开连接原 PTY；命令／输出不保存到 Kona 数据库。活动终端与同工作副本的 Agent／Git 写入及验收互斥。

`terminal.test.ts` 使用真实 Shell，覆盖真实 TTY、变量上下文、输入去重、终端尺寸、Ctrl+C、ANSI 屏幕重连、有界高流量输出、退出码、跨会话访问拒绝、后台 SIGKILL 后监督进程清理 Shell／子作业，以及 Agent／Git／验收的准入协调。四项终端测试与原测试一起，`pnpm check` 共 127 项通过。

`terminal.json` 使用真实 Electron、preload、后台和原生 PTY，检查键盘输入实际写文件、Ctrl+C、调整尺寸、隐藏面板后继续执行、窗口重开恢复同一 PTY、显式结束，以及原文件标签在分屏后保留。Buddy 分隔条键盘操作实际改变栏宽，窄屏上下排列；已查看浅色／深色／窄屏，修复横向滚动容器导致的内容溢出。UI 测试不调用模型。

macOS 打包产物包含平台匹配的 PTY 原生库与 spawn-helper。安装时修复预构建 helper 缺少执行位，生产目录通过 ASAR unpack 保留原生加载；构建修复 xterm 序列化插件的 CJS／ESM 入口差异和打包时 require 名称冲突。`package-integrity.json` 逐文件比对 26 个产物（其中 16 个 PTY 文件）与 ASAR／unpacked 路径，并检查 helper 的执行位。真实打包终端操作已通过 `packaged-terminal.json`；`packaged-terminal-upgrade.json` 确认活动 Shell 保留旧后台、禁止新输入／新建终端、允许显式结束后自动升级，命令不重放。原有完整桌面、文件预览、任务验收和 Git 文件／块暂存提交流程也已在该包回归通过。

Agent Notes 共 18 条通过；仓库仍无 HEAD，归档不可变性基线不可用。Windows 终端当前明确禁用，Linux 未实测；后台崩溃不自动重启命令，刻意脱离进程树的守护进程不在清理保证内。更多行为见 [终端说明](terminal.md)。

## 任务与文件工作区

2026-12-04 完成 P1 任务与人工验收核心流程，补充 P2 只读文件／消息工作区。`tasks.test.ts` 覆盖 schema v5→v6 迁移、原生正文不复制、版本冲突、失败／停止／崩溃不进入验收、显式接受／重新打开、跨项目及跨目录关联拒绝、已有原生 ID 保留，真实 Git 状态变化阻止接受，以及跨 Agent 移交保留任务关联并撤销旧验收。

`tasks.json` 使用真实 Electron／后台／SQLite／Git，Agent 为显式协议替身。验证创建不执行、目标与计划编辑、执行与审批总览、提交验收、过期文件拒绝接受、重新审阅、已接受阻止新消息、继续修改、过期编辑保留草稿、任务与原生 ID 在后台重启后恢复。列表／看板／详情的桌面、深色和窄屏均已查看。

`tasks-live.json` 使用真实配置的 Codex 云端模型，通过 Manager 创建 native 任务并在隔离 worktree 改写测试文件。核对精确内容、源目录不变、成功运行没有自动接受、原生历史可读、显式提交验收／接受、重启后任务与原生 ID 保留，SQLite 的该会话 items 为零。状态接受由验证程序依据文件结果显式调用，不声称模型自动完成了用户验收。

`files.test.ts` 覆盖路径穿越、Git 内部路径、软链接及祖先软链接拒绝、普通文本／图片类型、UTF-8、文件及目录上限。`markdown.test.ts` 验证受控节点、HTML 与危险链接不执行、图片不生成远程请求节点和超长／深嵌套回退。

`files.json` 使用真实 Electron／后台／文件，检查目录键盘展开、文本及图片预览、行范围引用只追加草稿、过期片段拒绝、刷新／标签切换、窗口重启后只按路径恢复文件标签、隐藏文件显式显示、Markdown 不执行脚本或加载远程图片，以及已加载消息搜索／引用。Agent 回复为协议替身；未调用模型。桌面、深色、窄屏文件界面和 Markdown 展示均已查看。正式包通过 `verify:tasks`、`verify:files`、完整 `verify:desktop`、`verify:git-workspace` 和 `verify:upgrade`，结果在对应 `packaged-*.json` 中记录。文件标签重开后重新读取内容，前端偏好仅包含路径；Markdown 深色与窄屏也已检查。`package-integrity.json` 确认 10 个生产文件与 ASAR 完全一致，包含任务／文件的具名接口。macOS arm64 包仍未签名、公证，其他平台未实测。

任务／文件交付时开发构建 `pnpm check` 共 123 项通过；Agent Notes 共 17 条通过，仓库无 HEAD，归档不可变性基线仍不可用。行为与边界见 [任务说明](tasks.md)、[文件与消息工作区](file-workspace.md)。

## Git 文件与差异块提交工作区

2026-12-04「提交」工作区已支持文件与差异块暂存／取消暂存，与原任务总 diff 分开。真实 Git 测试覆盖 HEAD／index／工作目录差异、部分暂存、首次提交、文件暂存／取消暂存、特殊路径、删除目录、软链接、过期快照、Git 外部锁、实际 merge 冲突、暂存重命名、worktree／split index、钩子拒绝和钩子改变提交、提交期间外部 index 写入被锁，以及 Manager 对 Agent／Git 写操作的准入协调。

块级操作通过真实 Git 验证：保留已有部分暂存，分开暂存多个块，插入／删除改变行号后反向取消其中一块，最终只提交选择的内容。另覆盖含换行和引号的路径、CRLF、末尾无换行、Git 文本规范化、自定义 diff／apply 配置、禁用外部 diff／textconv、错文件／方向／版本的块标识拒绝、特殊文件与展示截断回退。14 项 Git 测试包括所述场景与既有事务、钩子和并发检查。

测试发现复制 index 后的 mtime 会影响 Git 的 stat 缓存，可能遗漏同一时间戳内等长编辑；实现对临时 index 的时间戳和已有文件重新 clean 暂存做了处理，并区别删除文件。GUI 刷新引起当前文件丢失也已修复，目录分组可折叠。

`git-workspace.json` 和 `packaged-git-workspace.json` 使用真实 Electron、preload、后台及隔离真实 Git 仓库：分别查看部分暂存的两侧 diff、拒绝过期暂存、文件和差异块暂存／取消暂存、键盘操作差异块、保留当前侧剩余块、提交准确的 staged tree、保留工作目录新修改与任务 baseCommit、钩子失败保留提交草稿和原 index。长行横向滚动下块级按钮仍在可操作范围；已检查桌面／深色／窄屏截图，不调用模型、不提交 Kona 仓库、不推送远端。

Git 块级交付时 `pnpm check` 共 113 项通过，`pnpm notes:check` 共 15 条记录通过。该轮 macOS arm64 包通过 `verify:git-workspace`、完整 `verify:desktop` 和 `verify:upgrade`，`package-integrity.json` 确认 10 个生产输出与 ASAR 一致，包含具名 Git 文件／块操作 preload 与后台。仍未签名、公证，Windows／Linux 未实测。功能限制见 [Git 工作区说明](git-workspace.md)。

## 真实 Agent

| Agent | 接入实现与入口 | 实测结果 | 尚未证明的能力 |
| --- | --- | --- | --- |
| Codex CLI | 本机 `codex app-server`；0.172.0 | 真实回复；进程退出后用 thread ID 继续并正确回忆测试 token；外部创建会话可按项目列出、分页读取，关联时 items 为零，重启 Kona 后仍通过原生 ID 回忆前文；向 Antigravity 移交；读取上传附件并在独立 worktree 创建准确内容的文件，原目录未变 | 所有工具审批类型、长任务及 Windows 运行 |
| Antigravity | 本机 `agy acp`；ACP Server 1.5.18 | 真实回复；原生 session 恢复；新增原生列表／历史重放和恢复后回忆验证通过；接收 Codex 可见上下文并正确回答 | 全工具类型与其他运行版本 |
| Claude Code | 本机 CLI 2.1.332，stream-json | 握手与会话初始化成功；官方 SDK 0.3.335 可列出、读取实际 CLI 产生的用户记录；真实 CLI 加本地 Anthropic 格式模型替身通过多块输出、实际 Write 允许／拒绝和原生恢复；云端调用仍连续重试，error_status=null（未收到 HTTP 响应） | 云端模型完整任务与全审批类型；本地模型替身不算云端模型成功 |
| DeepSeek Harness | 桌面版 0.2.2-rc.3 自带 `Contents/Resources/runtime/cli/bin/dsh acp` | 真实 ACP 握手与 session 创建成功；真实 CLI／本地 Messages 模型替身验证多段回复、write 允许／拒绝／审批时停止、原生恢复和退出后完整历史；原生查询插件的合成压缩历史、只读不改盘及仅索引关联通过；云端模型返回 Authentication Fails | 有效凭据下的任务、权限与恢复 |
| Pi | 官方 `@earendil-works/pi-coding-agent` 1.7.0；RPC 与显式 Kona 审批扩展 | 独立验证目录中的真实 CLI 握手、扩展加载通过；本地模型替身驱动真实工具，拒绝不写、允许才写；真实模型请求因缺凭据失败；官方 SDK 分支历史、文件不变、只存关联、重启后原生上下文传递到本地模型替身通过 | 有效凭据下的模型任务与原生恢复；替身不计真实模型成功 |
| ZCode | `app-server --stdio`、session 控制与 v4 conversation 流；通过社区 `zcode-app-cli` 4.0.0-51 所带 runtime 0.18.0 验证 | 真实会话、build 模式及消息流通过；本地模型替身驱动真实 runtime，验证回复、多轮上下文、历史、Write 允许／拒绝／审批中停止；冷读取与同 ID 恢复通过；云端模型仍返回余额／资源包不足 | 有效额度下的真实完成、权限和原生恢复；官方桌面分发仍需单独验收 |
| WorkBuddy | 公开 CodeBuddy CLI 2.176.0＋国内账号兼容登录、原生目录；旧 Open API 入口保留 | 真实 CLI＋合成 API Key／本地模型的回复、目录、实际 Write 允许／拒绝／停止及原生恢复通过；登录状态实际返回国内官方页；完整主进程／后台／UI 流程用合成登录和 CLI 验证 | 真实账号登录、续期、令牌计费通道、云端模型与客户端同步；见 [兼容说明](workbuddy-runtime.md) |
| WorkBuddy AI | 独立国际账号、公开 CLI 和国际原生目录 | 真实 CLI＋合成 API Key／本地模型的回复、审批、停止、历史／恢复通过；登录状态实际返回国际官方页；合成账号 UI 验证版本隔离和凭据传递 | 真实国际账号登录、续期、令牌与云端调用未验收；不再需要独立桌面包作为前提 |
| ChatGPT | 官方新版桌面应用包含 Chat／Work／Codex；本机 26.1120.50957，包标识 `com.openai.codex` | 已纠正仅凭包标识排除 ChatGPT 的判断；当前 Codex 协议接入只证明编码会话能力，不能等同普通 Chat／Work 会话接入 | Chat／Work 的独立控制、原生历史和鉴权契约仍待验证 |
| 豆包 | 官方原生 Agent OpenAPI，独立开发者配置／OAuth + PKCE | 官方会话／消息／停止契约已核查；无凭据端点返回 HTTP400／99991661；协议替身与隔离 Electron 会话流程通过。用户暂无开发者应用，已明确先开发配置入口 | 真实应用授权／任务／停止／客户端同步；SSE、文件上传与审批等扩展未实现 |

新增 `claude-runtime-fixture.json` 记录真实 Claude CLI、临时配置和本地模型替身驱动的双块回复、Write 允许／拒绝及原生恢复；实际操作文件仅在临时目录，未复制用户凭据。`claude-model-diagnostics.json` 单列真实云端模型别名 haiku 的重试：登录与握手可用，但无 HTTP 响应，45 秒验证窗口未成功。

新增 `pi-native-history.json` 记录真实 Pi／SDK、本地模型替身驱动的恢复；`zcode-native-history.json` 记录真实列表／消息／仅关联／恢复成功与模型失败。

`dsh-native-history.json` 记录真实 DSH 运行时和合成 V4 压缩日志的冷读、分页、目录／子 Agent 过滤、中断补全不改盘、同 ID ACP 恢复及重启后原生读取；没有模型请求。

新增 `dsh-resume-handshake.json` 记录未调用模型的 DSH 新建／恢复握手；`native-antigravity-live.json` 记录切换 session/resume 后的真实模型恢复。`additional-native-live.json` 记录 Antigravity 的真实模型／历史／恢复成功与 Claude 的历史读取成功、模型失败。

本地验证摘要位于被忽略的 `.verification/`：`codex-native-history-live.json`（真实原生列表／读取／仅索引关联／恢复）、`codex-live-result.json`、`antigravity-live-result.json`、`codex-resume-result.json`、`native-resume.json`、`handoff-live-result.json`、`attachment-worktree-live.json`、`dsh-live-result.json`。早期 Codex 恢复超时仍保留在原记录，后续 `codex-resume-result.json` 的成功不改写原失败事实。

新增 `pi-ready-result.json`、`pi-runtime-policy.json`、`zcode-live-result.json` 与 `connection-probes.json` 分别记录真实进程、替身模型审批、ZCode 错误和连接检查。Pi 与 ZCode 只安装在 `.verification/runtimes/`，没有进行全局安装。ZCode 首次探测曾由其运行时启动默认原生会话库的迁移；后续探测均通过 `ZCODE_SESSION_DB_PATH` 指向临时库，未手工修改原生数据库或凭据。

进程宿主接入后重新执行 Codex 与 Antigravity 的真实短任务，两者均返回预期内容，记录于 `process-host-live.json`。`desktop-result.json` 与 `packaged-desktop-result.json` 分别记录开发产物和打包产物的完整桌面替身流程，二者仍不作为真实模型证据。

`doubao-public-endpoint.json` 只记录无凭据认证边界；`doubao-ui.json` 记录实际 Electron 与主进程客户端注入合成 OAuth／HTTP 的会话流程，包含轮询期间返回／重开，以及授权失效后丢弃迟到的成功历史响应，不是供应商模型验收。配置和会话界面的桌面／深色／窄屏截图均已人工检查。

`acp-runtime-live.json` 记录修复后的 ACP 驱动完成一次真实 Antigravity 模型短请求并返回预期文本；只在新建临时项目和测试会话中运行，未要求任何工具操作。协议边界、额度错误与真实模型结果仍分开记录。

`dsh-runtime-fixture.json` 使用真实 DSH 0.2.2-rc.3 与本地 Messages 模型替身，7 次本机模型请求、3 次实际写入审批，验证拒绝不写、允许内容正确、审批期间停止不写、两轮原生恢复和退出后的完整历史。初次验证发现直接终止进程会丢失已显示的助手回复；改用已声明的 session/close 持久化屏障后通过。该证据不代表云端模型成功。

`model-catalogs.json` 记录真实 Claude、Codex、Antigravity、DeepSeek Harness、临时 provider 配置的真实 Pi 以及社区分发的真实 ZCode 返回模型目录；不发送模型 prompt。仅 id/name 回传界面，合成凭据标记不出现在返回对象中。目录读取按项目隔离，并纳入后台生命周期。ZCode 在临时会话库中验证候选选择；首次缺少 reasoningLevel 失败，补齐原生默认值并读取确认后通过，不将目录存在计为模型额度可用。

模型选择页的桌面／深色／窄屏截图已人工检查。桌面协议替身验收验证读取目录、选项回填、重新打开保留、切换 Agent 清除旧值、手动／默认切换，以及所选原始模型 ID 存入新会话。Codex 的模型查询与原生历史浏览分别统计调用，其历史浏览仍不创建或恢复执行实例。

Claude 初始化返回的模型目录已纳入同一控件，账号字段不会回传；ZCode 使用新建空会话返回的完整候选列表，过滤禁用项。新增桌面用例验证这两类目录，Claude 浅色和 ZCode 深色／窄屏截图已检查。ZCode 协议回归另覆盖恢复时设置未被确认，不发送后续任务；真实候选选择的确认记录在 `model-catalogs.json`。

Codex 轮次绑定修复后重新通过真实模型的两轮原生恢复，`codex-native-history-live.json` 同时确认正文未复制进 Kona 数据库、后台重启后历史可读。新增协议回归覆盖启动响应前停止、提前输出与旧轮迟到事件、非本会话审批、审批去重／参数改变／serverRequest/resolved、仅本次许可、未知终态和私密问题不进入普通输入框。

`codex-runtime-live.json` 记录真实 Codex 模型与实际命令审批：拒绝后临时项目没有测试文件，单次允许后文件内容符合预期，启动后立即停止正常结束；测试使用 ephemeral thread。桌面协议替身另验证 serverRequest/resolved 后只有一张已过期审批卡片，批准按钮消失且可停止运行；已检查对应截图。它不证明所有 Codex 权限类型均已实现，MCP 的 URL／身份验证等未支持交互仍取消，不自动允许。

`zcode-runtime-fixture.json` 记录社区分发所带真实 ZCode 0.18.0 与本地 Chat Completions 替身：原工具流程 7 次请求、3 次实际文件审批，拒绝不写、允许内容正确、停止不写；后续增加 Manager 原生保存两轮验证，当前共 9 次本机模型请求。同 ID 恢复传递旧上下文，原生历史包含两轮回复。真实成功状态 completedSuccess／中断 completedInterrupted 揭示并修复了旧协议样本状态名不准确导致的等待不结束；回复未因此算作云端模型验收。

ZCode 桌面协议替身通过模型选择启动一次任务，验证最后正文保留、control 成功后会话返回 idle；已检查完成状态截图。协议回归补充提前结束的 turnHeader、分帧最后回复、旧 send 响应不影响下一轮、外部中断与用户停止区分，不能用旧样本的 completed 名称代替真实运行时契约。

Codex 额外权限已支持严格解析的本轮授权，网络／文件范围及有效期在审批卡片完整显示。`codex-extra-permissions-fixture.json` 通过真实 Codex 权限工具和本地 Responses 模型替身验证两次审批、四次本地模型请求，允许与拒绝结果被原生工具接受；不是全部平台的 OS 权限执行证明。`codex-extra-permissions-live.json` 保留云端专项超时：初始化与 turn/start 成功，90 秒内未出现额外权限请求。仅测试进程开启实验特性，用户配置未修改。

额外权限卡片的桌面／深色／窄屏截图已复查，实际 Electron 用例确认范围、按钮文案与拒绝后的空授权响应。说明保留换行；窄屏标题和项目名按剩余宽度省略，断言标题不侵入运行状态区域。最后一次布局调整仅影响渲染产物，后台构建标识与已通过升级验证的版本一致。

`codex-mcp-form-fixture.json` 记录真实 Codex、测试 stdio MCP 服务与本地 Responses 模型替身：原生 elicitation/create 被转为界面表单请求，accept 保持字符串、整数、false 和数组原值，decline 返回无内容拒绝。四次本地模型请求、两个实际 MCP 表单；未调用云端模型。初次替身未处理 Responses 的 namespace 工具声明而失败，按实际线协议携带 namespace 后通过，失败不作为服务端缺陷证据。

MCP 表单的 Electron 验收覆盖必填和数值范围错误不发请求、单选原值／false／多选数组提交、可选字段省略和提交后草稿清空，桌面／深色／窄屏上下部分均已检查。初次界面提交暴露 Vue 多选数组代理不能穿过 Electron IPC 的问题，共享校验现在复制数组，另以 structuredClone 和修改源数组的回归断言验证。native 历史模式回归包含表单说明及默认值不写入 SQLite。

行级 diff 批注新增统一差异解析、原／新侧行号、同块范围选择与跨文件反馈。真实 Git 测试覆盖新增文件空内容、末尾换行、含换行路径、分块／截断与坐标；不完整块不会产生可选行号。界面保存批注时绑定原片段，重读变化后保留旧坐标并标记，不自动发送或改写代码。

行级批注桌面流程验证两个文件、三条旧／新侧批注、连续范围、键盘选行、关闭重开保留、切换会话隔离、旧聊天草稿保留；修改文件后重新读取差异，反馈仍携带原审阅片段和变化提示。生成草稿前后用户消息数量不变，桌面／深色／窄屏截图已复查。开发版和打包版流程都通过。

`pnpm verify:workspace` 使用 Electron、真实 Git 与 SQLite 验证已发送的批注。它核对实际发出的建议、原审阅片段、当前文件、返回复审、标记已解决和重新打开，并重启 Electron 与后台确认已解决状态仍在。Agent 输出来自协议替身。另有 SQLite 测试验证复审记录按会话隔离，原生历史模式只保存复审所需的结构化记录。

`review-feedback-live.json` 使用实际 diff 解析和反馈生成器，将审阅后已变化的片段交给真实 Codex 模型，在临时 worktree 完成指定修改；断言只改变被审阅文件，保留其他导出，原 checkout 字节不变。这项是程序驱动的真实模型验证，和界面草稿不自动发送的测试分别记录。

## 后台与桌面

- `workbuddy-acp-runtime.json` 使用公开 CodeBuddy CLI 2.176.0、隔离配置／原生目录和本地 Chat Completions 服务。两种适配器均通过目录、回复、原生历史与同 ID 恢复、实际 Write 的允许／拒绝／审批中停止，每个版本恰好三次审批。最终使用合成 API Key，按版本核验 WorkBuddy 请求头；早先合成访问令牌被供应商认证初始化拒绝，不能用 API Key 成功证明真实账号令牌通道通过。
- `workbuddy-account-ui.json` 使用 production main／preload／service／renderer，注入合成登录 HTTP 和 CLI 协议。验证两种登录页、safeStorage 密文、不回传 token、主进程向 CLI 传入正确账号令牌且无 API Key 回退、native 模式 SQLite items 为零、统一审批／历史、运行中不能退出账号和桌面／窄屏／深色。旧开放平台消息 UI 回归通过；未使用真实 WorkBuddy 用户账号。

- 默认模型验证与协议握手分开。`model-check-live.json` 使用真实 Codex 0.172.0／Antigravity 1.5.18 的原生默认模型，均完成随机标记回复；没有模型或协议替身。首次 Antigravity 因临时目录使用软链接路径初始化失败，改为 realpath 后通过；后台也统一使用真实目录。其他 Agent 的模型可用性仍按各自记录，不能由该入口推导。
- `tests/model-check.test.ts` 检查正常终态和精确回复、部分输出不成功、工具／问题不批准、失败不回显原始信息、超时、取消、去重、后台忙碌、执行路径修改阻止、临时目录回收和旧结果失效。开始新验证即清除以前的成功结果，避免进程异常后误用旧结果。
- `model-check-ui.json` 使用真实 Electron／后台与明确协议替身检查显式发起、通过／失败／取消、窗口重开后取消仍运行的验证、Kona 不新增项目／聊天，以及桌面／深色／窄屏。该 UI 记录与真实模型证据分开，测试使用合成值。

- Codex 私密问题支持密码框与一次性答案交接。`codex-private-input-fixture.json` 使用真实 Codex 0.172.0、隔离 CODEX_HOME、本地 Responses 模型替身和合成输入，验证接受／跳过／停止，运行完成且 Kona local 模式 SQLite 不含输入值。测试专用配置开启 default_mode_request_user_input；产品没有改变用户特性开关。此验证不是云端模型验收，也不保证原生 Agent 或工具不会保存／回显答案。
- `private-input-ui.json` 记录真实 Electron／preload／后台与协议替身的检查：密码框、禁止空私密提交、普通刷新保留草稿、切换会话／窗口重开清空草稿但后台任务保留、提交仅一次、跳过不发送草稿、停止过期、Kona 会话及数据库不含输入值。桌面／深色／窄屏截图已检查。协议测试另覆盖撤销、改变参数的重复请求、未知字段和响应缓存不保留答案。
- HTTP 兼容测试用同一后台上的新旧客户端验证 private-input-v1 协商：旧客户端看不到私密表单／requestId，不能回答，但可以停止；具备能力的客户端可正常提交。仅比对构建版本不足以保护未知字段，所以该能力由每次请求显式声明。

- 原生保存模式新增真实运行时的 idle 后读取：`dsh-retention-immediate.json` 为 DSH＋本地模型替身；`antigravity-retention-live.json` 为真实 Antigravity 云端模型。两轮执行时 Manager 保留 Driver，首次原生读取均包含最新回复，SQLite items 为零，后台重启仍可读。Claude／ZCode 的 runtime 记录中新增 retention 字段（各增加两次本地模型请求），Pi 记录新增 historyAtIdle；这些检查均通过，无需修改产品运行逻辑。读取本身有初始化开销，结果不作为毫秒级落盘时限或强制退出耐久性证明。
- `codex-native-history-live.json` 也新增 firstHistoryAtIdle／secondHistoryAtIdle：第一轮保留 Driver、第二轮保留 Manager 执行进程时读取真实模型回复均通过。六类 CLI 的当前验收版本均覆盖原生历史在 idle 后可读、Kona 不保存正文和重启后读取，但不能据此推导任意 CLI 版本或外部异常强制退出结果。

- ACP 配置优先使用实际 configOptions，旧 models 才走旧命令；`acp-model-selection.json` 记录真实 DeepSeek Harness／Antigravity 都通过 session/set_config_option 选择已公布的模型并恢复原生 ID，没有发送模型请求。DSH 的 agentInfo.version 为协议服务器自身版本，不等于桌面产品版本。协议替身另验证选择未确认时不发任务、审批去重／撤销／跨会话拒绝／停止失效、工具增量字段合并和输出上限不当作成功。

- 构建标识区分后台版本，活动操作计数确保空闲切换原子性。源码集成测试保留旧后台待审批任务、拒绝新任务、停止后升级并保留历史；强杀新后台后自动恢复，将未完运行标中断，不重放用户消息。`pnpm verify:upgrade` 另在真实 Electron 界面验证升级提示、新任务禁用、旧任务停止和自动切换，桌面脚本的异步 IPC 条件统一使用 await 后再轮询的断言，修复旧 waitForFunction(async ...) 将 Promise 当成条件成立的问题；停止和升级已重新等待真实状态后验收。开发和打包产物分别记录于 `runtime-upgrade-desktop.json`、`packaged-runtime-upgrade.json`；升级过程中并发刷新不会重复附着已退出后台，切换成功后不残留连接错误提示。
- 豆包协议测试覆盖随机 state／PKCE、取消迟到结果、一次性刷新消费、并发合并与响应失联不重放、路径／分页／会话身份、定向停止、错误脱敏与授权失效；界面验证列表、原生历史、发送后终态、停止、创建、关窗不停止以及桌面／深色／窄屏。真实应用和任务均未调用。
- WorkBuddy 协议测试覆盖 state、迟到授权、scope、刷新合并、失效 token 清理、分页参数及发送失联不重试。消息视图测试覆盖增量合并、offset 翻页、可见生命周期、重试退避和内存上限。真实 Electron 中合成密钥经系统加密保存且不回传，退出重开应用后成功解密并读取配置，桌面／窄屏／深色配置页已检查；供应商 OAuth 和消息调用仍仅为协议替身，不作为接入成功。
- 主聊天区在打开已关联会话时读取原生历史，运行中展示实时输出；失败／停止／中断的运行保留可检查的本地记录。视图测试验证切换会话丢弃迟到响应、快速结束任务、用户主动切换来源、分页去重与历史不可读时保留带错误提示的快照，不删除现有持久记录。
- 原生 Codex 历史通过协议按需读取，关联时仅保存元数据，不复制旧消息；浏览不调用 resume/start/prompt。项目路径和已有 worktree 映射、分页、重复关联、原生 ID 不一致拒绝恢复等回归通过。另接入 Claude 官方 SDK worker 与 Antigravity ACP 历史；SDK 合成 transcript／ACP 替身回归覆盖分页变化、权限拒绝和限额。Pi 官方 SDK 的内存分支读取和 ZCode 的冷消息读取也已接入；Pi v1/v2 源文件在浏览后保持逐字节不变，当前分支不包含弃用分支，循环与越界拒绝。其余 Agent 的原生历史仍待适配，新增 native 保存模式：运行期间正文仅在内存中，旧 local 会话仍持久化。
- 原生模式检查证明 Prompt、回复、思考、工具、审批与错误正文不写 items 或 runs.error；事务失败不绑定附件或丢失上一轮内存显示。真实 Codex 模型、真实 Pi／本地模型替身均验证：运行后 Kona items 为零，重启仍能从原生历史读取回复。桌面创建原生保存会话后查询 SQLite items 为零，退出并重启后台还能从 Agent 历史显示结果；服务强杀测试覆盖原生模式的状态恢复和旧审批拒绝。
- SQLite 保存项目、会话、原生 ID 和运行元数据，local 模式另存可见消息，schema v5 增加 history_mode，已有会话默认 local 并保留原历史；v1/v4 迁移验证通过。运行中后台重启会将旧审批标过期，并将未完成运行标为中断。
- Claude 新增按 message ID／parent scope／全局 block index 重组，避免每个 assistant 包只带一个 block 时覆盖前文；撤回审批会使 UI 和后台请求过期，相同请求去重、变更参数拒绝。子 Agent 的 session_id 不覆盖父会话关联；返回不同顶层会话 ID 时停止。重试提示仅显示次序、状态码和延迟，不回显供应商原始错误。
- 权限测试使用明确的 CLI 协议替身：拒绝不写文件、允许只执行一次、跨轮旧请求和重复决定被拒、停止使请求过期；拆包的中文 UTF-8 输出可正确重组，最终回复不重复。
- 实际 Git 临时仓库验证独立 worktree 不带入原目录未提交改动、源目录不被更改、已暂存／未跟踪／特殊名称文件差异可读取、越界软链接不读内容。
- 附件测试验证本地副本、文件名净化、编码和大小边界、会话绑定及事务回滚；发送过的附件不能用于无关联的另一个会话。
- Pi 回归验证重试中的 `agent_end` 不提前结束，只有 `agent_settled` 才结算；命令被原生处理而不产生模型回合时也能结束。`verify:pi` 使用真实 Pi 与本地 OpenAI 格式替身端点验证工具确认，不调用任何真实模型。
- ZCode 回归验证严格帧格式、分片编号／CRC／内存上限、历史快照不重放、单轮审批，以及同一终止帧中错误详情晚于终止行时仍保留原错误。
- 「检查连接」在独立目录运行协议握手，不发送任务；路径／版本变化会使旧结果失效，后台退出时会回收检查进程。它不证明账号额度与模型连接。
- 每个 Agent 由轻量独立宿主持有。服务与宿主的 IPC 断开时，宿主终止 Agent 进程组；macOS 定向测试将服务强杀并使用忽略 SIGTERM 的 Agent，验证其随后被回收。普通 transport 关闭也检查尾部输出和退出。这不证明主动 setsid／脱离宿主的任意程序可被回收，Windows 路径尚未实测。
- `pnpm verify:desktop` 在真实 Electron 窗口、真实后台与 SQLite 中使用协议替身，验证项目选择后创建独立 worktree、附件随消息保存、审批、应用退出后接回同一后台、历史、停止、重命名、diff 与反馈草稿。另验证原生 Codex 历史分页、关联时不复制 items、通过原生 ID 继续、主界面读取原生历史、运行结束后刷新、原生文件不可读时保留快照并切回运行记录，以及真实官方 SDK worker 读取合成 Claude transcript、ACP 替身历史读取与 Agent 切换。Pi 验证从打包 worker 动态加载用户安装的 SDK 并读取合成原生记录（piHistoryChecked=true）；ZCode 历史 UI 使用明确协议替身；DeepSeek Harness 使用实际 Kona 查询插件和只读服务替身验证列表、关联与主聊天区原生历史，另外的真实 runtime 记录独立保存。生成桌面、深色、窄屏、审批、会话、diff 与原生历史截图，人工查看。

替身测试不调用模型，不作为任何厂商的真实接入验收。附件格式理解取决于 Agent 的读取工具，Kona 只保证保存与传递路径。

`workbuddy-feed-ui.json` 单独记录隔离 Electron 中的合成授权／HTTP 消息界面验证，包括初次打开／发送后定位最新消息；不与供应商真实 OAuth／模型验收混同。

## 打包与剩余范围

`pnpm verify:buddy-hmr` 已在真实 Vite／Electron 中重复触发链接 BButton.vue 的源码样式更新，检查两次变化、页面标记和输入草稿保留，再移除标记并核对原始字节；证据为 `buddy-hmr.json`。HMR 验收当时的 10 个生产输出文件与此前安装包逐字节一致，源文件恢复未改变产品；后续 MCP 表单功能另行构建和打包验收。

私密输入与客户端兼容变更已通过 `pnpm check`（91 项测试）和 `pnpm notes:check`（12 条记录）。最终 macOS arm64 包通过 `verify:private-input-ui`、完整 `verify:desktop` 和 `verify:upgrade`；对应结果为 `packaged-private-input-ui.json`、`packaged-desktop-result.json`、`packaged-runtime-upgrade.json`。`package-integrity.json` 重新核对全部 10 个生产文件、私密输入能力声明与后台构建标识，确认 ASAR 与当前输出一致，未包含测试输入值。

后续默认模型检查变更通过 `pnpm check`（93 项测试）和 `pnpm notes:check`（13 条记录）。更新后的 macOS arm64 包通过 `verify:model-check-ui`、完整 `verify:desktop` 与 `verify:upgrade`，对应 `packaged-model-check-ui.json`、更新日期的 `packaged-desktop-result.json`／`packaged-runtime-upgrade.json`。包完整性重新检查 10 个输出与 ASAR 相同，包含模型检查及具名 preload 方法，未打入测试凭据标记；新截图已复查桌面、窄屏、深色。

WorkBuddy 两种版本的兼容接入变更通过 `pnpm check`（99 项测试）、`pnpm notes:check`（14 条记录）、新账号 UI 与原开放平台 UI 回归。最新 macOS arm64 包通过完整 `verify:desktop`／`verify:upgrade`，ASAR 的 10 个输出与当前构建逐字节一致。打包改为复制项目已安装且版本核对一致的 Electron 45.6.0，避免重复下载时 TLS 失败；没有上传或签名公证。

本机只识别到 Apple Development 签名身份，没有 Developer ID Application 身份，因此当前产物继续作为未签名本机测试包；没有用开发证书冒充公证分发。公证凭据未读取，未上传安装包，跨平台真机验收仍缺环境。

主进程／后台所需 JavaScript 依赖和渲染产物已打包，安装版不依赖本机 Buddy UI 软链接。macOS arm64 `.app` 与 ZIP 已生成，并在临时数据目录启动连接独立后台。豆包界面、轮询修复和 DeepSeek 原生查询插件已进入新包，`package-integrity.json` 验证 ASAR 的 10 个产物文件逐字节匹配当前 `out/`，归档仅含生产输出和精简 manifest，无开发目录、软链接或测试凭据标记。签名、公证和安装到 Applications 尚未执行，Windows/Linux 未实测。

工作台正在开发。远程执行、多人实时同步、所有 Agent 统一的原生恢复、跨平台完整崩溃恢复与主动脱离进程组的后代回收、全版本迁移覆盖均未完成；已验证的空闲版本切换不能推导所有旧版兼容。界面关闭后继续运行与操作系统强杀后的恢复是不同验收项。

## 应用身份与剩余接口核查

2026-12-03 核查官方 [新版 ChatGPT 桌面应用说明](https://help.openai.com/en/articles/20001042-moving-to-the-new-chatgpt-desktop-app)：原 Codex 应用可直接升级为包含 Chat、Work、Codex 的新版 ChatGPT。`com.openai.codex` 不足以否定它是 ChatGPT；Kona 当前也没有据此宣称普通 Chat 或 Work 已接入。当前已安装 WorkBuddy 国内版和新版 ChatGPT，未发现豆包及 WorkBuddy AI 的独立应用。随后从豆包官方开放平台核实原生会话 OpenAPI，开发者入口实现和限制见 [豆包说明](doubao.md)，不再将“未安装桌面版”等同于没有公开接入方式。

2026-12-03 通过电脑控制工具只读探测桌面入口：该工具明确拒绝访问 `com.openai.codex`，理由为安全限制；未改用其他脚本绕过。WorkBuddy 5.12.1 的窗口可见，但本次可访问性树仅有窗口／网页容器／系统菜单，没有提供聊天输入、发送、停止等控件。因此没有把坐标截图或打开窗口计为 Kona 的桌面控制接入。没有发送测试任务、读取已有对话正文、修改客户端设置或使用页面 URL 中的内部认证信息。

已检查 [WorkBuddy AI 官网](https://www.workbuddy.ai/)和[WorkBuddy 文档](https://www.workbuddy.ai/docs/workbuddy)，尚未取得可以按该国际产品身份验证的本机控制契约。国内 Open API、CodeBuddy CLI 与国际 WorkBuddy 的能力不互相替代。未找到接口不等于证明不存在接口；这些项继续保留在未完成范围。

国际版后续复核记录为 `workbuddy-international-recheck.json`：已找到改名后的 Assistant Remote Control 文档和官方国际版发布包。当前公开流程是聊天平台连接共享助手，未得到独立会话接口契约；发布包下载截断、校验未通过，未运行或安装。只读取 ZIP 目录尾部不能作为可调用运行时证据，详见 [WorkBuddy 核查](workbuddy.md)。默认 Kona 数据目录仅检查配置文件存在性，WorkBuddy／豆包均未发现已保存文件；自定义目录未知，因此真实授权仍未具备已确认条件。

Claude 本轮原生创建与读取通过，但真实模型仍超时；无凭据连通性检查确认已配置网关发生 TLS 连接失败。未改动原生账号或网关。ChatGPT 的 [Sign in with ChatGPT](https://learn.chatgpt.com/docs/sign-in-with-chatgpt) 文档明确额度授权不开放既有聊天记录，未将其当作个人 Chat／Work 控制接口。此前电脑控制拒绝仍被遵守。具体状态保存在 `remaining-dependencies.json`。

## 来源

竞品源码固定提交与取舍见 [开发计划](development-plan.md)。供应商协议依据本机 CLI 帮助与 Codex 生成的协议类型；DSH 依据桌面包自带 `@deepseek-ai/dsh-headless` 文档及 ACP 帮助，WorkBuddy 依据官方 [Open API](https://open.workbuddy.cn/en/docs/openapi)、[第三方应用](https://open.workbuddy.cn/en/docs/third-party-app)及本机发布包的公开入口，完整接口与授权边界见 [WorkBuddy 说明](workbuddy.md)。公开 Agent Harness 文档明确其默认 CodeBuddy 不构成 WorkBuddy 接入。没有修改供应商安装文件、账号配置或凭据。
