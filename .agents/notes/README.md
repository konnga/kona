# Agent Notes

记录影响 Kona 开发的提案、决定、备选方案与取舍，供开发者和编码助手查阅。README 与 `docs/` 说明当前行为；这里不保存日常进度、产品聊天、用户项目数据、账号或凭据。

## 目录与检索

路径为 `{状态}/{类别}/YYYY-MM-DD-topic-title.md`。日期使用可确认的首次提出日期；无法确认的旧决定使用补录日期并说明。文件名采用小写英文短横线，正文以中文为主。

| 状态 | 含义 |
| --- | --- |
| `proposed` | 待讨论、未实现或仅部分实现的方案 |
| `implemented` | 已交付且仍指导后续工作的决定，事实随代码更新 |
| `rejected` | 已否决且值得保留理由的方案 |
| `archived` | 已实施记录的冻结历史，不代表当前行为 |

| 类别 | 内容 |
| --- | --- |
| `feature` | 面向用户或 Agent 的新能力 |
| `bug-fix` | 有长期意义的缺陷原因与修复决定 |
| `simplification` | 不增加能力的删减与简化 |
| `architecture` | 模块、协议、数据、进程与交付结构 |
| `process` | 开发约定、工具与工作流程 |
| `testing` | 验证策略与基础设施 |

类别目录按需创建，不维护集中式索引。先检索活跃记录，再读取相关文件；归档只用于追溯。

```sh
rg --files .agents/notes/proposed .agents/notes/implemented .agents/notes/rejected
rg -n 'Agent|会话|进程|Buddy' .agents/notes/proposed .agents/notes/implemented .agents/notes/rejected
```

## 何时记录

当“为什么这样做、为什么放弃另一条路”会影响后续工作，而代码和现有说明不足以解释时，随变更记录。轻微布局、命名、机械重构与日常进度无需 note。

1. 先检索已有决定和相关文档。同一决定更新原记录；历史理由不明时说明缺口，不补造讨论。
2. 未落地放 `proposed`，已完整交付的独立决定可以直接放 `implemented`。接受方向不等于实现完成。
3. 实施后移动文件，并将计划改写为实际决定，明确未实现范围；不能只修改 Status。
4. 实现路径、默认行为或兼容方式变化时，同步修正活跃记录。决策反转另写记录并互链。
5. 完全被替代的活跃记录可合并独有理由与限制后删除，并修复入站链接；仍有兼容语义时保留有效部分。

提案是讨论材料，不自动授权实施、调用 Agent、发送消息或发布。执行范围以当前会话已有授权、仓库约定与实际状态共同判断，不因记入提案而重复请求已获授权的事项。

## 文件模板

前三行依次为标题、空行、状态，随后空行；正文第一个二级标题为 `## Problem`。以下必需标题保持英文，正文用中文，可增加具体技术章节。

提案：

```markdown
# Agent Note: 主题

Status: proposed

## Problem

问题及改变的原因。

## Proposal

拟议行为、边界和未确定事项。

## Alternatives considered

真实考虑过的方案及未选择的理由。

## Acceptance criteria

完成时可观察到的结果。

## Risks

代价、限制与风险。
```

已实施：

```markdown
# Agent Note: 主题

Status: implemented

## Problem

决定针对的问题。

## Decision

已交付的做法及边界，链接当前实现。

## Alternatives considered

真实考虑过的方案及未选择的理由。

## Consequences

收益、成本、限制与重新评估条件。
```

否决时保留提案结构，状态改为 `Status: rejected — 一句话说明原因`，移动到 `rejected`。
已实施记录不保留 Proposal、Plan、Migration plan、Acceptance criteria 标题；未实现部分作为限制说明或拆成独立提案。
验证证据与实现事实分开：仅执行过的验证可记为通过，未执行的明确说明。记录本身不要求付费调用或扩大验证范围。

## 归档

仅将已经实施、理由不再指导日常工作但仍有历史价值的记录归档。不能按年龄或数量配额归档；过时提案应判定为否决。

移动到 `archived/{类别}/原文件名.md`，保留 `Status: implemented`，下一行增加 `Archived: YYYY-MM-DD`，随后空行。首次归档保留正文，仅修复活跃文件指向它的链接。

归档提交后不可编辑、移动或删除；新事实写入活跃文档。历史正文中的失效链接不回修，也不作为检查失败依据。

## 检查

```sh
pnpm notes:check
```

[检查器](../../scripts/verify-agent-notes.mjs) 位于仓库根 `scripts/verify-agent-notes.mjs`。
检查只读：验证目录分类、日期与文件名、状态、必需章节、活跃 notes Markdown 的本地链接，以及相对 Git HEAD 已提交归档正文的不可变性。不访问外网、不检查锚点或技术结论，不替代人工审阅。

检查命令按需执行，不额外挂入产品构建。尚未初始化 Git 或没有 HEAD 时，仍检查结构与链接，并明确报告归档基线不可用；不会自动初始化仓库或声称冻结历史已验证。在已有 Git 仓库中，无法读取基线按失败处理。

## 参考来源

直接参考相邻 duanju 项目的 [Notes 约定](../../../duanju/.agents/notes/README.md)、[目录维护](../../../duanju/.agents/notes/AGENTS.md)与[检查器](../../../duanju/scripts/verify-agent-notes.mjs)，本次核查日期为 2026-12-03，duanju HEAD 为 `160d89f`。

同时直接核查用户提供的 `deepseek-ai/deepseek-harness` 上游，2026-12-03 获取的 master 提交为 `841f76d3c51966375ebed9b25512ebce4ac02079`。以下链接固定到该提交：

- [目录、格式、分类与生命周期](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/.agents/notes/README.md)
- [Notes 维护与替代检查](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/.agents/notes/AGENTS.md)
- [已实施决定的事实维护](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/.agents/notes/implemented/AGENTS.md)
- [冻结历史](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/.agents/notes/archived/AGENTS.md)

Kona 沿用分类、决策理由、替代检查、事实维护与冻结归档，使用 duanju 的中文单文件方式；检查器针对尚无 Git 的初始工程补充显式跳过报告。上游使用英文／中文／一致性记录三文件组、维护技能及追加式哈希封存，Kona 当前只按 Git HEAD 检查已提交归档，没有引入那些配套机制，也不宣称具备同等的长期封存校验能力。开发 notes 不自动成为产品 Agent 的用户记忆。
