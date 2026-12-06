# Agent Note: 用 Agent Notes 保存 Kona 开发决策

Status: implemented

## Problem

产品定位、Agent 接入边界与组件库接入方式已在讨论中确定，但尚无统一位置区分已实现决定和待实现方案。后续开发容易重复讨论，或把聚合目标误认成已经实现的能力。用户要求采用 DeepSeek Harness 与 duanju 项目类似的 `.agents/notes/`。

## Decision

采用 `{状态}/{类别}/YYYY-MM-DD-topic-title.md`，以中文保存重要决策。状态为 proposed、implemented、rejected、archived，模板与生命周期见 [Notes 说明](../../README.md)。[根 AGENTS](../../../../AGENTS.md) 要求在相关工作前检索并随事实维护记录。

README 与 docs 说明当前实现；notes 记录理由、备选方案与后果，不承载产品用户会话或自动记忆。桌面基础与已交付的后台／工作目录决定为 implemented，完整多 Agent 接入范围仍由 proposed 跟踪。

添加只读的 [检查器](../../../../scripts/verify-agent-notes.mjs)，通过 `pnpm notes:check` 按需检查格式、本地链接和已提交归档。未初始化 Git 或没有 HEAD 时显式报告基线不可用，不自动创建 Git 仓库，也不将跳过记为已验证。

## Alternatives considered

**仅继续使用 README。** 改动较少，但当前行为、未实施方案和决策理由缺少独立生命周期，因此保留 README 用途并另设 notes。

**完整移入上游文档体系。** 已直接核对 DeepSeek Harness 固定提交的格式与维护规则，来源见 [Notes 说明](../../README.md#参考来源)。duanju 提供符合中文仓库的轻量实践；Kona 采用该方式，未引入上游的双语三文件组、翻译同步、维护技能和哈希清单。

**自动保存聊天作为产品记忆。** 与仓库开发决策是不同职责，需要另行处理用户数据与 Agent 上下文，当前不实施。

## Consequences

后续重要决定可追溯状态和理由，代价是实现调整时同步事实与链接。日常 UI 和机械修改免写，避免文档变成任务日志。

检查器只能验证结构与基线，不能证明设计结论或 Agent 接入成功。当前工程没有 Git HEAD，归档不可变性需在将来建立基线后才能在本仓库核对；相对 HEAD 的检查也不等同上游的追加式哈希封存。

已在隔离临时目录验证无 Git／无 HEAD 的报告、状态不匹配、活跃记录失效链接，以及真实 Git 提交后归档被修改或删除的拒绝行为；归档正文中的历史失效链接按约定跳过。检查器使用真实路径比较仓库根，兼容 macOS 临时目录的符号链接路径。
