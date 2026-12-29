<div align="center">

<img src="resources/icon.png" alt="Kona" width="92" />

# Kona

**为优质的多 Agent 操作体验而来**

<p> 
  <a href="https://github.com/konnga/kona/releases/latest"><img src="https://img.shields.io/github/v/release/konnga/kona?logo=github&amp;label=release&amp;color=1f6feb" alt="最新版本" /></a>
  <a href="https://github.com/konnga/kona/releases"><img src="https://img.shields.io/github/downloads/konnga/kona/total?logo=github&amp;label=release%20downloads&amp;color=2ea043" alt="发布版下载量" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/konnga/kona?color=d29922" alt="开源协议" /></a>
  <a href="https://konnga.github.io/kona/"><img src="https://img.shields.io/badge/website-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-1f6feb" alt="官网" /></a>
</p>

<p>
  <a href="README.md">English</a> ·
  <b>简体中文</b> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="README.es.md">Español</a>
</p>

<p>
  <a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-macos-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-macos-light.svg" /><img src="docs/assets/download-macos-light.svg" alt="下载 macOS 版" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-windows-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-windows-light.svg" /><img src="docs/assets/download-windows-light.svg" alt="下载 Windows 版" height="38" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/konnga/kona/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/download-linux-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="docs/assets/download-linux-light.svg" /><img src="docs/assets/download-linux-light.svg" alt="下载 Linux 版" height="38" /></picture></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kona-flow-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/kona-flow-light.svg" />
  <img src="docs/assets/kona-flow-light.svg" alt="Kona 多 Agent 架构节点流向图" width="100%" />
</picture>

</div>

---

## 特性

<table>
<tr>
<td width="34%" valign="middle">

### 多会话分屏并行

同一窗口最多并排展开 3 个实时 Agent 会话并自由拖拽比例，同步推进开发与评审、直观对比多 Agent 输出，告别频繁切页。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/split-panes-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/split-panes-light.webp" />
  <img src="docs/assets/shots/split-panes-light.webp" alt="Kona 多会话分屏并行" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 多 Agent 协作与省流编排

支持「规划 + 实现 + 只读评审」等角色编排：通过异构模型分层路由、精简上下文注入、并行合并回传与静默免唤醒主控，实打实节省 Token 与费用，完成后一键合并分支。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/collaboration-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/collaboration-light.webp" />
  <img src="docs/assets/shots/collaboration-light.webp" alt="Kona 多 Agent 协作与实时省流统计" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 三栏工作台与后台保活

同窗驱动 20+ 本机 Agent，支持就地切换模型与 `@` 文件引用；独立后台服务托管真实进程，关窗不中断且支持跨 Agent 移交。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/workbench-light.webp" />
  <img src="docs/assets/shots/workbench-light.webp" alt="Kona 三栏桌面工作台" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 行级 Diff 批注与精细 Git

点选差异行或范围即可行内批注并一键发回 Agent 修订，内置按行暂存、状态栏切分支、三方冲突编辑与 GitHub PR。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/diff-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/diff-light.webp" />
  <img src="docs/assets/shots/diff-light.webp" alt="Kona 行级 Diff 批注与审查" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 工作总览与 Worktree 编排

所有待审批与运行中任务集中收口，一键 **允许 / 拒绝 / 停止**；支持独立 Git worktree 并发子任务、角色模板与依赖队列。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/overview-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/overview-light.webp" />
  <img src="docs/assets/shots/overview-light.webp" alt="Kona 工作总览与并行 Worktree 审批" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 编辑器、PTY 终端与预览

内置多语言代码编辑器与 `⌘⇧F` 全局搜索，对话下方停靠关窗保活的真实 `node-pty` 终端，并用隔离浏览器直接预览 `localhost`。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/terminal-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/terminal-light.webp" />
  <img src="docs/assets/shots/terminal-light.webp" alt="Kona 内置真实 PTY 终端与工作区" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 零侵入路由与 Skills / MCP

自定义供应商与 `cc-switch` 只读导入按子进程隔离注入，不改本机全局配置；统一查看并跨 Agent 同步 Skills 与 MCP。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/providers-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/providers-light.webp" />
  <img src="docs/assets/shots/providers-light.webp" alt="Kona 零侵入模型供应商路由画布" width="100%" />
</picture>
</td>
</tr>
<tr>
<td width="34%" valign="middle">

### 统一用量与费用看板

自动聚合本机多来源 Agent 日志，呈现年度活跃热力图、每日 Token 趋势、缓存命中率与预估费用明细。

</td>
<td width="66%" valign="middle">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shots/usage-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/shots/usage-light.webp" />
  <img src="docs/assets/shots/usage-light.webp" alt="Kona 多来源 Token 用量热力图与费用看板" width="100%" />
</picture>
</td>
</tr>
</table>

---

## 支持的 Agent

Kona 直接驱动你本机已安装的真实 CLI 与运行时——沿用原生账号、读取原生模型目录并继续终端已有会话，不锁专有格式。

### 深度原生与专用运行时接入

| Agent | 协议 | 原生历史 / 恢复 | 自定义供应商 | 说明 |
| --- | --- | :---: | :---: | --- |
| **Claude Code** | `stream-json` | ✓ | ✓ | 原生模型目录、写入审批、会话恢复与隔离供应商路由 |
| **Codex CLI** | `app-server` | ✓ | ✓ | 真实模型执行、命令审批、权限控制、原生恢复与跨 Agent 移交 |
| **Pi 1.7+** | `rpc` | ✓ | ✓ | 真实进程运行时、Kona 写入审批扩展与自定义供应商 |
| **DeepSeek Harness (DSH)** | `acp` | ✓ | ✓ | ACP 运行时、原生历史留存与自定义模型路由 |
| **Antigravity** | `acp` | ✓ | — | 真实 ACP 执行、原生历史读取与跨 Agent 移交 |
| **WorkBuddy / WorkBuddy AI** | `acp` | ✓ | ✓ | 独立多账号配置与原生历史接入 |
| **ZCode** | `app-server` | ✓ | — | 真实 runtime 驱动与原生会话历史 |

### ACP 生态（Agent Client Protocol）

Kona 同时开箱即用支持以下 18 个兼容 ACP 协议的本机 Coding Agents：

<p>
  <kbd>Cursor</kbd>&nbsp;
  <kbd>OpenCode</kbd>&nbsp;
  <kbd>Gemini CLI</kbd>&nbsp;
  <kbd>Kimi Code</kbd>&nbsp;
  <kbd>Qwen Code</kbd>&nbsp;
  <kbd>CodeBuddy</kbd>&nbsp;
  <kbd>TRAE</kbd>&nbsp;
  <kbd>Qoder</kbd>&nbsp;
  <kbd>Qoder CN</kbd>&nbsp;
  <kbd>Kiro</kbd>&nbsp;
  <kbd>GitHub Copilot</kbd>&nbsp;
  <kbd>MiniMax Code</kbd>&nbsp;
  <kbd>Goose</kbd>&nbsp;
  <kbd>Kilo CLI</kbd>&nbsp;
  <kbd>Cline</kbd>&nbsp;
  <kbd>Oh My Pi</kbd>&nbsp;
  <kbd>Hermes</kbd>&nbsp;
  <kbd>Auggie</kbd>
</p>

> **推进中**：豆包（开放平台配置已就绪）与 ChatGPT 个人工作区接入的当前边界见 [接入状态](docs/zh-CN/readiness.md) 与 [Agent 接入说明](docs/zh-CN/agent-setup.md)。

---

## 安装

### 从 GitHub Releases 下载安装包

面向 **macOS**、**Windows** 与 **Linux** 的桌面安装产物将通过 **[GitHub Releases](https://github.com/konnga/kona/releases/latest)** 持续打包发布：

| 平台 | 架构 | 安装包格式 |
| --- | --- | --- |
| **macOS** | Apple Silicon (`arm64`) / Intel (`x64`) | `.dmg` / `.zip` |
| **Windows** | `x64` / `arm64` | `.exe`（安装程序）/ `.zip` |
| **Linux** | `x64` / `arm64` | `.AppImage` / `.deb` |

1. 前往 [GitHub Releases](https://github.com/konnga/kona/releases/latest) 下载对应平台的最新版本。
2. 确保本机已安装并登录至少一个支持的 Agent CLI（如 `claude`、`codex`、`pi` 或任意 ACP CLI），或在 **设置 → 模型供应商** 中配置自定义服务。
3. 启动 **Kona**，应用会自动识别并接入本机可用环境。

<details>
<summary><b>从源码构建与运行</b></summary>

需要 **Node.js >= 22.13** 与 **pnpm**。

```sh
pnpm install

# 启动桌面开发环境（可用 KONA_HOME 指定隔离数据目录）
pnpm dev
```

常用验证与打包命令：

```sh
pnpm test            # 单元测试（离线，不消耗模型额度）
pnpm check           # 链接校验、类型检查、单元测试与完整构建
pnpm package         # 打包当前平台的桌面安装产物
pnpm verify --list   # 列出各模块专项验证脚本
```

</details>

---

## 开发者

感谢所有参与设计、构建和打磨 Kona 的贡献者。

[![Kona 贡献者列表](https://contrib.rocks/image?repo=konnga/kona&max=100)](https://github.com/konnga/kona/graphs/contributors)

---

## 接下来看

- [Agent 接入](docs/zh-CN/agent-setup.md) — 本机 CLI 发现、内置安装、多账号与零漂移模型路由
- [Skills 与 MCP](docs/zh-CN/agent-capabilities.md) — 跨 Agent 管理、同步与发现 Skills 与 MCP 服务
- [会话与工作区](docs/zh-CN/workspace.md) — 会话分屏、原生历史、代码编辑器、内置 PTY 终端与浏览器
- [Git 工作区](docs/zh-CN/git-workspace.md) — 文件和选行暂存、行级批注、三方冲突、分支历史、推送与 GitHub PR
- [工作总览](docs/zh-CN/work-overview.md) — 多 Agent 总览、独立 Worktree 子任务、DAG 队列与角色模板
- [用量看板](docs/zh-CN/usage-dashboard.md) — 42 来源 Token 统计、自定义计价与底栏剩余额度
- [设置说明](docs/zh-CN/settings.md) — 主题外观、偏好设置与键盘快捷键
- [接入状态](docs/zh-CN/readiness.md) — 各 Agent 适配矩阵、已知边界与验证命令
- [架构决策](.agents/notes/README.md) — 关键工程设计与取舍记录

---

## 开源协议

Kona 以 **[GNU Affero General Public License v3.0](LICENSE)**（`AGPL-3.0-only`）开源：修改后分发本软件，或通过网络向用户提供服务，都须以相同协议提供对应源码。

仓库内随附的第三方数据与移植代码保留各自协议，详见 [`resources/licenses/`](resources/licenses) 与 [usage-adapters NOTICE](packages/service/src/usage-adapters/NOTICE.md)。
