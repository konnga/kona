# Agent Note: 按项目读取 Agent 原生模型目录

Status: implemented

## Problem

原会话设置只提供模型文本框。ACP 的模型 value 可能是不透明编码，不等于模型名称；不同项目也可能选择不同 provider 或模型配置。用户需要直接选取 Agent 真实提供的候选，同时保持原生账号和模型选择语义。

## Decision

[具名后台接口](../../../../src/service/manager.ts)按 Agent 和项目启动短生命周期运行时，读取原生目录后关闭。Claude 从 initialize 响应读取 models，Codex 用分页 model/list，Pi 用 get_available_models，DeepSeek Harness／Antigravity 用创建会话返回的 configOptions，旧 ACP 则读取 models；ZCode 从 session/create 的 settings.model.available 读取完整候选，过滤 disabledReason。ZCode 的 session/read 只返回当前模型，不能拿它冒充完整目录。实际启动 cwd 为所选项目。模型元数据只返回 id/name，经数量、长度和重复标识检查，不把完整 provider 对象或凭据交给界面。

同 Agent／项目并发读取合并，最多三项读取，纳入后台忙碌状态，读取期间拒绝改该 Agent 执行路径，关闭服务回收读取进程。三十秒期限加上有界关闭；Kona 不为读取创建本地会话、run 或正文记录。

Claude 使用 no-session-persistence，Codex 使用 ephemeral thread，Pi 使用 no-session，ZCode 使用 deferred session；ACP 的标准模型目录依赖 session/new，会初始化空原生会话，供应商可能保留其元数据。随后优先 session/close 刷新关闭，不调用 prompt。加载原生配置或插件也不等于第三方进程完全无副作用，因此仅在用户点击“读取模型／刷新模型”时查询，不在启动或打开设置时自动运行。

[ModelPicker](../../../../src/renderer/src/components/ModelPicker.vue)使用 Buddy UI 选择器，提供默认模型、原生候选和手动填写；未接入目录的 Agent 保留文本框。模型 ID 原样存入新会话并交给适配器，不解码 ACP value、不把标签当 ID。当前目录只缓存于界面内存，按 Agent、执行路径、版本、Kona 已知的账号上下文和项目隔离；关闭再打开设置可复用，切换 Agent／项目清除旧选择，迟到结果丢弃。列表失败不发任务、不自动改选模型。原生配置变化由用户刷新目录，真实任务仍由 Agent 最终校验可用性。

ZCode 选择模型先读取原生候选，再用 session/setModel 发送 providerId/modelId 及推理等级。保持同一当前模型时沿用它当前有效等级，否则使用候选声明的默认等级；没有有效默认值明确失败，不猜测等级。设置后读取当前状态确认才允许发送 prompt。首次真实选择因缺少 reasoningLevel 失败，修复后真实运行时确认生效；云端推理仍未验证。

## Alternatives considered

**硬编码模型名称。** 会落后于供应商和用户的自定义 provider，且无法构造 ACP 的不透明值，不采用。

**将连接探测的目录全局缓存。** 连接探测运行于临时目录，不能代表用户项目的配置；采用项目范围内的显式读取。

**把整个 provider 对象回传界面。** Pi 等原生模型对象含有超出选择所需的配置；只输出模型标识与显示名称。

**所有 Agent 都强制提供下拉列表。** 尚未确认 GUI 产品的可用目录契约，保留手动填写，不用假候选掩盖缺口。

## Consequences

已用真实 Claude、Codex、Antigravity、DeepSeek Harness、临时配置的真实 Pi 和社区分发中的真实 ZCode 运行时验证目录读取，不发送模型 prompt；这不证明账户有额度或每个候选模型都能调用。独立协议回归验证项目作用域、并发合并、分页重复、目录限额、敏感配置不回传和 Kona 本地会话不增加。界面验收记录见 [验证说明](../../../../docs/verification.md)。

目录读取需要启动原生进程；ACP 的空会话元数据由供应商管理。模型目录能力继续按实际接口扩展，不能把当前六类读取器称为所有 Agent 的完整模型管理。
