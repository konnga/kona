# Agent Note: MCP 表单以结构化用户回答返回

Status: implemented

## Problem

Codex 的 MCP 工具可以发出补充信息表单。原有 question 卡片只有字符串回答，不能表达 false、数字、多选数组、必填范围或选项值和显示标签的区别；直接以文本提交会改变表单语义。

## Decision

[Codex Driver](../../../../packages/service/src/agents/codex.ts)接入 mcpServer/elicitation/request 的标准 mode=form，要求它关联当前 thread 和 turn；无法关联轮次、URL 模式、OpenAI 扩展表单或身份验证模式返回 cancel。请求沿用原生 ID 去重、参数变化停止、serverRequest/resolved 撤销、停止／结束使请求过期的现有机制。

[解析器](../../../../packages/service/src/agents/mcp-form.ts)严格处理平面 object：文本、有限数字／安全整数、布尔值、字符串单选与字符串多选。保留 required、上下限、默认值、选项原值和标签，以及 email／uri／date／date-time 格式检查。支持的结构来自当前 Codex 生成的 MCP 2025-11-25 类型；嵌套对象、任意 JSON Schema 组合、未知约束及私密字段声明整项拒绝，不剥除字段后继续。最多 30 个字段、每项 100 个选项、文本 20000 字符；不访问 schema URI 或答案 URI。

[共享校验](../../../../packages/shared/src/input-form.ts)供 UI 和后台使用，后台再次验证才发送原生响应。缺少可选字段代表省略，false／0／空字符串／空数组保持各自语义；默认值仅预填供用户修改，不自动提交。选项映射使用独立 UI 值，支持空字符串原值。字段名拒绝 prototype 相关键，答案不允许增加当前表单之外的字段。

[表单卡片](../../../../apps/web/src/components/InputFormCard.vue)使用 Buddy UI 展示来源服务器、说明和控件。点击“提交信息”校验后返回 accept 和结构化 content；“拒绝”返回 decline；取消运行／过期返回 cancel，后两者 content=null。不会把 decline 与 cancel 当成空的成功回答。提交、拒绝或过期后清空界面草稿，不把回答内容附加进 Kona 历史；原生服务可能自行保存回答。native 模式下表单说明和默认值同其他正文只留后台内存，local 模式按已有设置保存表单请求。

## Alternatives considered

**继续用字符串问答。** 无法保持 boolean／number／array 类型，也容易把标签替换掉原值，因此新增结构化表单数据，不改变已有问答协议。

**通用 JSON Schema 渲染。** 当前没有覆盖递归对象、组合约束或私密输入的合适交互，采用明确受支持的平面表单集合；未知内容拒绝，不宣称完整 JSON Schema 支持。

**收到 URL 模式就打开浏览器或自动确认。** 认证和外部交互需要独立的授权及完成契约，不与标准表单混同，本实现不会跟随或打开 URL。

**接受无 turnId 的请求。** MCP 本身允许独立请求，但 Kona 的可回答状态绑定活跃运行；尚无独立于任务的交互收件箱，当前明确取消无关联请求。

## Consequences

真实 Codex app-server 配合本地 stdio MCP 服务与本地 Responses 模型替身，已验证标准表单转发、原值和类型保持、accept／decline 返回至服务端。协议回归覆盖未知字段、默认值校验、撤销、停止、重复请求和跨会话拒绝。该证据不等同于云端模型选择 MCP 工具成功，也不覆盖所有第三方表单或 URL 授权，详见 [验收记录](../../../../docs/readiness.md)。

后台、preload 和 UI 共享新表单类型，已有普通问题仍使用原字符串接口。组件库不承担协议、验证或持久化，依赖方向保持不变。
