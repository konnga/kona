# WorkBuddy 原生运行时兼容接入

Kona 新增 WorkBuddy 国内版与 WorkBuddy AI 国际版的独立账号入口。两者使用公开 npm 包 `@tencent-ai/codebuddy-code` 的 `codebuddy --acp` 运行、WorkBuddy 浏览器登录与对应原生会话目录。无需在这个入口填写第三方应用 Client ID／Secret。原有“配置与连接”仍是国内开放平台的账号共享本机助手，和本入口并存。

截至 2026-12-03：两种版本的登录状态接口均实际返回各自官方登录页；真实 CodeBuddy CLI 2.176.0 已通过本地模型替身的回复、模型目录、文件写入允许／拒绝／停止和原生历史／恢复验证。**还没有使用真实 WorkBuddy 账号完成登录、续期或云端模型调用。**本地模型测试使用合成 API Key；它验证 CLI 协议和文件执行，不证明 WorkBuddy 令牌计费通道已通过。

## 使用

1. 安装公开 CLI：`npm install -g @tencent-ai/codebuddy-code`。或者在 Kona 的“Agent → WorkBuddy／WorkBuddy AI → 执行路径”指定已有 `codebuddy`。当前验证版本为 2.176.0。
2. 点击对应版本的“账号登录 → 在浏览器登录”，在供应商页面完成登录。Kona 等待最多五分钟，可以取消。此流程不读取桌面应用的加密登录，也不回退到 CodeBuddy 已登录账号。
3. 登录后选择该 Agent 和项目；可以读取模型目录或新建任务。原生历史默认由 Agent 保存，Kona 仅保留会话引用和状态。
4. 已有 WorkBuddy 会话在“原生会话”中按项目读取并继续；继续前结束 WorkBuddy 原客户端中的同一任务。无法可靠检测外部客户端正在写入，不允许两边同时操作同一会话。

国内与国际账号独立存入 `workbuddy-account.credentials` 和 `workbuddy-ai-account.credentials`，通过 Electron safeStorage 加密。状态接口只返回账号名称、有效期、登录状态和固定错误提示。访问令牌经具名主进程路径传给认证的本机后台，只保留内存，并在启动子进程时传入环境；刷新令牌不发送给后台或 CLI。Kona 不把任何令牌写入 SQLite，原生 CLI 对自身运行数据的记录不由此保证。

刷新在令牌临近过期、准备执行时发生，并发请求合并。旧刷新令牌先从加密存储中消费，发出一次请求后不能重放；响应丢失需要重新登录。旧进程的令牌不能原地更换，下一轮在同一原生 ID 上重启运行时。仍有任务或检查时不能退出／切换账号；结束后可以退出，退出 Kona 本机账号不等于供应商远程注销。

## 会话与目录

运行配置位于 Kona 数据目录的 `workbuddy-runtime/workbuddy` 或 `workbuddy-runtime/workbuddy-ai`。只把 `projects` 和 `blobs` 链接到原生数据目录；不共享 CodeBuddy 的认证、settings、MCP 或插件目录。不覆盖已有冲突目录或错误链接。

- 国内默认 `~/.workbuddy`，可由 `WORKBUDDY_CONFIG_DIR` 指定。
- 国际默认 `~/.workbuddy-ai`，Kona 可用 `WORKBUDDY_AI_CONFIG_DIR` 指定测试或自定义目录。
- 运行时明确使用 default 权限模式，关闭其他 MCP 配置来源和 settings 来源；不复制原客户端专家、连接器、技能或插件配置。
- 新建和继续均由 CLI 写入原生会话。Kona 的历史读取是有上限的只读 JSONL 解析，核对会话 ID、真实 cwd 和目录范围，跳过子 Agent／软链接，不能读取部分写入或不兼容数据。
- 当前 CLI 没有 ACP `session/list`，不把 `session/load` 当作只读浏览；列表与正文从原生文件读取。分页与内容版本绑定，历史变化后要求刷新。
- 冷读取最多 32 MB／20000 条每文件，列表总读取量 64 MB，显示正文 8 MB。非文本附件只显示提示，未做原生图片还原。

## 兼容接口边界

此方案参考 Antumi 固定提交 `ee5d3db293000110576d5518ca1d103aeb20ad5d` 的 WorkBuddy 文档、账号和适配器实现，再针对 Kona 的进程与存储结构实现。不是复制 Antumi 全套账号、插件、签到、媒体生成或自动换号功能。

登录使用供应商官方客户端使用的 `/v2/plugin/auth/state`、`/v2/plugin/auth/token`、`/v2/plugin/login/account` 和刷新接口，携带 WorkBuddy 客户端标识及兼容版本 5.9.3。这些不是对第三方承诺稳定的开放平台接口，可能变化或受到账号使用规则限制。界面在发起登录前说明这一点。没有通过破解、读取或解密官方桌面登录来获取账号。

请求固定在国内 `copilot.tencent.com`、国际 `www.workbuddy.ai`，拒绝重定向；登录页 origin 只允许核实过的对应官方站点，不能把返回 URL 任意打开。所有失败提示不原样回显供应商响应或令牌。

真实账号 OAuth／计费／模型调用、国际版账号行为、官方桌面端实时同步、所有 CLI 版本，以及专家／连接器／插件／图片视频能力均未验收。**已实现兼容入口，不等于已完成两种 WorkBuddy 产品的全部接入验收。**

## 验证

- `pnpm verify:workbuddy-acp`：真实公开 CLI＋本地 Chat Completions 替身，使用隔离配置和原生目录，合成 API Key、WorkBuddy 身份请求头。两种版本均完成模型目录、回复、历史、原生 ID 恢复及实际 Write 的允许／拒绝／停止；不调用真实账号模型。
- `pnpm verify:workbuddy-account-ui`：真实 production main、preload、后台与界面，供应商 HTTP／CLI 使用明确替身。验证两种版本登录、系统加密、不回传令牌、主进程向后台注入正确版本令牌、native 模式正文零入库、审批／历史和运行中退出保护，以及桌面／窄屏／深色。
- 单元测试：登录域名范围、取消后迟到结果不存储、一次性刷新、原生目录和项目过滤、文件不变、分页变化、链接冲突及登录缺失时禁止启动。

参考：[Antumi WorkBuddy 文档](https://github.com/flyhero/antumi/blob/ee5d3db293000110576d5518ca1d103aeb20ad5d/docs/WORKBUDDY.md)、[公开 CLI](https://www.npmjs.com/package/@tencent-ai/codebuddy-code)、[旧开放平台入口](workbuddy.md)。
