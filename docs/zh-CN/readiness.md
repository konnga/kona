# 接入状态与已知边界

[English](../readiness.md) · **简体中文**

本文汇总 Kona 当前已落地的 Agent 运行时、平台支持边界及常用验证入口；具体架构取舍见 [Agent Notes](../../.agents/notes/README.md)。

## Agent 接入状态

| Agent | 协议 / 集成方式 | 当前状态与边界 |
| --- | --- | --- |
| Claude Code | `stream-json` + 本地 JSONL 只读历史 | 已接入执行、审批、恢复、多账号/自定义模型服务、原生历史与 OAuth 额度读取 |
| Codex CLI | `app-server`（支持共享 Unix socket） | 已接入执行、审批、异步提问、私密输入、恢复、原生历史、运行中接手与订阅额度读取；URL 授权等未适配交互自动取消 |
| Pi | RPC + Kona 审批扩展 + 官方 SDK 只读历史 | 已接入执行、审批、原生历史、自定义模型服务与 npm 独立安装；当前禁用 MCP/外部扩展，独立二进制暂不支持历史读取 |
| DeepSeek Harness | ACP + 临时只读查询插件 | 已接入执行、审批、恢复、原生历史、自定义模型服务与官方余额读取 |
| Antigravity | ACP (`session/list` + `session/load`) | 已接入执行、审批、原生历史、跨 Agent 移交与额度读取 |
| ZCode | `app-server` | 已接入执行、审批、恢复与原生历史读取（基于已验证 runtime 0.18.0） |
| WorkBuddy（国内 / 国际） | `@tencent-ai/codebuddy-code` (`--acp`) + 原生目录 | 兼容运行时、独立浏览器登录、多账号隔离、审批与原生历史已落地；真实商业账号云端闭环需用户自行登录后核验 |
| 18+ ACP 生态 Agent | 通用 ACP 适配器 | 覆盖 Cursor、OpenCode、Gemini CLI、Kimi Code、Qwen Code、CodeBuddy、TRAE、Qoder、Kiro、GitHub Copilot、MiniMax Code、Goose、Kilo CLI、Cline、Oh My Pi、Hermes、Auggie 等，由本机 CLI 能力驱动 |
| 豆包（开放平台） | Open API（OAuth + PKCE + 轮询） | 开发者配置入口与客户端已实现；待开发者具备应用资质后完成真实联调，暂不支持 SSE 流式与附件 |
| ChatGPT 个人桌面会话 | — | 未接入；官方尚未提供面向个人普通会话的双向控制与历史接口，不以 Codex 编码会话冒充 |

## 平台与功能边界

- **操作系统**：macOS（Apple Silicon）已完成完整桌面、PTY、Git 与打包实测；Windows 与 Linux 已提供构建配置、PTY/Shell 适配及 Linux 后台回归，图形桌面真机实测与正式代码签名/公证仍待补齐。
- **Git 与工作区**：单分支推送与 GitHub PR 已支持完整本地/协议测试，托管平台真实线上账号验收需用户配置本机 `gh` / Git 凭据；暂不包含强制推送、批量推送、LSP 语言服务、全局文件内容搜索或 Agent 操控内置浏览器。
- **多 Agent 协作**：支持一层独立 worktree 子任务分派、父会话协作卡、显式回传与同级 DAG 有界队列；暂不支持自动拆解、嵌套分派、自动合并代码或远程主机执行。

## 常用验证命令

```sh
pnpm arch:check      # 分层架构、跨仓依赖与 i18n 检查
pnpm notes:check     # Agent Notes 格式、本地链接与归档不可变检查
pnpm typecheck       # Vue 渲染层 + Node/Electron 主进程类型检查
pnpm test            # 离线单元测试（不消耗模型额度）
pnpm check           # 完整离线检查（pty:prepare + typecheck + test + build）
pnpm verify --list   # 查看各模块专项桌面/原生运行时验证脚本
```
