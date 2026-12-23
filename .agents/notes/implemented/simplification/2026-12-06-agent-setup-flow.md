# Agent Note: 在任务上下文补齐 Agent 运行条件

Status: implemented

## Problem

原 Agent 选择器仅显示已安装且 WorkBuddy 已登录的项，缺少条件的 Agent 不可见。检查连接、账号入口与模型验证散落在设置中，用户难以区分安装、登录和模型可用，也容易丢失正在填写的目标。

## Decision

[共享准备状态](../../../../packages/shared/src/agent-setup.ts)区分未安装、需登录、检查失败和可沿用原生配置。新会话／任务保留全部已接入 Agent，缺项从当前上下文进入[设置面板](../../../../apps/web/src/components/AgentSetupPanel.vue)，补齐后返回原草稿／目标，不自动发送或调用模型。[Agent 总表](../../../../apps/web/src/components/AgentSettings.vue)按本机程序检测结果呈现，在对应行内展开安装、账号和诊断，与面板复用[设置内容](../../../../apps/web/src/components/AgentSetupContent.vue)。重新检测导致行换组时保留该行和展开态。程序选择使用具名 preload 和系统文件对话框，已补充[独立安装与账号配置](../architecture/2026-12-06-agent-profiles-and-installs.md)。

[原生账号后台](../../../../packages/service/src/agents/native-account.ts)使用 Codex app-server 的账号接口及 Claude 原生 CLI 登录／状态命令，账号凭据留在原生存储。Kona 仅在内存保存有限状态和受限官方 HTTPS 登录链接；取消回收子进程组，Codex 完成通知绑定 loginId。请求超时、异常和原生错误只返回固定提示。WorkBuddy 复用已有独立登录，原开放平台配置保留。

[Manager](../../../../packages/service/src/manager.ts)将登录／状态读取纳入忙碌生命周期；存在任务或相关检查时禁止变更登录，登录期间禁止同 Agent 的启动和配置变化，空闲原生进程先回收。Kona 已知的账号或程序变化使旧连接／模型检查失效；[模型目录](../../../../apps/web/src/components/ModelPicker.vue)缓存包含账号上下文。后台退出取消登录，不重放。

模型检查继续遵循[显式验证决定](../architecture/2026-12-03-default-model-verification.md)，不会因选择 Agent 或打开设置自动发送模型请求；无法确认登录时不声称可用或不可用，保留原生配置尝试路径。调用失败可从任务旁进入诊断。

## Alternatives considered

**继续隐藏不可用 Agent。** 减少选项却隐藏了安装／登录下一步，改为可选并就近补齐。

**强制验证通过才能开始。** 默认模型检查不等于项目配置检查，而且可能消耗额度；保持可选，结果带时间。

**复制账号凭据并统一替换供应商配置。** 改变原生会话归属且扩大变更范围；只封装已核实的原生登录契约，其他 Agent 沿用原客户端。

## Consequences

用户可以在保留任务内容的情况下准备 Agent 并继续执行。状态与执行由后台核验，界面简化不代替供应商认证。独立安装、多账号默认选择和受支持协议的 API 服务配置已在[账号与安装决定](../architecture/2026-12-06-agent-profiles-and-installs.md)落地；原客户端外部改动需重新检查。当前行为和实际验证边界见[接入说明](../../../../docs/agent-setup.md)。
