# Agent Note: Codex 私密回答只作一次性交接

Status: implemented

## Problem

[运行时决定](2026-12-03-runtime-workspaces.md)原先取消所有 isSecret 问题，因为普通文本输入不能正确呈现其隐私要求。这样会阻断需要用户私密输入的任务；仅增加密码框又会让答案进入 Codex 请求的重复响应缓存。

## Decision

[问题解析器](../../../../packages/service/src/agents/codex-questions.ts)保留 Codex 的 isSecret 语义，校验问题、标识、选项和回答限额。私密问题使用密码输入，不显示明文选项，不预填、不自动提交；空值只能选择跳过，非空值原样交还，不 trim 或转换。它仅适用于 Codex 原生 requestUserInput，不扩大 MCP 私密表单的支持范围。

[界面](../../../../apps/web/src/components/ConversationItem.vue)复用 Buddy UI BTextField，输入只在当前组件内存；提交、跳过、请求终止和组件卸载均清空。相同请求的状态刷新不清空正在填写的草稿。跳过时连同普通字段都不发送草稿。界面说明接收方为 Codex，其原生记录和工具可能保留或使用答案。

[Driver](../../../../packages/service/src/agents/codex.ts)沿用当前 thread／turn／request 的绑定、参数签名检查、撤销和停止语义。包含私密字段的整份响应仅写入 Agent stdin 一次，不保存在重复响应缓存。发送后将请求标为已处理，重复通知不重放答案；原生解决通知释放普通请求的缓存。问题状态仍可记录，但回答值不附加到 ChatItem、SQLite、设置或日志。提交失联不自动重发。

旧桌面版本可能在后台忙碌时继续连接新后台。主进程通过请求头明确声明 private-input-v1；[后台兼容层](../../../../packages/service/src/client-capabilities.ts)向未声明能力的客户端仅返回状态提示，不返回私密表单或 requestId，并拒绝它们对该请求的回答。旧客户端仍能停止任务。此声明用于版本兼容，不替代本机认证或 Agent 权限。

## Alternatives considered

**继续取消全部私密问题。** 保持了原先边界，但无法完成合法输入交互。现在有明确密码输入和一次性提交路径，替代该限制；旧机制与当前范围在运行时决定互链。

**仅把输入控件改成 password。** 只能遮蔽屏幕文本，无法阻止协议重放缓存保留值，因此同时调整响应生命周期。

**持久保存加密回答以便恢复。** 用户希望沿用 Agent 原生会话；Kona 无需再维护一份私密内容。关窗或切换会话后需要重新输入，待处理请求由仍运行的后台保留。

**只在新版界面识别 secret 标记。** 旧界面会把未知字段显示成普通文本输入，因此必须由后台按客户端能力屏蔽交互并阻止回答。

## Consequences

Kona 不主动保存或回显提交的输入，但不能保证 Codex、模型或工具不将其再次输出、写文件或保存在原生历史中；后续 Agent 输出仍按用户选择的 native／local 模式处理。这是应用数据流约束，不是内存擦除、输入法或操作系统级保密保证。

协议回归覆盖单次提交、不缓存／重放、拒绝、撤销、停止、参数变更和非法字段。真实 Codex 0.172.0 配合本地模型替身验证请求、接受、跳过和停止，Kona local 模式的数据库没有输入值；使用隔离 CODEX_HOME 和合成值，仅测试配置开启 default_mode_request_user_input，不改变用户配置。公开模型工具描述未展示 isSecret 字段，本测试验证原生协议与实际运行时处理，不宣称云端模型自然产生此请求。界面和包的实际验证结果见 [验收记录](../../../../docs/readiness.md)。
