# Agent Note: WorkBuddy 账号与公开 CLI 兼容接入

Status: proposed

## Problem

原先仅开发[第三方开放平台入口](2026-12-03-workbuddy-open-platform.md)，无法直接复用 WorkBuddy 的本机独立会话。因此补充公开 CLI、WorkBuddy 登录身份及原生会话目录这条路线。它不能被混同为 CodeBuddy 默认账号，也不能以 CLI 替身测试代替真实 WorkBuddy 账号验证。

## Proposal

已经实现国内／国际两个独立 Agent、[账号登录](../../../../apps/desktop/src/main/workbuddy-account.ts)、[运行适配](../../../../packages/service/src/agents/workbuddy.ts)和[只读原生历史](../../../../packages/service/src/agents/workbuddy-history.ts)。原有开放平台入口保留。真实账号未完成登录与模型任务，因此本记录保持 proposed；当前行为与证据见 [使用说明](../../../../docs/agent-setup.md)。

公开 CLI 使用 `--acp`，Kona 的 ACP Driver 允许指定启动参数并要求 default 权限模式；未加载其他 settings／MCP／插件来源。2026-12-12 经用户确认补充 macOS 桌面端回退检测：优先查找独立 `codebuddy`／`cbc`，未安装时自动回退至 `WorkBuddy.app`（及国际版 `WorkBuddy AI.app`）内置的 `app.asar.unpacked/cli/bin/codebuddy`；识别为精简版 `codebuddy-lite-wb.mjs` 时注入 `CODEBUDDY_FORCE_LITE_WB_BUNDLE=1` 并以 `--serve --port 0 --host 127.0.0.1 --acp` 拉起 ACP（会顺带在 `127.0.0.1` 随机端口开启带密码的本地 HTTP 服务），独立 CLI 路径仍保持纯 stdio `--acp`。账号由主进程系统加密保存，渲染进程不能调用内部凭据 RPC，后台不持久化令牌。开始任务、检查连接、读取模型、模型验证与移交前，由主进程取得／刷新对应版本凭据并注入后台。账号身份改变或退出时不打断正在运行的任务，而是要求先结束任务；刷新后的令牌在下一轮通过原生 ID 重启生效。

运行配置只链接原生 projects／blobs，不迁移或修改原客户端设置，不解密其登录。历史只读取一级项目目录内普通 JSONL 并核对 cwd、会话 ID、分页版本与体积。当前无法检测外部客户端写入状态，因此继续同一会话前需用户结束原客户端任务。Kona 自身仍遵循同 cwd 不并行规则。

登录依赖官方客户端使用的非公开接口和 WorkBuddy 客户端身份字段；界面在登录前如实说明兼容与账号边界，不宣称这是稳定的第三方 OAuth。只允许已核实的站点，拒绝 HTTP 重定向及未知登录页来源。刷新令牌发出前先持久消费，避免丢包后重放。真实授权和续期必须进一步验证。

## Alternatives considered

**只用开放平台 Local Assistant。** 它是账号共享消息流，没有已确认的独立会话／cwd／停止能力；保留原用途，同时新增独立运行兼容路径。

**直接用 CodeBuddy 默认账号。** 无法保证 WorkBuddy 产品和计费身份，因此缺少对应登录时拒绝启动，不读取机器上的 CodeBuddy 认证。

**执行桌面应用内置精简 CLI。** 缺少独立启动契约，继续使用公开 npm 分发，当前验证版本固定为 2.176.0。

**共享 CodeBuddy 插件、MCP、技能等配置。** 当前仅完成会话与执行接入，尚未验证这些配置与 WorkBuddy 专家／连接器等价，不扩大共享范围。

## Acceptance criteria

- 真实 WorkBuddy 国内账号完成浏览器登录、一次性续期、模型调用、文件审批、停止和原生 ID 续聊，令牌不进入渲染返回、SQLite 或应用日志。
- 国际版独立完成同样验证，不能用国内版结果代替。
- 验证与原客户端同一会话文件的可见性及互斥使用边界；读取不能修改原始文件。
- 现有 CLI、开放平台及新账号界面回归通过，桌面／窄屏／深色与打包验证完成。
- 供应商接口变化时明确失败，不回退到 CodeBuddy 登录、猜测新端点或将未通过状态标为支持完成。

## Risks

非公开登录契约可能改变、拒绝第三方客户端或影响账号使用。CLI 的本地工具、启动行为与持久化不完全由 Kona 控制；临时配置不是 OS 沙箱。新建会话出现在供应商原生目录是预期行为，退出本机登录不会删除会话或撤销供应商授权。API Key 的本地模型替身可验证协议，但不能证明 WorkBuddy 令牌或计费通道有效。
