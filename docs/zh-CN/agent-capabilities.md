# Skills 与 MCP

[English](../agent-capabilities.md) · **简体中文**

点击底部状态栏右端的 **Skills** 或 **MCP**，可在右侧工作区打开能力管理面板。左侧按 Agent 或项目筛选并切换 Skills、技能包与 MCP Servers；右侧展示配置详情、跨来源漂移比较与操作菜单。

## 来源与实现

平台目录规则、MCP 编解码（JSON / JSONC / TOML）与指令文档扫描已从 SkillBuddy 核心按需裁剪迁入 Kona 仓内（`packages/service/src/skillbuddy/` 与 `packages/shared/src/skillbuddy/`），不依赖外部仓库。

- **扫描范围**：用户视图扫描用户级来源；项目与会话视图从真实 `cwd` 向上扫描至当前 Git worktree 根（非 Git 目录仅扫描 `cwd`），并遵守 `CODEX_HOME`、`DSH_HOME` 与 Kona 独立账号目录。
- **结果说明**：面板展示磁盘配置候选；不同 Agent 的运行时加载边界如下：

| Agent | 启动与加载边界 |
| --- | --- |
| Codex | 原生 CLI 按会话 `cwd` 启动；支持对已有空闲进程显式核验原生 Skills / MCP 状态 |
| Claude Code | 原生 CLI 按会话 `cwd` 启动，面板展示磁盘候选 |
| Pi | 当前以 `--no-mcp --no-extensions` 启动，仅 Skills 生效、MCP 禁用 |
| WorkBuddy / Antigravity / DSH | ACP 启动 `mcpServers` 为空，按平台规则展示本机配置候选 |
| ZCode / 其他 | 展示本机配置候选，实际加载由对应运行时决定 |

## 管理、分发与发现

- **Skills 管理**：支持导入单个 `SKILL.md` 或多 Skill 目录、在线编辑正文、启停与移除，以及按技能包（SkillBuddy v1 JSON）保存与导入导出。单个 Skill 最多 128 个文件、单次导入上限 8 MiB，不执行附属脚本。
- **MCP 管理**：支持在可写的用户或项目来源中新增、编辑（stdio / HTTP / SSE / WebSocket）、启停与移除条目；已有命令、地址与明文凭据不回显到表单，跨来源传递使用环境变量引用。
- **分发与同步**：可将某份安装一键安装或同步到其他范围与 Agent（目标保留各自启停状态），也支持顶部「批量管理」统一预览并应用。
- **发现市场**：Skills 支持搜索 `skills.sh`、SkillHub 与 GitHub 仓库并预览正文后导入；MCP 支持搜索魔搭 / `mcp.so`、扫描本机 npm / npx 缓存，或直接粘贴 JSON / JSONC 配置解析导入。
- **角色引用与运行时核验**：在角色模板中可声明所需 Skills / MCP 名称，任务运行前自动校验候选是否满足；对于空闲 Codex 进程，可在「运行时 → 核验当前进程」读取实时加载状态（仅做发现，不调用工具或模型）。

## 安全与恢复边界

- **只读与脱敏**：扫描在独立受限工作进程中执行（256 MiB 堆、20 秒超时，单 Skill 512 KiB、单 MCP 文件 2 MiB、上限 1000 条），不连接外部 MCP、不执行脚本、不跟随危险软链接；凭据值与原始解析错误不返回界面。
- **预览与恢复快照**：所有写入（含 Codex 项目 `.codex/config.toml` 单字段启停）均须先预览并显式确认，写入前在 Kona 数据目录的 `capability-recovery` / `mcp-recovery`（权限 `0700`/`0600`）保存带完整性校验的原始快照，最多保留 100 份，支持核验后一键恢复。
- **并发保护**：同工作副本存在运行中 Agent、终端或未保存草稿时拒绝写入；用户级配置写入保护本后台全部会话。
