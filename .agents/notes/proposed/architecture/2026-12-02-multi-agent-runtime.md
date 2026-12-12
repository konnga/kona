# Agent Note: 统一工作台与多协议 Agent 后台

Status: proposed

## Problem

用户希望在一个桌面应用中控制已有 Agent，目标清单包括 Claude Code、ChatGPT、Codex CLI、DeepSeek Harness、ZCode、WorkBuddy、WorkBuddy AI、Antigravity、豆包与 Pi。聚合对象包含执行能力、会话、工作目录和交互，不只是模型 API。

本记录于 2026-12-03 补录 2026-12-02 的产品与架构讨论。[桌面基础与 Buddy UI 接入](../../implemented/architecture/2026-12-02-desktop-buddy-ui.md) 和 [独立后台与工作目录](../../implemented/architecture/2026-12-03-runtime-workspaces.md) 已实施；本提案继续跟踪全部 Agent 接入与完整生命周期验收，不因部分实现而标为完成。

## Proposal

独立后台、SQLite schema／迁移和结构化聊天已实施，范围见上述决定。后续补充协议异常、进程强杀与恢复、完整权限能力，以及未接入产品的真实适配；Buddy UI 继续保持受控 UI 组件边界。

用户进一步明确 Antumi 为主要对标，Orca 和 Zed 作为专项参考。产品主线采用“项目 → 任务 → 计划 → 执行 → 审阅 → 人工验收”，按[开发计划](../../../../docs/development-plan.md)的 P1–P5 顺序推进。任务组织和日常工作台继续开发，各 Agent 的真实账号验收另行跟踪，不能把某个产品的凭据缺失当作全部产品工作的阻塞。[任务与人工验收](../../implemented/architecture/2026-12-04-task-acceptance.md)以及[只读文件与消息工作区](../../implemented/architecture/2026-12-04-file-preview.md)已实施。[后台 PTY 与文件分屏](../../implemented/architecture/2026-12-04-terminal-workspace.md)也已落地；[基础编辑与冲突保存](../../implemented/architecture/2026-12-04-file-editing.md)已落地；委派队列、语言服务和全局搜索仍待实施。

用户指定 Git 部分参考 JetBrains IDE。2026-12-04 已交付[文件与差异块暂存工作区](../../implemented/architecture/2026-12-04-git-staging-workspace.md)，实现 index／工作目录分别预览、文件／差异块／所选行暂存及取消暂存、本地提交、过期状态拒绝写入与 Agent 准入协调。任务总差异以任务基线为准，提交视图以 Git index／工作区为准。[只读分支与历史比较](../../implemented/architecture/2026-12-04-git-history.md)及[本地分支创建／切换／安全删除](../../implemented/architecture/2026-12-04-git-branch-operations.md)已落地；[三方冲突编辑](../../implemented/architecture/2026-12-04-git-conflict-editing.md)已落地，保存结果与标记解决分开；[标准继续／中止](../../implemented/architecture/2026-12-04-git-operation-control.md)也已落地，使用一次性确认与本地恢复副本；[只读远程与待推送检查](../../implemented/architecture/2026-12-05-git-remote-inspection.md)已补充配置快照、地址隐藏和目标缓存比较，不执行实际推送；复杂序列和 Changelist 仍待实施；Changelist 仅是可选逻辑分组，不能混同原生暂存区。现有行级反馈决定继续约束审阅批注，完整产品目标仍未完成。

区分任务、会话和执行进程：任务表达目标；会话对应某个 Agent 的持续对话与原生标识；执行进程是实际运行实例。进程结束不应自动抹去历史。核心状态机、后台重连、原生恢复和有界进程回收已经实施，见独立后台决定；全部工具类型、其他运行版本与跨平台故障恢复仍需补充，不将核心通过当成全部生命周期完成。

适配层按实际能力选择 SDK、原生 RPC、ACP 或交互式终端。主要依赖 GUI 的产品单独评估公开接口、扩展或界面控制；清单中的名称、版本与接口能力须逐一核实，不以能启动应用推导完整控制。

首批讨论过 Claude Code、Codex CLI、Pi。每个 Agent 分别声明结构化消息、工具事件、审批、停止、原生恢复等能力。ChatGPT 应用、Codex 与模型 API 分别登记，不将一种接入替代另一种。

应用记录可见事件与原生会话标识。用户进一步明确原生会话应由各 Agent 持有；[原生引用与历史读取](../../implemented/architecture/2026-12-03-native-session-references.md)已覆盖 Codex、Claude、Antigravity、Pi、ZCode、DeepSeek Harness，[新 native 会话的正文不落盘](../../implemented/architecture/2026-12-03-native-history-retention.md)也已落地；剩余 Agent 的原生发现／历史接口继续跟踪，旧 local 数据兼容保留。同一 Agent 继续会话优先使用其支持的恢复机制；跨 Agent 移交传递可见历史、进度与工作文件，不声称完整迁移隐藏推理或内部状态。

平台验收同时覆盖 Agent 原客户端创建的会话。原生身份、外部轮次结束后继续执行和运行中接手的要求见[接手 Agent 原生会话](2026-12-10-native-session-takeover.md)，首批验证 Codex CLI 与官方桌面端。

[豆包官方 OpenAPI](2026-12-03-doubao-native-openapi.md)已核实并实现开发者配置及原生会话轮询入口；用户暂无应用，真实授权和任务未验证。

[WorkBuddy 原生兼容运行](2026-12-03-workbuddy-native-runtime.md)已新增国内／国际独立账号、公开 CLI 与原生目录接入；真实运行时／本地模型和合成登录 UI 验证通过，真实 WorkBuddy 账号和云端任务尚未验收。

2026-12-12 对齐 Antumi 与 Orca 的标准 ACP 平台清单，新增 18 个 ACP Agent 入口：Antumi 的 `cursor`、`opencode`、`gemini`、`kimi`、`codebuddy`、`trae`、`qoder`、`qoder-cn`、`kiro`、`omp`、`hermes`、`mcode`，以及 Orca 额外支持原生 ACP 的 `qwen-code`、`copilot`、`goose`、`kilo`、`cline`、`auggie`。通过 `catalog.ts` 统一维护各平台 CLI 别名、ACP 启动参数与安装提示，复用 `AcpDriver`、`AcpHistory`、模型目录、`@skillbuddy/core` 能力发现与 LobeHub 品牌图标；其中仅对无 `postinstall` 脚本的公开 npm 包（`gemini`、`codebuddy`、`qwen-code`、`copilot`、`auggie`）开启受控 `--ignore-scripts` 自动安装。已在临时隔离目录实际验证 `@google/gemini-cli`（`gemini --acp`）与 `@qwen-code/qwen-code`（`qwen --acp`）的真实 ACP v1 握手及 `qwen-code` 原生会话列表读取；其余 16 个新增平台当前仅完成协议与参数契约验证，真实执行与账号轮次验收待对应 CLI 在目标环境安装后逐项补齐。Orca 其余纯 TUI/PTY CLI 与 Antumi 的 HTTP 桥接 `codearts` 暂不纳入本次 ACP 范围。

普通目录与 Git worktree、diff、附件和跨 Agent 交接已落地；目录隔离与执行权限继续分别处理。逐 Agent 验收见 [验证记录](../../../../docs/verification.md)。用户已经授权按计划开发和必要的验证；提案本身不单独授权登录或外部发送。

## Alternatives considered

**只做模型 API 聚合。** 用户明确希望控制已有 Agent 的运行能力，模型接口不足以承载其原生工具、会话与执行环境。

**所有 Agent 强制使用 ACP。** 讨论的参考实现同时采用原生 RPC、SDK、ACP 和终端；因此统一应用事件与能力，保留多种底层协议。

**把全部应用都作为终端嵌入。** 终端可以提供原生交互，但不能据此统一结构化审批和会话恢复；保留终端路径并按可用协议增强。

## Acceptance criteria

- 对每个实际接入的 Agent 记录执行入口、版本、运行位置与已验证能力。
- 至少完成首批 Agent 的启动、发送、接收、停止及适用的审批；不以模拟回复宣称接入成功。
- 窗口关闭或重启后的进程与历史行为符合明确生命周期，可区分重连、原生恢复及新会话移交。
- 会话与工作目录关联正确，不混淆应用层记录和原生 Agent 状态。
- 未支持或未验证能力在产品中如实呈现，GUI 产品不因出现在清单中即视为已支持。
- 任务目标、原生会话和运行实例分别关联，运行终态与用户验收状态分开；支持提交验收后继续修改，重启保持任务归属与状态。
- 通过真实任务检查项目创建、执行、审批、文件审阅和人工验收完整流程；后续委派、终端、Git／PR、远程等按开发计划独立验收，不以已有适配器数量宣称竞品功能已经对齐。

## Risks

不同 Agent 的协议、认证、权限、恢复能力和分发方式会变化，需要逐个适配并保留版本证据。独立后台引入进程回收、重连与孤儿任务管理；跨 Agent 只能交接暴露的上下文。现有工程验证已覆盖部分真实运行与恢复，直接证据与尚未完成的项目见 [当前验收盘点](../../../../docs/readiness.md)。
