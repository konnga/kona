# WorkBuddy 国内版开放平台接入

独立本机 Agent 的新增账号入口见 [WorkBuddy 原生运行兼容接入](workbuddy-runtime.md)，该入口无需第三方开发者应用；本文只介绍保留的 Local Assistant 开放平台路径。

截至 2026-12-03，Kona 实现了用户自有开发者应用的本机配置、OAuth 授权流程和 Local Assistant API 客户端。**尚未使用真实开发者应用完成授权或任务调用**，界面配置可用不等于供应商接入验收完成。WorkBuddy AI 国际版独立跟踪，不复用国内版凭据或推定 API 相同。

## 使用入口

进入「Agent → WorkBuddy → 配置与连接」，填写自己的 Client ID、Client Secret 和 OAuth 回调地址，保存后点「浏览器授权」。密钥留空保留原值；更换 Client ID 时必须填写该应用的密钥。更换应用、密钥或回调会清除旧授权。

默认回调为 `http://127.0.0.1:47629/oauth/workbuddy/callback`，可以改成另一未占用的非特权端口；路径固定。它必须和开放平台登记值逐字相同。**公开文档没有确认允许 loopback HTTP 回调，此路径仍需账号联调验证**；如果平台不接受，必须补充服务端 OAuth／回调转接，不能通过随意替换地址绕过检查。

本机助手需要 `user.localassistant.readable`、`user.localassistant.invokable` 两项 scope；不申请用户资料、联系人或云端任务权限。OAuth 浏览器仅接收 Client ID、回调、scope 和随机 state，回调码只交给主进程交换，十分钟超时；取消后迟到结果不生效。

授权后点击「检查在线状态」；本机助手在线才启用发送。配置页可见时自动读取历史，以最新消息 ID 增量更新，每 5 秒检查一次，定期重新读取最近一页；可点击「加载更早消息」按页查看。隐藏窗口、关闭配置页、修改配置、重新授权或退出应用会暂停自动更新，迟到结果不再写回当前视图。网络失败保留已显示消息并退避到最长 60 秒，不自动重发任务。

这是账号共享的本机助手消息流，不是每个 Kona 项目的独立会话。发送成功只表示取得 message_id，不能推导任务结束。请求失联时先查看 WorkBuddy 历史确认。初次打开和跟随新回复时滚到最新消息，翻看旧记录时保留阅读位置。消息 ID 去重／更新，当前视图最多保留 1000 条、约 8 MB 文本，超过会提示只保留最近消息。供应商 offset 分页可能受其他入口的新消息影响；当前不会将此视图宣称为完整导出或任务事件日志。

## 凭据与正式分发边界

官方文档要求 clientSecret 不暴露于前端或客户端代码。正式公共产品应把开发者应用密钥与 token 交换放在受控服务端；**本版的本机自有应用配置是开发者联调路径，并未实现服务端 OAuth，也不声称满足正式分发架构要求**。不得将开发者共享密钥写入源码、Electron 包或默认配置。后续确认平台的原生应用授权方案后再决定是否保留此路径。

当前只有用户主动输入的自有应用密钥进入密码框，提交后清空；保存的密钥与 access/refresh token 经 Electron safeStorage 加密，文件为 Kona 数据目录的 `workbuddy.credentials`，不写入 SQLite settings、日志或 localStorage。系统密钥存储不可用或 Linux 退化为 basic_text 时拒绝保存，不降级明文。配置和状态接口只返回 secretSet、authorized 等信息，不能读取密钥。HTTP 401、刷新时 invalid_grant／invalid_client 会使当前授权失效，并清除本机保存的失效 token，保留应用配置以便重新授权；无 refresh_token 的过期授权不会显示为已授权。网络错误和 HTTP 403 不主动删除凭据。迟到的旧 token 错误不能清除更新后的 token。移除本机配置不等于开放平台撤销授权，也不会终止供应商任务。

## 已实现与能力缺口

调用仅指向 `https://www.workbuddy.cn`，禁止 HTTP 重定向。实现官方授权码交换、到期刷新、在线检查、文本消息发送、历史分页与增量查询。令牌刷新合并并发请求，发送不自动重试，响应限额 4 MB，网络请求二十秒超时；错误不原样显示供应商可能回显的凭据。

本机 API 文档未提供创建独立 session、指定 cwd、停止任务或轮次完成标记。它虽然描述 permission_response，但本机消息中的完整审批请求载荷与一般工具同意／拒绝语义未确认；Kona 目前只呈现返回内容，审批和停止由用户在 WorkBuddy 中处理。不让 WorkBuddy 进入编码会话的 Agent 下拉框，不将其称为支持 Git worktree、原生恢复或统一审批。

授权／连接状态由 Electron 主进程持有，关闭整个 Kona 结束本机回调监听。任务仍由 WorkBuddy 持有；Kona 没有发送停止指令。云端任务的 ACP/SSE 接口是另一能力，本次没有实现，也没有用云端任务替代本机助手。

## 验证

`tests/workbuddy.test.ts` 验证本机 HTTP 回调的 state、重复／迟到回调、权限不足、并发刷新、配置失效、失效 token 清理、历史分页和增量参数、发送错误不重放及错误脱敏，供应商 HTTP 使用明确替身。`tests/workbuddy-feed.test.ts` 验证轮询生命周期、关闭后迟到结果、消息更新和去重、退避、分页重复与内存上限。

`pnpm verify:desktop` 使用真实 Electron 和系统密钥存储保存合成测试密钥，检查文件不含明文、状态不返回密钥、密码框清空、退出重开应用后的解密重载／移除以及桌面、窄屏、深色布局；不进行真实 OAuth，不调用供应商模型。

`pnpm verify:workbuddy-ui` 使用隔离的真实 Electron、实际 preload 和主进程客户端，注入合成授权与 HTTP 替身，验证已授权界面的分页、增量回复、只提交一次、网络中断保留记录、失效授权停用发送，以及桌面／深色／窄屏显示。它不访问供应商网络，也不证明真实账号授权成功。

公开端点的无凭据 GET 返回 HTTP 401（`.verification/workbuddy-public-endpoint.json`），只能证明存在认证边界。用户尚未输入开发者配置，因此没有真实授权、在线设备或任务回复的成功证据。

## 官方依据

- [Open API Reference](https://open.workbuddy.cn/en/docs/openapi)：OAuth 与 Local Assistant API，2026-12-03 直接获取官方页面核查。
- [Third-Party App](https://open.workbuddy.cn/en/docs/third-party-app)：应用登记与权限。

不是 Connector API（让 WorkBuddy 调用第三方工具），也不是默认使用 CodeBuddy 的 Agent Harness。

## WorkBuddy AI 国际版核查

2026-12-03 直接读取 `workbuddy.ai` 官网和文档。其 [CLI HTTP API 页面](https://www.workbuddy.ai/docs/cli/http-api)标题使用 WorkBuddy Code CLI，但页面仍有 CodeBuddy 标识，启动示例是 `codebuddy --serve`。这只能证明该 CLI 的 HTTP 能力，尚不能证明它控制国际版 WorkBuddy 桌面助手或复用该应用的会话／账号。当前未将其作为 WorkBuddy AI 完整接入，未复制国内 OAuth 配置到国际端点。

同日补查官网 `llms.txt`：它将 WorkBuddy 定义为办公桌面产品，将 CodeBuddy 单列为同团队的编码产品，并列出聊天平台远程 Assistant 的操作指南；没有由此得到可供 Kona 调用的国际版独立会话控制契约。继续保留待接入状态。

2026-12-03 再次读取官方文档索引后，确认原 Assistant 链接已改为 [Assistant Remote Control](https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Assistant-Remote-Control)，当前正文可访问。页面明确聊天平台消息进入同一个 Assistant 会话，但没有提供 Kona 所需的独立会话控制契约。不能把国内端点换域名使用，也不能据此证明国际开放接口不存在。

官方首页脚本也已可读取，下载接口返回国际版 5.11.7.44923190 和 ZIP 的 SHA-256。下载只得到 212992／475190695 字节，校验未通过，未运行或安装。HTTP Range 只读取了 ZIP 目录尾部，可确认 WorkBuddy AI.app 和内置 cli 资源；文件名不足以证明可独立运行或复用该应用会话。现有国内版未被替换，未使用账号、密钥、内部认证信息或向聊天平台发消息。仍需可用的国际版客户端或公开独立控制契约，事实摘要保存在 `.verification/workbuddy-international-recheck.json`。
