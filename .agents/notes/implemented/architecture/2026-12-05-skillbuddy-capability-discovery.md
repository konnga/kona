# Agent Note: 复用 SkillBuddy main 的只读能力发现

Status: implemented

## Problem

Kona 管理多个 Agent，用户无法从会话看出本机有哪些 Skills／MCP，以及平台配置与 Kona 启动限制的区别。重新维护目录和配置解析会重复 SkillBuddy 已有工作，直接将配置标成可用又会误导当前运行能力。

## Decision

按需裁剪迁入 SkillBuddy core 中 Kona 实际使用的目录规则、指令扫描与 MCP 编解码模块，按架构分层存放在 [服务端模块](../../../../packages/service/src/skillbuddy/index.ts) 与浏览器安全的 [共享模块](../../../../packages/shared/src/skillbuddy/mcp-import.ts)，不再依赖本地相邻仓库；[运行标识](../../../../build/runtime-id.ts)直接对仓内 `src/service` 与 `src/shared` 计算哈希。

[扫描](../../../../packages/service/src/capability-scan.ts)复用平台目录、补充根、停用目录约定、MCP 来源、codec、归一化与定义比较。仅调用读取方法。Kona 自己对有界文本使用 YAML core schema 解析 Skill 名称／描述，避免 readSkillFile 重新打开文件的竞态和 gray-matter 可执行 frontmatter 引擎；不递归读取资源。

[会话服务](../../../../packages/service/src/agent-capabilities.ts)根据可信会话 cwd 和真实 Git 根提供扫描上下文，以独立有期限／内存限制的工作进程运行，保留取消期间的名额并拒绝迟到结果。临时缓存正文能力绑定会话、扫描版本、清单 ID、真实目标与内容哈希。扫描不进入数据库，无 schema 迁移，不改变任务验收或原生权限。

管理页同时扫描用户配置和已登记项目。扫描报告缓存按数量和估算体积设上限，优先保留近期使用的报告。淘汰时保留版本与原有效期，确需读取或编辑时可以复扫同一范围，扫描版本一致才恢复报告。

[面板](../../../../apps/web/src/components/AgentCapabilitiesPanel.vue)通过具名 preload 方法展示磁盘事实和单独的 Kona 启动策略。所有 runtimeVerified 均为 false。Pi／WorkBuddy 的限制来自当前启动参数；ACP 空 mcpServers 不推断为禁用所有原生来源。凭据值、命令参数、远程 URL 与原始错误不进入展示，Skill 正文仅按文本显示。

## Alternatives considered

**复制 SkillBuddy scanner／ContextInspector 实现。** 用户要求以 main 为主，复制会产生独立版本和安全边界；采用链接包与构建来源核对。

**直接复用完整 Skill 扫描／正文解析。** 上游包含递归资源收集和额外文件重读，frontmatter 默认引擎范围也超出只读元数据需求；只复用发现规则，并对捕获文本进行严格 YAML 解析。

**配置存在就显示已连接。** 不能证明信任、环境、认证和工具加载；保留磁盘候选与运行时未核验状态。

**自动修正或开启配置。** 会改变用户原生工具和既有运行会话；发现本身保持只读；后续已单独实现[Codex 项目启停与恢复](2026-12-05-project-mcp-toggle-recovery.md)的版本、预览与恢复契约。

## Consequences

Kona 与 SkillBuddy 共用来源知识，用户能检查当前会话的候选清单和启动边界。共享核心变化要求重建；main 核心有未提交改动时构建会失败。上游动态目录枚举受总进程限额而非每次读取限额约束。自定义 Claude 插件根、原生额外路径、完整覆盖链、真正运行时加载／MCP 连接尚未核验；当前能力与限额见[功能说明](../../../../docs/agent-capabilities.md)。

只读单元测试、真实 Electron 和真实本机配置读取的证据分别记录在[验收记录](../../../../docs/readiness.md)，不以合成配置证明服务连接或新增模型能力。
