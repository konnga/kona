<div align="center">

<img src="resources/icon.png" alt="Kona" width="76" />

# Kona

### 让你的本机 Coding Agents 在同一个工作台里协同干活。

打开一个窗口，就能并行驱动 Codex、Claude Code、DeepSeek Harness、WorkBuddy、Antigravity、Pi 等本机 CLI；<br>
看代码、批注 diff、分 worktree 派任务、切模型供应商、看 Token 用量，都在同一处收口。<br>
用的还是你已经装好的 CLI 和登录，不锁专有格式，不改本机配置。

[三分钟上手](#三分钟上手) · [核心体验](#核心体验) · [支持的 Agent](#支持的-agent) · [还有什么](#还有什么) · [常见问题](#常见问题)

</div>

---

## 核心体验

<table>
<tr>
<td width="50%" valign="top">

### 多会话并行，关窗也不中断

同一窗口分屏推进多个 Agent，既可以绑定 Git 项目，也可以选「不在项目中工作」在隔离空目录里随时开聊。独立后台服务托管真实进程，关掉窗口任务继续跑，重开直接恢复输出与待处理审批；已有的原生 CLI 会话可直接继续，也能跨 Agent 无缝移交。

[会话状态](docs/session-status.md) · [原生会话](docs/native-sessions.md)

</td>
<td width="50%" valign="top">

### 看完 diff 直接批注，发回让 Agent 改

内置目录树、全项目文件名/内容搜索（`⌘⇧F`，树形/列表视图）与多语言编辑器。在 Git 面板按文件、代码块或单行精细暂存，点行号写下修改意见，一键汇总发回当前会话修订；冲突解决、远程推送与 GitHub PR 一气呵成。

[Git 工作区](docs/git-workspace.md) · [文件与搜索](docs/file-workspace.md) · [Pull Request](docs/pull-requests.md)

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 独立 Worktree 派任务，进度收在一处

把大活拆成子任务，从固定提交派生独立 Git worktree 并发执行，配合依赖队列与角色模板互不踩脏工作区。所有待你点头的审批、运行中的任务与每轮验收结果集中收在侧栏「总览」，不再满屏找终端。

[工作总览](docs/work-overview.md) · [任务与看板](docs/tasks.md) · [子任务分派](docs/delegations.md)

</td>
<td width="50%" valign="top">

### 零侵入模型路由，能力与用量一站管

自定义模型供应商支持从 `cc-switch` 只读导入，仅在进程启动时隔离注入，绝不覆盖你本机 CLI 的全局配置。统一查看、对比与跨 Agent 同步 Skills 和 MCP，并自动聚合本机多来源日志呈现 Token 趋势、热力图与预估费用。

[账号与配置](docs/agent-profiles.md) · [Skills 与 MCP](docs/agent-capabilities.md) · [用量看板](docs/usage-dashboard.md)

</td>
</tr>
</table>

## 三分钟上手

先在本机装好并登录至少一个 Agent CLI，打开 Kona 后会自动识别可用环境：

1. **发起会话或任务** — 选一个项目（或直接点「不在项目中工作」），选好 Agent 和模型，交代需求开始执行；需要隔离改动时开启副本（worktree）模式。
2. **放手去做别的事** — 多开分屏并行跑其他会话，所有等你审批、出错或已完成的事项都会汇总在「总览」里。
3. **审阅与行级批注** — 在右侧面板看文件、查 diff、在具体代码行上写批注发回给 Agent 修订，或直接打开内置终端与预览浏览器核对效果。
4. **验收并交付** — 满意后在 Git 面板按块或按行暂存提交，直接创建或关联 GitHub PR。

## 支持的 Agent

<p>
  <kbd>Codex CLI</kbd>&nbsp;
  <kbd>Claude Code</kbd>&nbsp;
  <kbd>DeepSeek Harness (DSH)</kbd>&nbsp;
  <kbd>Antigravity</kbd>&nbsp;
  <kbd>WorkBuddy / WorkBuddy AI</kbd>&nbsp;
  <kbd>Pi 1.7+</kbd>&nbsp;
  <kbd>ZCode</kbd>&nbsp;
  <kbd>豆包</kbd>
</p>

直接驱动你本机已安装的真实运行时与登录，支持读取原生模型目录、继续已有会话及跨 Agent 移交。

<details>
<summary><b>各 Agent 能力支持与当前验证边界</b></summary>

| Agent | 原生会话 / 模型目录 | 自定义供应商 | 当前验证状态 |
| --- | :---: | :---: | --- |
| **Codex CLI** | ✓ | ✓ | 已实测真实模型调用、原生恢复、审批、权限与交接 |
| **Antigravity** | ✓ | — | 已实测真实模型调用、原生历史与交接 |
| **Pi 1.7+** | ✓ | ✓ | 已实测真实进程与写入审批扩展 |
| **Claude Code** | ✓ | ✓ | 真实 CLI + 本地替身验证通过，云端凭据待联调 |
| **DeepSeek Harness (DSH)** | ✓ | ✓ | 真实 CLI + 本地替身验证通过，官方云端凭据待联调 |
| **WorkBuddy / WorkBuddy AI** | ✓ | ✓ | 真实 CLI + 本地替身验证通过，官方 OAuth 待联调 |
| **ZCode** | ✓ | — | 真实 runtime + 本地替身验证通过，云端待联调 |
| **豆包** | 开放平台接口 | — | 界面与协议已就绪，待开放平台账号联调 |
| **ChatGPT** | — | — | 开发中 |

完整验收证据与剩余缺口见 [当前交付与验收缺口](docs/readiness.md) 与 [验收记录](docs/verification.md)。

</details>

## 还有什么

- **内置真实 PTY 终端与预览浏览器** — 交互式终端支持尺寸自适应与窗口重连；消息和终端里的 `localhost` 链接直接在内置浏览器打开，且与本机 Agent 权限隔离（[终端](docs/terminal.md) · [浏览器](docs/browser.md)）。
- **多语言编辑器与外部冲突保护** — 支持主流语言与 `.sh`、Vue、Go、SQL、TOML、Dockerfile 及无后缀 Shebang 脚本高亮与查找替换；文件在外部被改时保留草稿并支持对比（[编辑器](docs/editor.md)）。
- **角色模板与并发队列** — 把常用职责、默认 Agent/模型和计划保存为角色模板，配合同级子任务依赖与有界并发队列推进复杂需求（[角色模板](docs/task-presets.md) · [任务队列](docs/task-queue.md)）。
- **每轮结果与人工验收留痕** — 自动记录每轮文件快照与命令依据，支持人工验收与结果导出（[每轮结果](docs/run-results.md)）。
- **默认安全的进程隔离** — 渲染进程开启 `contextIsolation` 与 `sandbox`，密钥走系统加密存储，数据目录默认隔离且支持通过 `KONA_HOME` 多实例运行。

## 常见问题

<details>
<summary><b>要另外注册账号或购买 API 吗？</b></summary>

不用。Kona 直接复用各个 Agent CLI 本机的登录与订阅，本身不需要注册账号。想接第三方中转或自定义模型时，在「设置 → 模型供应商」里添加即可，也支持从 `cc-switch` 只读导入。

</details>

<details>
<summary><b>会改我本机 CLI 的配置吗？终端里还能照常用吗？</b></summary>

不会改写，终端里照常用。自定义模型供应商通过独立配置目录和进程级环境变量注入，只对 Kona 启动的会话生效；终端里聊到一半的原生会话也可以直接在 Kona 里继续。

</details>

<details>
<summary><b>关掉窗口，正在跑的 Agent 会停吗？</b></summary>

不会。Agent 子进程由独立的后台服务托管，关闭窗口不中断任务，重新打开就能接着看流式输出、连回终端并处理审批。

</details>

<details>
<summary><b>多个会话同时改同一个项目会不会打架？</b></summary>

同一工作目录同一时间只允许运行一个活跃会话，避免互相覆盖。需要并行修改同一仓库时，打开副本（worktree）模式或通过子任务分派，每个任务运行在独立目录与分支中；临时问答也可以选「不在项目中工作」，各自在独立空目录里并行。

</details>

<details>
<summary><b>怎么从源码运行和打包？</b></summary>

需要 Node.js >= 22.13、`pnpm`，以及相邻本地依赖仓库 `../apple-ui`（Buddy UI）与 `../../konnga/skill-buddy`（SkillBuddy）。

```sh
pnpm --dir ../apple-ui install
pnpm --dir ../../konnga/skill-buddy install
pnpm install && pnpm buddy:build

# 启动桌面开发环境（可用 KONA_HOME 指定隔离数据目录）
pnpm dev
```

常用验证与打包命令：

```sh
pnpm test       # 单元测试（离线，不消耗模型额度）
pnpm check      # 链接校验、类型检查、测试与完整构建
pnpm package    # 打包当前平台安装产物（当前仅实测 macOS Apple Silicon）
pnpm verify --list   # 按前缀分组列出各模块专项验证脚本（verify:*）
```

专项验证用 `pnpm verify <name>` 运行，`<name>` 可写短名（如 `git-push`）或 `verify:git-push`，其后的参数与退出码原样透传。

</details>

## 开源协议

Kona 以 [GNU Affero General Public License v3.0](LICENSE)（SPDX：`AGPL-3.0-only`）开源：修改后分发本软件，或通过网络向用户提供服务，都须以相同协议提供对应源码。

仓库内随附的第三方数据与移植代码保留各自协议，见 [`resources/licenses/`](resources/licenses) 与 [usage-adapters NOTICE](src/service/usage-adapters/NOTICE.md)。

---

**更多文档**：[开发计划](docs/development-plan.md) · [交付与缺口](docs/readiness.md) · [设置说明](docs/settings.md) · [Agent 接入](docs/agent-setup.md) · [架构决策（Agent Notes）](.agents/notes/README.md)
