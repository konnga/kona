# Agent Note: 按项目读取 Agent 原生模型目录

Status: implemented

## Problem

原会话设置只提供模型文本框。ACP 的模型 value 可能是不透明编码，不等于模型名称；不同项目也可能选择不同 provider 或模型配置。用户需要直接选取 Agent 真实提供的候选，同时保持原生账号和模型选择语义。

## Decision

[具名后台接口](../../../../packages/service/src/manager.ts)启动短生命周期运行时，读取原生目录后关闭。新会话使用所选项目和 Agent 账号，已有会话使用绑定账号和实际工作目录。Claude 从 initialize 响应读取 models，Codex 用分页 model/list，Pi 用 get_available_models，DeepSeek Harness／Antigravity 用创建会话返回的 configOptions，旧 ACP 则读取 models。ZCode 从 session/create 的 settings.model.available 读取候选并过滤 disabledReason。界面接收经校验的模型标识和名称，以及 Codex 实际声明的思考档位与默认档位。

同 Agent、工作目录和账号的并发读取合并，最多三项读取，纳入后台忙碌状态。读取期间拒绝改该 Agent 执行路径，关闭服务回收读取进程。目录读取限时三十秒，期间只启动临时运行时。

Claude 使用 no-session-persistence，Codex 使用 ephemeral thread，Pi 使用 no-session，ZCode 使用 deferred session，DeepSeek Harness 探测与目录读取额外通过临时 `--patch` 将 `session-persistence-jsonl` 重定向到临时目录并禁用 `session-projection-cache`（进程退出后删除），避免在用户项目目录留下空原生会话。其他 ACP Agent 的标准模型目录依赖 session/new，供应商可能保留空会话元数据，随后优先用 session/close 关闭。查询由模型选择器读取或用户点击刷新触发。

[ModelPicker](../../../../apps/web/src/components/ModelPicker.vue)统一提供会话、分屏和任务所需的模型目录、分组、搜索与刷新。[任务表单](../../../../apps/web/src/components/ModelPickerField.vue)只保存模型 ID，使用当前 Agent 账号，不切换供应商或展示无法保存的思考档位与上下文窗口。未接入目录的 Agent 在任务表单中保留文本框。模型 ID 原样存入新会话并交给适配器，不解码 ACP value、不把标签当 ID。当前目录只缓存于界面内存，按 Agent、执行路径、版本、Kona 已知的账号上下文和项目隔离；关闭再打开设置可复用，切换 Agent／项目清除旧选择，迟到结果丢弃。列表失败不发任务、不自动改选模型。原生配置变化由用户刷新目录，真实任务仍由 Agent 最终校验可用性。

[Codex 输入框](../../../../apps/web/src/App.vue)从目录提供模型列表和该模型的离散思考档位。当前已有消息的实际运行参数仍来自 Codex 原生记录。新选择随下一次手动发送进入 `turn/start`，并与本次运行一同保存为会话偏好。后续轮次可复用这一偏好与原生会话 ID。

ZCode 选择模型先读取原生候选，再用 session/setModel 发送 providerId/modelId 及推理等级。保持同一当前模型时沿用它当前有效等级，否则使用候选声明的默认等级；没有有效默认值明确失败，不猜测等级。设置后读取当前状态确认才允许发送 prompt。首次真实选择因缺少 reasoningLevel 失败，修复后真实运行时确认生效；云端推理仍未验证。

## Alternatives considered

**硬编码模型名称。** 会落后于供应商和用户的自定义 provider，且无法构造 ACP 的不透明值，不采用。

**将连接探测的目录全局缓存。** 连接探测运行于临时目录，不能代表用户项目的配置；采用项目范围内的显式读取。

**把整个 provider 对象回传界面。** Pi 等原生模型对象含有超出选择所需的配置，界面只消费模型选择所需的字段。

**所有 Agent 都强制提供下拉列表。** 尚未确认 GUI 产品的可用目录契约，保留手动填写，不用假候选掩盖缺口。

## Consequences

已用真实 Claude、Codex、Antigravity、DeepSeek Harness、临时配置的真实 Pi 和社区分发中的真实 ZCode 运行时验证目录读取，不发送模型 prompt；这不证明账户有额度或每个候选模型都能调用。独立协议回归验证项目作用域、并发合并、分页重复、目录限额、敏感配置不回传和 Kona 本地会话不增加。界面验收记录见 [验证说明](../../../../docs/readiness.md)。

目录读取需要启动原生进程；ACP 的空会话元数据由供应商管理。模型目录能力继续按实际接口扩展，不能把当前六类读取器称为所有 Agent 的完整模型管理。
