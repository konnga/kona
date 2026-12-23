# Agent Note: 独立后台、持久会话与任务工作目录

Status: implemented

## Problem

统一桌面 UI 需要跨不同 Agent 保留任务过程。窗口销毁不应丢掉运行中的会话和审批；不同 Agent 协议、原生会话、代码目录和附件也不能混成一个前端聊天状态。

本决定落实 [多 Agent 提案](../../proposed/architecture/2026-12-02-multi-agent-runtime.md) 的后台与工作目录部分，完整产品接入范围仍在原提案中。

## Decision

[独立服务](../../../../packages/service/src/index.ts) 持有 SQLite 与 Agent 子进程，通过认证的 loopback HTTP 和 WebSocket 向 Electron 主进程提供能力；token 保存在用户数据目录，不传到 renderer。preload 仅暴露具名操作。窗口关闭后服务保留，重开应用连接原服务。

[版本握手](../../../../apps/desktop/src/main/service-client.ts) 使用后台与共享协议源码的构建标识。旧后台忙碌时保留任务，只允许查看、停止和审批等已有会话操作；新任务暂缓。后台用活动操作计数与空闲关闭门闩原子拒绝新请求，客户端经认证请求退出，等待旧描述文件释放后启动新版本。不按 PID 强杀旧后台，不因网络失败自动重放写请求。旧版缺少关闭协议时保留连接并提示人工结束；崩溃后重新启动，Store 标记中断并过期旧审批。

[进程宿主](../../../../packages/service/src/agents/process-host.ts) 通过 IPC 感知服务退出，持有 Agent 的 stdio 和进程组。所有者断开后先请求终止，超时强制回收，正常关闭需等待输出与子进程退出。它避免服务强杀后普通 Agent 继续写入，但不构成 OS 沙箱，也不承诺回收主动脱离进程组的程序。

[Store](../../../../packages/service/src/store.ts) 分别记录项目、会话、原生 ID、运行、消息与附件。启动恢复只将未完成运行标为中断和过期审批，不删除历史或伪称旧任务完成。原生恢复由各适配器完成；ACP 执行优先使用声明的 session/resume，缺少时才使用 loadSession，并核对返回 ID，不将“恢复不重放”与“读取历史”混淆；ACP 加载重放不再复制到应用历史。已有 Codex 会话的只保存引用、按需读取由 [原生会话决定](2026-12-03-native-session-references.md)补充；[原生历史保存决定](2026-12-03-native-history-retention.md)进一步区分新 native 会话的内存正文与旧 local 会话的持久记录，本决定继续约束索引、状态、附件与兼容会话。

[适配器](../../../../packages/service/src/agents/driver.ts) 统一消息、工具、审批和问题事件，分别实现 Claude stream-json、Codex app-server、Pi RPC、ACP v1 与 ZCode Protocol。[工厂](../../../../packages/service/src/agents/factory.ts) 显式选择适配器，不把未知产品隐式当成 ACP。

审批随机 ID 绑定当前进程持有的请求，拒绝、取消或完成后失效。不支持的协议请求明确拒绝，不降级为自动同意。Claude 对控制请求按原生 request_id 去重，收到 control_cancel_request 使对应应用审批过期，迟到重复请求不能复活；相同 ID 的参数改变则停止。回复按父工具作用域、message ID 与流式 block index 对齐，单 block 的 assistant 包不覆盖先前内容；原生 session_id 只由顶层会话更新。

Codex 将 turn/start 的返回 ID 作为本轮绑定依据。启动响应前的事件先有界缓存，随后按 threadId／turnId 核对；不从未经绑定的 turn/started 覆盖轮次。启动中停止会记住停止意图，获得真实 turn ID 后只发送一次 interrupt。旧轮次迟到响应、其他会话输出及审批不能覆盖当前任务；只有 completed 或用户主动停止后的 interrupted 进入对应结束状态，未知状态明确失败。

Codex 按 JSON-RPC 请求 ID 对审批／问题去重，参数改变终止执行；serverRequest/resolved 使当前请求失效，迟到重复请求不能恢复批准入口。只使用本次 accept，不将其升级为 acceptForSession 或持久规则；缺少单次选项时明确拒绝。停止、结束和退出向仍待答请求发送取消并使本地审批过期。原先取消私密问题的限制已由[一次性私密输入决定](2026-12-03-codex-private-input.md)替代：密码框显式提交，答案不进入记录或响应缓存。权限请求仍受应用已有会话和运行绑定约束。

Codex 的标准 MCP 表单按原值和类型提交，支持范围、共享校验与生命周期见 [MCP 表单决定](2026-12-03-mcp-form-elicitation.md)。表单本身不授权网络、文件或后续工具执行；它只把用户显式提交的信息交还请求方。

Codex 的 item/permissions/requestApproval 与命令单次审批单独映射：严格解析 network／fileSystem 的已知字段，用同一对象生成可见范围和返回授权。界面明确显示读写路径、路径模式、系统路径范围、网络是否不限目标及本轮有效期，按钮为“允许本轮权限”。允许只返回请求中的已知权限与 scope=turn，拒绝／停止／会话不匹配返回空权限；未知字段或无法解释的特殊路径整项拒绝，不剥掉未知内容后放行。该类型纳入相同请求去重和撤销机制。Kona 不自动开启 CLI 的实验特性；协议与 UI 验证不等于所有原生平台上的授权执行均已验收，真实调用状态见验收记录。

真实 Codex 权限工具配合本地 Responses 模型替身已验证允许／拒绝，返回的 scope 为 turn；原生请求可能同时在 legacy read/write 与 entries 中包含同一路径，界面合并重复说明，返回对象保持完整。云端专项验证在 60／90 秒内未产生额外权限请求，保留为未通过，不将本地模型替身结果改称云端模型成功。此验证只证明原生工具处理授权响应，不覆盖所有 OS 的文件／网络约束。

ACP 模型选择优先使用 Agent 实际返回的 configOptions，以原样 value 调用 session/set_config_option 并校验确认结果；只有旧 models 字段提供候选时才用 session/set_model。用户输入匹配唯一 value 或显示名称，不猜测 opaque value 的编码。工具更新只覆盖实际返回的字段。结束状态 end_turn 才算普通完成，max_tokens、max_turn_requests、拒绝、外部取消或未知结束均保留未完成信息；用户主动停止由应用运行状态记为 cancelled。

模型目录按所选项目显式读取，返回范围、短生命周期进程和 UI 缓存约束见 [原生模型目录](2026-12-03-native-model-catalog.md)。模型读取属于后台活动操作，不与连接检查的临时 cwd 结果混用。

ACP 权限只接受当前会话当前运行的请求，按原生 JSON-RPC ID 去重，同 ID 参数变化停止运行。收到标准 $/cancel_request 的 requestId 时撤销对应审批；停止、完成和进程退出使未答请求过期，并在连接可用时返回 cancelled。不对恢复历史时或其他会话的请求显示可批准按钮。测试覆盖这些边界，真实 DSH 与 Antigravity 的模型配置和同 ID 恢复另行验证。

ACP 退出优先走已声明的 session/close，等待供应商关闭该会话并刷新原生持久化后再终止进程；关闭过程幂等、拒绝新 prompt。直接终止 DSH 曾丢掉已经通过 ACP 显示的第一轮助手回复，真实 CLI／本地模型替身复现并验证了修复。原生关闭最多等待三秒，超时或失败仍回收进程；这条异常回收路径不能保证供应商尚未落盘的数据。未声明 close 的 Agent 保持原终止机制。

Pi 显式加载 Kona 扩展，对读取以外工具逐次确认，扩展就绪证明缺失则拒绝启动；结束依据是 agent_settled，不是重试之间的 agent_end。ZCode 使用 build 模式、严格无 jsonrpc 字段的消息、带边界和 CRC 校验的会话流；恢复快照不重复写入历史。

ZCode 0.18.0 的真实成功／中断状态分别为 completedSuccess／completedInterrupted，助手正文终态为 complete。真实 CLI 加本地模型替身验证发现旧样本中的 completed 状态不准确，导致已显示回复仍等待结束；现在使用实际词汇，并等待本轮 control 终态，不能仅因 turnHeader 提前结束就丢掉后续正文。外部中断以未完成处理，用户停止则正常收束为取消；开始下一轮后忽略旧 session/send 的迟到响应，第二次并发 prompt 不重置已有状态。控制／配置增量合并缺省字段，结束与停止使审批过期。

[工作目录](../../../../packages/service/src/workspace.ts) 可直接使用项目，或从 Git HEAD 创建独立 worktree。会话记录 cwd 与基线提交，diff 包含后续提交、未提交和新文件；读取新文件拒绝越界软链接。归档不删除工作副本或分支。同一 cwd 的 Kona 会话不同时运行，独立目录可并行。

差异支持旧／新侧行级批注、跨文件汇总和加入原会话草稿，范围与变化处理见 [行级反馈决定](2026-12-03-diff-review-feedback.md)。批注不自动发送，也不改变任务执行权限。

[附件](../../../../packages/service/src/attachments.ts) 保存到随机目录，名称不作为目录；输入限额为单个 10 MB、每轮 10 个／30 MB。第一次发送时和运行记录一并绑定会话，通过文件路径交给 Agent 读取。跨 Agent 移交创建新会话，传递可见历史、附件路径和用户补充，保留同一工作目录与原会话，不声称搬迁隐藏推理。

## Alternatives considered

**由渲染窗口持有 Agent。** 窗口重建、退出或页面切换会与任务生命周期耦合，所以执行与持久化移到独立服务。

**强制所有 Agent 使用 ACP。** Claude、Codex 与 Pi 已提供不同接口，统一应用事件即可，保留原生协议能力。

**按产品名硬编码 ACP 模型命令。** 同一协议下的新旧 Agent 暴露不同配置字段；改由实际返回的候选决定命令，不为缺少候选的 Agent 静默猜测方法。

**用首条 turn/started 推断 Codex 本轮身份。** 该通知可能来自上一轮的迟到事件；等待当前 turn/start 返回值后回放同轮事件。代价是极快输出会暂存在内存，启动队列限于 2000 条／8 MB，超限停止。

**只有一份应用会话历史。** 展示记录不足以恢复 Agent 内部状态，所以同时保存原生 ID，并区分原生恢复和跨 Agent 交接。

**启动新版时直接杀掉旧后台。** 这会丢失正在运行的任务；改用构建握手与原子空闲关闭。既有协议不支持安全退出时不猜测其状态。

**自动清理归档 worktree。** 归档不是删除成果的授权；当前保留文件与分支，清理需另行设计状态核验与明确操作。

## Consequences

窗口可独立于任务运行，附件和目录有明确归属，用户能查看实际改动并给 Agent 反馈。代价是需要维护后台生命周期、认证、数据迁移和多个适配器；Git worktree 本身不是执行沙箱。

真实 Codex／Antigravity 调用、原生恢复和交接已验证；Claude／Pi／DeepSeek Harness 真实进程和本地模型替身驱动的工具审批与原生恢复已验证，ZCode 真实 runtime 加本地模型替身的多轮回复、实际文件审批、审批中停止及原生恢复已验证，云端余额错误单独保留。DeepSeek 另验证审批期间停止不写入、原生关闭后完整历史可读。Claude、DSH、Pi 与 ZCode 的云端模型环境仍有缺口。macOS 上已验证服务强杀后的关联进程回收，仍不能据此推导所有 OS 或脱离进程组场景。具体证据及限制见 [验收记录](../../../../docs/readiness.md)，本决定不将整个开发目标标为完成。

Codex 轮次绑定与审批修复通过真实模型的原生恢复，以及独立临时项目中的命令允许／拒绝和立即停止验证。协议回归负责注入真实服务难以确定触发的迟到响应、身份混淆和撤销事件；二者验证范围分别记录，不把协议替身当作模型行为证明。
