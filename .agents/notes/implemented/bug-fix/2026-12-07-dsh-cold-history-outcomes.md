# Agent Note: 区分 DSH 冷读恢复记录与真实工具失败

Status: implemented

## Problem

DSH 的冷读查询会为尚无持久化结果的工具补入 isError 记录，并为未闭合的尾部轮次补入 interrupted 结束标记。Kona 原先直接将它们映射为工具失败和轮次取消，可能把仍在原客户端运行的持久化前缀显示成失败。同时，已重试后的工具失败独立铺在聊天正文中，容易被理解为整轮失败。

原客户端的文件卡片并非完整保存在原生日志内：已核查本机安装包的 dsh-workspace-changes/src/types.ts、index.ts 与 dsh-session/src/repair.ts，workspace/changes 只保存 turn，列表与增删行数留在原 Host 的 workspaceChanges 服务内。不能把现时 Git 工作目录当作过去轮次的差异。

## Decision

[DSH 读取器](../../../../packages/service/src/agents/dsh-history.ts)保留结构化错误代码。TOOL_OUTCOME_UNKNOWN／TOOL_NOT_STARTED 映射为未知结果；interrupted 轮尾保持 unknown，不显示确认结束的统计。[统一投影](../../../../apps/web/src/conversation-presentation.ts)只在明确 completed 的轮次中，将工具失败收进过程，标题保留失败数，原记录与错误全文仍可展开。失败／取消／未知轮次不整轮折叠。

[轮尾](../../../../apps/web/src/components/TurnCompletion.vue)展示 Kona 实际采集的文件类型与有界路径摘要，最多列出 20 个路径。摘要随运行报告保存；DSH 原生 turn ID 精确关联且唯一时补回原生轮尾。外部导入的 DSH 只有概要声明而无文件数据时，显示不可用原因；当前没有连接原 DSH Host 读取内存概要的能力。

此调整细化了[统一聊天展示](../architecture/2026-12-07-unified-conversation-presentation.md)对已完成轮次失败工具的展示规则，不改变执行状态、审批、工具重试和原生存储。

## Alternatives considered

隐藏全部失败会丢失真实执行记录，因而只对明确完成的轮次折叠过程并保留失败数。按错误文本识别中断容易误判，使用供应商结构化错误代码。用当前 Git 状态补历史文件卡片会混入其他轮次和外部修改，未采用。

## Consequences

读取尚未完整落盘的 DSH 日志时保持未知，刷新后可读到真实完成记录。外部原生文件卡片仍受 Host 内存生命周期限制，未宣称已恢复其文件列表或行数。Kona 自己采集的摘要保留在原运行元数据中，无新增原生正文副本。

针对性测试覆盖未知结果、概要声明、已完成轮次的失败折叠、真实文件采集与原生摘要恢复。界面验证入口为 scripts/verify-dsh-conversation.mjs，使用真实 Electron 与临时文件采集、明确注入的显示记录，无模型调用；用户提供会话另经已安装 DSH 只读核对。
