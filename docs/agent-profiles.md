# 账号、模型服务与独立安装

「Agent → 连接与账号」中的「账号与模型服务」提供原生默认配置和已添加的命名配置。选择配置只影响之后创建的会话；每个已创建会话保存配置标识，继续运行、读取原生历史和验收时沿用原配置。已有关联会话的配置不能删除，防止历史不可读取。更改服务地址或模型时新增配置，不覆盖已有会话的配置。

## 模型服务

新增 API 服务时填写名称、服务地址、默认模型和 API Key。支持：

| Agent | 接口协议 | 模型要求 |
| --- | --- | --- |
| Codex | OpenAI Responses | 填写服务商提供的模型 ID |
| Claude Code | Anthropic Messages | 填写服务商支持的 Claude 模型 ID |
| Pi | OpenAI Chat Completions | 填写服务商模型 ID，运行时使用 `kona/模型ID` |
| DeepSeek Harness | Anthropic Messages | 选择运行时支持的准确模型 ID；自定义名称不会自动创建原生模型候选 |

服务地址允许 HTTPS，或本机 loopback HTTP；拒绝含用户名、密码、查询参数和 fragment 的 URL。密钥由 Electron 系统加密保存，渲染界面只负责一次提交，提交／关闭后清空。后台通过认证本机通道接收密钥，仅在内存保存，再以运行进程环境变量传给原生 Agent。配置文件只保存环境变量引用，不复制密钥到 SQLite 或模型配置。操作系统密钥服务不可用时拒绝保存，不回退明文。

新增和选择不会调用模型。检查连接、读取模型以及可选模型验证继续使用对应配置。运行时本身对网络、日志和历史的行为由对应 Agent 决定；Kona 的存储规则不能承诺第三方不记录输入或工具结果。

## 多账号

Codex／Claude 可以新增「独立登录账号」，在 Kona 数据目录创建独立原生 home，再从原生浏览器流程登录。原有默认账号不复制。已创建会话的账号固定；更换身份时新建配置。默认环境仍沿用 Agent 自己的配置。

WorkBuddy 国内版／国际版均可添加多个独立账号，使用各自加密凭据文件和会话目录。新默认账号不改变旧会话的运行身份和历史目录；不会回退到 CodeBuddy 默认登录。默认配置可以在旧任务运行时切换，旧进程保持原账号；账号／模型检查期间暂缓切换，运行中不能退出对应账号。

当前没有自动换号、合并供应商历史或通用额度查询；供应商未提供已核实接口时不展示虚构用量。ZCode／Antigravity 继续使用其原生配置，没有把上面的 API 协议任意套用到它们。

## 安装

未找到 Codex、Claude、Pi 或 WorkBuddy／WorkBuddy AI 所需 CLI 时，可选择「安装 Agent」。Kona 从 npm 官方注册表读取版本，显示包名和准确版本；用户选择「安装此版本」后，在 Kona 独立目录下载并校验包与可执行入口，执行 `--version` 成功才启用。原有程序不覆盖；取消／失败清理本次临时目录，重启不会自动重放安装。

当前来源为 `@openai/codex`、`@anthropic-ai/claude-code`、`@earendil-works/pi-coding-agent`、`@tencent-ai/codebuddy-code`。需要本机 Node.js／npm；Claude 运行发布包的安装脚本，其余三类禁用安装脚本。安装器不会运行任意粘贴的 Shell 命令。尚未核实稳定安装源的 Agent 保留选择已有程序入口。

## 证据

- `agent-install-live.json`：实际 npm 下载和本地安装 Codex 0.174.0、Claude 2.1.337、Pi 1.8.0、CodeBuddy 2.189.0，四者执行版本检查通过；不等于模型账户可用。
- `agent-profiles-native.json`：上述真实运行时中的 Codex／Claude／Pi 加上已安装 DSH，通过本机模型替身执行两轮；切换默认配置后原会话仍使用旧密钥、保留原生 ID 并读取原历史。没有调用云端模型。
- `agent-profiles-ui.json`：生产 Electron／主进程加密／后台／SQLite 验证表单、密钥不回传、不落元数据、旧会话绑定、重启注入密钥和三种布局。
- `workbuddy-profiles.json`：生产主进程与两套合成账号验证凭据隔离和旧会话身份／历史；真实 WorkBuddy 账号授权仍待完成。
