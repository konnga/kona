# Agent Note: WorkBuddy 官方接口与本机开发者授权边界

Status: proposed

## Problem

用户希望聚合 WorkBuddy，并已确认有开发者应用、稍后在配置页填写。应用安装包的内部 CLI 不能独立启动；公开 Agent Harness 不等于 WorkBuddy。需要以官方接口确认可控制范围，并避免把云端任务、账号共享消息或协议替身当成本地隔离编码会话。

## Proposal

已实现[开发者连接客户端](../../../../apps/desktop/src/main/workbuddy.ts)、[系统加密存储](../../../../apps/desktop/src/main/credential-store.ts)及 [Buddy UI 配置页](../../../../apps/web/src/components/WorkBuddyPanel.vue)，覆盖自有应用配置、OAuth 流程、两项最小本机助手 scope、在线／文本发送／分页和增量历史。可见配置页按消息 ID 自动更新，关闭或隐藏即暂停，网络错误退避、迟到结果丢弃。HTTP 401 或刷新授权被拒后清除失效 token，应用配置保留；发送不自动重放。尚未用真实应用授权，因此此记录保持 proposed。

Local Assistant 是账号共享消息流。当前不加入 CLI 会话适配器，不实现未公开的 cwd、独立 session、停止和轮次完成语义。审批载荷仍需实测，不臆造工具 allow／deny 响应。Cloud Task 的 ACP/SSE 单独设计，不替代本机执行。

用户进一步授权[公开 CLI＋WorkBuddy 身份的兼容路线](2026-12-03-workbuddy-native-runtime.md)，已经新增独立账号和原生会话入口。本记录只约束旧 Local Assistant 开放平台路径；不能再把第三方应用凭据缺失作为所有 WorkBuddy 路线不可开发的理由。新路径仍有非公开接口和真实账号待验收边界。

当前供用户自有应用本机联调，凭据经 safeStorage 保存，读取不回传密钥。官方要求应用密钥不在客户端代码中暴露；正式公共产品仍需服务端 OAuth 或平台明确支持的原生应用授权。不得把当前本机开发者入口描述为正式分发架构。默认 loopback HTTP 回调是否可登记尚无文档保证，需要真实账号验证；失败时设计服务端转接，不静默换域名。

## Alternatives considered

**直接调用内置私有 CLI 或复用 CodeBuddy 默认认证。** 缺少公开独立宿主契约，且产品身份不一致，不能据此宣称接入 WorkBuddy。

**把共享消息转为普通 Driver，收到一条助手消息即完成。** 本机接口未定义轮次结束和会话隔离，会制造错误完成状态；当前使用独立连接与消息入口。

**将所有人的公共应用 secret 嵌入桌面包。** 不符合密钥保密要求，不采用。当前只接受用户自己的开发者凭据，正式 OAuth 网关仍是待实施项。

**立即建设公共授权服务器。** 尚无已授权的部署目标与真实回调契约；先落实本机配置和协议验证，记录兼容边界，再确认服务端设计。

## Acceptance criteria

- 自有应用在真实开放平台完成授权，验证回调可用、scope、到期刷新和撤销行为。
- 真实本机助手在线／离线、消息提交与对应历史回复通过，并确认账号共享流的边界。
- 工具审批、停止、工作目录与会话关联只能按确认过的能力公开；缺少接口时保持明确限制。
- 正式分发前完成服务端 OAuth 或平台认可的原生客户端方案，不在安装包嵌入共享 secret。
- WorkBuddy AI 国际版独立实测，不推定国内接口通用。

## Risks

本机 HTTP 回调可能被平台拒绝；开发者权限还可能需要审核。safeStorage 只能保护磁盘存储，不将用户输入密钥变成服务端保密应用。共享消息可能来自多个入口，不能自动关联到一个 Kona 项目。当前证据与操作边界见 [WorkBuddy 说明](../../../../docs/agent-setup.md)和 [验收记录](../../../../docs/readiness.md)，协议替身不计真实接入成功。
