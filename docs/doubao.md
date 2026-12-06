# 豆包原生 Agent 接入

2026-12-03 核查官方豆包开放平台文档后，实现了开发者应用配置、OAuth + PKCE、原生会话列表／创建、历史分页、文本发送、指定回复停止与状态轮询。**用户目前还没有开放平台应用，已明确先开发配置入口；没有进行真实授权或真实 Agent 任务调用。**

该接口代表授权用户在豆包工作中操作 Agent，记录由豆包保存。不是火山方舟模型 API，也不表示 Kona 已取得本机豆包进程的任意控制能力。公开文档说明原生会话和消息会同步到豆包工作客户端、飞书中的豆包工作及豆包 App。

## 配置入口

在「Agent → 豆包 → 配置与连接」填写自有开发者应用的 App ID 和 App Secret。默认回调为 `http://127.0.0.1:47630/oauth/doubao/callback`，可更换未占用的非特权端口；必须在开放平台登记完全相同的重定向 URL。官方 OAuth 示例使用 localhost 回调，但本产品所用 IP／端口登记及真实授权尚未通过账号实测。

官方调用流程要求 ISV 资质、应用权限和用户授权；应用是否可用、用户范围及 IP 白名单均由开放平台管理。创建应用和提交企业资料不由 Kona 自动完成。正式公共分发需要另行确认平台的原生客户端／服务端 OAuth 架构，不能把共享 App Secret 嵌入安装包。本入口供用户自己的应用本机联调。

请求的已核实 scope：

| Scope | 用途 |
| --- | --- |
| `doubao:session:list` | 原生会话列表 |
| `doubao:session:create` | 创建会话 |
| `doubao:session:get` | 获取会话状态 |
| `doubao:session_message:list` | 分页读取消息 |
| `doubao:session.event:write` | 发送用户消息或打断指定回复 |
| `offline_access` | 获取可轮换的刷新令牌 |

不申请用户资料、联系人或删除会话权限。`doubao:session.event:read` 已核实但尚未请求，因为本轮使用轮询，SSE 尚未实现。

保存不会发起网络请求；用户点击「浏览器授权」才打开官方授权页。Kona 验证随机 state，使用 S256 PKCE，在主进程交换授权码；监听五分钟后超时，取消后迟到结果无效。密钥和令牌经系统 safeStorage 加密，保存在用户数据目录的 `doubao.credentials`，不回传到渲染进程。密码输入保存／关闭后清空，不写 localStorage；磁盘加密不是对本机用户输入全过程的隐身保证。

刷新令牌为一次性使用。Kona 合并并发刷新，在发出请求前将旧 refresh token 标为已消费并写入加密存储，再保存成功响应的新 token。响应丢失、解析失败或崩溃时不重放旧 refresh token，提示重新授权；这样可能需要重新登录，但不会反复使用失效凭据。HTTP 401 会清除当前失效授权，保留应用配置；权限不足不等同账号失效。

## 会话与任务

授权后点击「读取豆包会话」加载原生列表，选择会话读取最近消息，可加载更早记录。创建操作只创建空会话；填写文本并点击发送才提交 `user.message`。会话名称最多 60 字，文本最多 65535 字。

发送只表示已受理。界面按会话和消息状态展示“正在回复”“已停止”“回复失败”等，并在可见时每三秒轮询。网络失败保留已加载数据并退避到最长三十秒。切换或关闭会话会使旧请求的显示结果失效；重新打开等待旧读取结束再请求当前会话。授权失效同时清除内存历史与草稿，迟到响应不能恢复旧记录。只有指定 assistant 回复进入 `completed`、`failed`、`cancelled` 才呈现相应结果，不能因为 HTTP 200 或收到部分内容而当作完成。

停止提交 `user.interrupt`，携带界面正在显示的回复 ID，不向其他会话发停止。关闭面板或退出 Kona 只停止观察，不等同终止豆包任务。需要客户端工具授权的 `requires_action` 状态提示用户在豆包处理；未实现审批提交协议。会话列表、正文及产物摘要只在界面内存，不复制进 Kona SQLite。重新打开从豆包读取。

所有请求使用官方固定域名，拒绝重定向。创建、发送、停止每次生成 UUID；同一会话的重入提交被拒绝。请求失联不自动重发，不因 HTTP 409 生成新 UUID 重试，避免重复创建或执行。用户应先刷新原生列表／消息确认结果。

列表和消息采用官方分页令牌，重复令牌明确报错；显示最多 1000 个会话、1000 条消息或约 8 MB 文本，达到上限提示。单次网络读取上限 8 MB、二十秒超时。未知状态和不匹配的会话／回复 ID 拒绝展示为成功。

## 当前边界

- SSE 的事件概述与生成的响应示例存在原始事件／包装示例差异，需真实账号确认后实现流式内容及断点重连。目前轮询只能取得已完成的内容块，不能提供逐字预览。
- 文件上传、产物下载、模型选择、插件／伙伴选择、会话删除尚未实现。产物名称和摘要按文本展示，不自动访问其中的外链或下载文件。
- 不指定本机 cwd、Git worktree，也未验证模型运行于用户本机。该入口单独呈现，不冒充本机 CLI 会话。
- 应用资质／权限／回调登记、真实 OAuth、原生任务、停止及实际客户端同步均待用户拥有应用后联调。

## 验证

`tests/doubao.test.ts` 使用明确 HTTP 替身，验证 state/PKCE、取消、刷新令牌一次性消费和并发合并、失联后不复用、路径和分页、会话／消息绑定、指定回复停止、错误脱敏、HTTP 401 和重复提交。不是模型验收。

`pnpm verify:doubao-ui` 在真实 Electron、实际 preload 和 DoubaoConnection 中注入合成授权与 HTTP，覆盖列表、历史、发送、终态轮询、定向停止、创建、关闭视图不停止、旧轮询期间返回与重开、授权失效后的成功历史响应丢弃，以及桌面／深色／窄屏。常规桌面验收另外保存／删除合成配置，检查系统加密文件不含明文、状态不返回密钥，并检查配置页的桌面／深色／窄屏截图。没有用户凭据进入测试。

公开无凭据的 GET `/open-apis/agent/v1/sessions?page_size=1&order=desc` 实际返回 HTTP 400、错误码 99991661（`.verification/doubao-public-endpoint.json`），只证明端点存在认证边界，不是接通证明。

## 官方依据

均于 2026-12-03 在官方文档页面实际展开字段和权限说明核查：

- [调用流程](https://open.doubao.com/document/doubao-developer-guide/openapi-call-flow)
- [事件概述](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session-event/event-overview)
- [创建会话](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session/create)
- [会话列表](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session/list)
- [会话详情](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session/get)
- [消息列表](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session-message/list)
- [提交消息与打断事件](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session-event/create)
- [回复流](https://open.doubao.com/document/uAjLw4CM/ukTMukTMukTM/doubao/agent-v1/session-event/stream)

认证及授权目录中的「获取授权码」「获取 user_access_token」「刷新 user_access_token」明确了 authorize/token 域名、PKCE、scope 与一次性 refresh token；本地核查摘要在 `.verification/doubao-docs/contracts-2026-12-03.md`。
