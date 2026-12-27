# Agent 接入、账号与模型服务

[English](../agent-setup.md) · **简体中文**

Kona 在「设置 → Agent」统一管理本地 Agent CLI 的发现、安装、登录、模型服务与多账号配置。新建会话或任务时，即使所选 Agent 尚未就绪，也可以在当前界面补齐安装或配置，原有草稿与任务目标保持不丢失。

## 安装与可执行路径

- **自动发现**：点击「检测本机 Agent」扫描已支持的本地可执行程序并读取版本。优先使用 `PATH` 中的独立 CLI，未找到时自动回退到桌面端内置 CLI（Codex / ChatGPT 桌面端、Claude 桌面端、DeepSeek Harness、ZCode、WorkBuddy、OpenCode、Goose）。
- **独立安装器**：支持从 npm 官方源将 Codex（`@openai/codex`）、Claude Code（`@anthropic-ai/claude-code`）、Pi（`@earendil-works/pi-coding-agent`）与 WorkBuddy CLI（`@tencent-ai/codebuddy-code`）安装到 Kona 独立目录，先展示包名与版本号、校验可执行入口并运行 `--version` 通过后启用，不覆盖系统原有程序。
- **自定义路径**：任意支持 CLI 模式的 Agent 均可直接指定已有可执行文件路径。
- **状态核验**：「检查连接」仅验证协议握手；「验证默认模型」由用户主动触发一次真实模型请求，两者分离展示，不以“找到程序”等同于模型可用。

## 模型服务（零漂移路由）

在「设置 → Agent → 账号与模型服务」或「设置 → 模型服务」中可添加命名 API 服务配置，按子进程环境变量隔离注入，**不改写全局 CLI 配置文件**。选择配置仅作用于新创建的会话；已创建会话始终绑定原配置，已有关联会话的配置不允许删除。

| Agent | 协议 | 说明 |
| --- | --- | --- |
| Codex | OpenAI Responses | 填写服务商模型 ID |
| Claude Code | Anthropic Messages | 填写服务商支持的 Claude 模型 ID |
| Pi | OpenAI Chat Completions | 填写服务商模型 ID（运行时使用 `kona/<model>`） |
| DeepSeek Harness | Anthropic Messages | 选择运行时支持的准确模型 ID |

- **地址与凭据安全**：仅允许 `https://` 或本机 loopback `http://`（拒绝内嵌账号密码、查询参数与 fragment）；API Key 经 Electron `safeStorage` 系统加密存储，仅在后台内存解密并以环境变量传入子进程，不写入 SQLite 或回传渲染层，系统密钥服务不可用时拒绝明文回退。

## 登录与多账号

- **Codex**：通过 `app-server` 读取原生账号状态并发起浏览器 ChatGPT 登录；支持新增独立登录账号（使用独立原生 home）。
- **Claude Code**：通过 `claude auth status --json` 读取状态、`claude auth login --claudeai` 发起原生登录；支持新增独立登录账号与多套 API 服务配置。
- **WorkBuddy 国内版 / 国际版**：支持基于公开 `@tencent-ai/codebuddy-code`（`codebuddy --acp`）的独立浏览器登录与多账号隔离，凭据分别存入 `workbuddy-account.credentials` / `workbuddy-ai-account.credentials` 并按需刷新，原生会话分别对应 `~/.workbuddy` 与 `~/.workbuddy-ai`（支持环境变量覆盖）。另保留面向自有开发者的国内开放平台 Local Assistant 配置入口（OAuth 回调 + 账号共享消息流）。
- **豆包（开放平台，待联调）**：在「设置 → Agent → 豆包」提供自有开发者应用（App ID / App Secret、OAuth + S256 PKCE）的本机配置与会话轮询入口；当前需开发者具备开放平台应用资质后联调，不冒充本机 CLI 会话。
- **其他 Agent**：沿用各自原生登录与配置（含 Antigravity、ZCode 及 18+ ACP 生态 Agent）。

## 运行边界

- 登录或账号检查进行期间，锁定同 Agent 的新执行、改路径与切换账号，防止会话串号。
- 后台重启后自动从系统加密库恢复已绑定会话的 API Key；密钥库不可用时拒绝启动，但不影响停止任务与只读浏览。
- 原生凭据与日志由各 Agent 自身管理；退出 Kona 本地账号不等同于供应商远程注销。
