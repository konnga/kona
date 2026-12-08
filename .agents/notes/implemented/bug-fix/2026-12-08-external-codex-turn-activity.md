# Agent Note: 外部 Codex 轮次状态与 Kona 运行计时分开

Status: implemented

## Problem

用户截图中，同一条用户消息已经进入 Kona，但 Codex 桌面显示正在思考与停止按钮，Kona 没有活动提示，状态栏仍是「执行 0s」。此前完成的是历史正文和条目更新，没有将外部客户端轮次生命周期接入会话视图；仅调整轮询不能补出这个状态。

只读核对用户指定的「调研 Kona 的 Token 用量追踪方案」：Codex chat 连接器报告 inProgress；独立 app-server thread/read 报 notLoaded，thread/turns/list 报 interrupted 且无 completedAt。对应 rollout 文件确有 task_started，后续有当前 turn_id 的 item_completed，尚无本轮结束事件。实际 Kona 窗口还在使用旧后台，native.read 没有新 activity 字段；重新载入构建后才具备新能力。

## Decision

[原生状态读取](../../../../src/service/agents/codex-rollout-state.ts)仅从绑定账号 thread/read 返回的 rollout 路径读取生命周期元数据。检查当前 CODEX_HOME 的 sessions／archived_sessions、普通文件、软链接、文件身份、session_meta 原生 ID 与 canonical cwd；读取首部最多 1 MB、尾部最多 4 MB，忽略不完整末行，允许正常追加，拒绝替换、截断和观察到的原地改写。renderer 不提供任意路径。

最新轮次使用原生 turn.startedAt 排序，避免迟到的上一轮条目抢占当前状态。task_started 确认本轮已开始，当前 turn_id 的后续事件更新观察时间；task_complete／turn_aborted 结束状态。超过两分钟没有新证据的未结束记录显示 unconfirmed，不保证长期静默或异常退出的旧轮次仍在运行。明确的服务端结束时间优先，保留 completed／cancelled／failed；仅有冷读 interrupted 而无结束时间时也只能显示未确认，不能据此宣布停止。

[NativeTranscript](../../../../src/renderer/src/native-transcript.ts)即使正文不变化也更新 activity；旧页加载不覆盖当前活动，切会话／来源／Kona 执行清除旧活动，读取失败把先前运行信号降为未确认。活动不写入 Kona runs、不改变 SQLite session.state。

[外部状态行](../../../../src/renderer/src/components/NativeTurnStatus.vue)在会话尾部显示「Codex 正在处理」与本轮时长；状态不足时显示「本轮尚未确认结束」。不把无法区分的内部思考、等工具或等模型统一伪称为“正在思考”。[状态栏](../../../../src/renderer/src/components/SessionStatusBar.vue)显示 Codex 本轮时间，Kona 累计执行继续在详情中单独说明。外部运行不会出现不可用的 Kona 停止按钮；已观察到外部处理中时禁止从此窗口再发起同一会话，停止仍由原客户端控制。

会话导航也消费外部活动：Codex 列表读取保留 path，以相同账号／cwd／文件身份检查读取近期 rollout 的最后明确轮次；较旧文件不读取正文。关联本地会话时保留匹配 profile 的原生条目，避免本地 idle 遮住外部 running。窗口可见时每五秒更新 Codex 列表；当前已打开会话的较新活动直接传给导航，等待后台安全更新时仍能复用已观察状态。会话标题右侧复用 Buddy UI 的 12px spinner，完成／过期停止；阻塞等待与错误继续用各自标记，状态不写入 Kona 的执行记录。

## Alternatives considered

**只刷新消息或根据用户消息生成转圈。** 缺少生命周期事实，可能在早已结束、被中断或未执行的请求后虚构运行。使用明确开始／结束记录和有限新鲜度。

**直接使用独立 app-server 的 active／interrupted。** 已在实际外部运行时观察到错误语义，冷读状态不能充当跨进程控制状态。

**调用 thread/resume 获取原生执行控制。** 会影响原客户端执行归属；当前只读观看不恢复任务，不发送 prompt、不接管审批和停止。

## Consequences

即使模型尚无正文，Kona 也可基于本轮开始记录显示处理状态；结束事件会自动清除转圈。计时不再将外部执行误显示为 Kona 的零秒。

状态仍是原生记录的有界观察，不是跨客户端逐 token 或内存状态订阅。日志缺失、超过读取上限或两分钟没有新记录时明确降级；外部静默长任务可能显示未确认。实际记录和截图证据、协议替身的结束／超时场景分别记录于[验证说明](../../../../docs/verification.md)。
