# Agent Note: 外部 ZCode 会话实时跟看与进行中状态

Status: implemented

## Problem

ZCode 客户端正在运行某会话时，Kona 打开同一原生会话后内容与状态长期停滞：

1. [NativeTranscript](../../../../apps/web/src/native-transcript.ts) 仅将 `codex` 与 `claude` 纳入 `livePollAgents`，ZCode 不会自动轮询。
2. [后台监听](../../../../packages/service/src/manager.ts)只对 `CodexHistory` 与 `ClaudeHistory` 传入文件观察回调，ZCode 数据库写入不会触发 `native-rollout` 通知。
3. 冷读用的 ZCode `app-server` 对其他进程正在执行的会话报告 `status: 'idle'`，且 [zcode-history.ts](../../../../packages/service/src/agents/zcode-history.ts) 未输出 `activity`、`currentWork` 或 `running` 状态，无法呈现运行中的思考、工具与耗时。
4. 审计中还发现 [NativeTurnStatus.vue](../../../../apps/web/src/components/NativeTurnStatus.vue) 在进行中思考时误将标签显示为「正在执行」，且 [SplitConversationPane.vue](../../../../apps/web/src/components/SplitConversationPane.vue) 与 [App.vue](../../../../apps/web/src/App.vue) 的 `liveCodexTurn` / `showNativeCurrentWork` 仍把部分行为限制在 Codex／Claude。

## Decision

复用现有 Codex／Claude 实时跟看通道（延续[外部 Codex 轮次状态](2026-12-08-external-codex-turn-activity.md)），不引入新的协议或前端直连：

1. **统一 `observe` 回调**：[NativeHistoryReader.read()](../../../../packages/service/src/agents/native-history.ts) 新增可选 `observe(paths)` 参数，[Manager.nativeHistory()](../../../../packages/service/src/manager.ts) 对所有读取器统一传入 `this.rolloutWatch.observe(...)`。
2. **监听 ZCode 会话数据库作为唤醒信号**：`zcodeSessionDatabase()` 解析 `ZCODE_SESSION_DB_PATH` 或 `<ZCODE_HOME|~/.zcode>/cli/db/db.sqlite` 及其 `-wal` 文件；仅作变化唤醒信号，会话内容仍只来自 `app-server` 的 `session/list` 与 `session/messages`。
3. **基于未结束记录判定活动**：`zcodeHistoryItems()` 将未完成助手消息中尚无结束时间的片段或 `state.status === 'running'` 的工具标为 `state: 'running'`；`zcodeTurnActivity()` 与 `zcodeCurrentWork()` 输出 `activity`、`currentWork`（含最新思考／工具与本轮 `outputTokens`）。与 Codex 一致，超过两分钟无新写入的开放记录降级为 `unconfirmed`。
4. **按冷读成本限速轮询**：实测本机 ZCode 冷启 `app-server` 并读取单会话约 0.6–1.3 秒（热进程约 0.1 秒）。[NativeTranscript](../../../../apps/web/src/native-transcript.ts) 将 `'zcode'` 加入 `livePollAgents`，并配置 `readSpacing`：变更触发读取最小间隔 2 秒，空闲轮询兜底 10 秒。
5. **修复进行中状态展示**：[NativeTurnStatus.vue](../../../../apps/web/src/components/NativeTurnStatus.vue) 优先按 `progress.kind === 'thinking'` 显示「思考过程」；[App.vue](../../../../apps/web/src/App.vue) 与 [SplitConversationPane.vue](../../../../apps/web/src/components/SplitConversationPane.vue) 对 `zcode` 开放 `liveCodexTurn`，分屏面板的 `showNativeCurrentWork` 与主视图保持一致。

## Alternatives considered

**直接用 SQLite 查询替代 `app-server`。** 可省去冷启开销，但会耦合厂商内部表结构与迁移风险；目前仍以 `app-server` 作为内容唯一来源，仅监听数据库文件变化。

**保持与 Codex 相同的 120 ms / 2 s 轮询频率。** ZCode 每次冷读都需要拉起进程（约 0.6–1.3 s），高频轮询容易堆积进程并拖慢系统。改为 2 s 变更防抖 + 10 s 空闲兜底，兼顾及时性与开销。

**仅凭 `session.status === 'running'` 判定进行中。** 冷读 `app-server` 对外部进程会话返回 `idle`，会漏掉真实运行状态。改以未完成消息与 `running` 片段为证据，并设两分钟新鲜度阈值防止崩溃会话永久转圈。

## Consequences

打开外部 ZCode 会话后，原客户端的思考、工具执行、完成与新轮次都能在约 1.8–2.4 秒内自动同步到 Kona，无需手动刷新；两分钟无新写入时明确降级为未确认。状态仍是原生记录的有界观察，不接管审批或停止，也不写入 Kona `runs`。

验证范围：
- 单元测试：[zcode-live-history.test.ts](../../../../packages/service/tests/zcode-live-history.test.ts) 与 [native-transcript.test.ts](../../../../apps/web/tests/native-transcript.test.ts)（覆盖开放轮次判定、两分钟阈值、环境变量路径、数据库监听信号、2 s / 10 s 限速）。
- 真实 Electron 界面（协议替身 app-server + 模拟数据库文件）：验证 `running` → 空闲轮询 → `finished`（工具收起且无转圈，展开可见输出）→ `thinking`（「思考过程」标签），以及桌面浅色、深色与 390 px 窄屏布局（未向真实 ZCode 发送消息）。
- 真实 ZCode CLI 只读核对（`/Applications/ZCode.app/Contents/Resources/glm/zcode.cjs`，仅 `session/list` 与 `session/messages`）：读取 `sess_531919a4-0c52-44a5-9cef-e001081846fc`（50 条展示项，`activity.state === 'failed'`，热读 102 ms、冷进程读 1254 ms），并确认 `cli/db/db.sqlite` 与 `-wal` 均存在且被传入 `observe`。

当前用户行为见[工作区说明](../../../../docs/workspace.md)。
