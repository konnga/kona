# Kona

- 不要每次任务完成后就 commit。
- 不要每次任务完成后就执行测试和构建命令。
- 避免不必要的次要标签和描述，让布局本身来传达信息。
- 桌面使用 Electron + Vue 3 + TypeScript；组件优先复用 Buddy UI（npm 包 `@buddy-ui/vue`，不复制 registry 源码）。
- Kona 自身界面的滚动条使用 Buddy UI 的 `BScrollArea`。
- 选择控件前查看 `@buddy-ui/vue` 导出的组件与类型定义，主题使用 `--au-*` Tokens。
- 应用通用图标使用 `@lucide/vue`，Agent 品牌使用 LobeHub 的 `@lobehub/icons-static-svg`，按需导入并随应用打包；无对应品牌时使用中性图标。
- 开发与生产均直接消费 `@buddy-ui/vue` 包 exports（若本地手动链接源码仓库，`build/renderer.ts` 仍自动支持源码 HMR）。
- Agent 的启动、协议、权限和持久化属于应用后台，不进入渲染进程或组件库。
- 渲染进程保持 contextIsolation 与 sandbox，原生能力通过具名 preload 方法暴露。
- 测试和构建按用户要求或具体变更的验证需要执行，不作为每次任务结束的固定步骤；界面改动查看桌面、窄屏和深色。新增 Agent 能力必须实际验证，不能用模拟响应宣称已接入。
- 发布新版本必须使用带中英双语更新日志的 annotated tag（`git tag -a vX.Y.Z --cleanup=verbatim -F <notes.md>`，必须加 `--cleanup=verbatim` 防止 Git 剥离 `#` 开头的 Markdown 标题，禁止轻量 tag），文案格式：顶部 `[中文](#cn-vX.Y.Z) | [English](#en-vX.Y.Z)`，正文按 `<h3 id="cn-vX.Y.Z">新增功能</h3>` / `### 体验优化` / `### 问题修复` 与 `<h3 id="en-vX.Y.Z">New Features</h3>` / `### Improvements` / `### Bug Fixes` 分节（仅保留有内容的分组，条目简洁单句）；推送前运行 `node scripts/build-release-notes.mjs --verify-tag vX.Y.Z` 校验。

## 开发决策记录

- 重要方案与设计取舍使用 [Agent Notes](.agents/notes/README.md)。开始相关工作前搜索活跃记录，只读取与当前任务直接相关的内容。
- 仅在理由、备选方案或兼容边界有长期价值时写 note；日常 UI、机械修改和进度汇报不要求记录。新建前检查已有记录，优先维护同一决定。
- 未实现或部分实现放 `proposed/`，已落地放 `implemented/`，否决放 `rejected/`；移动时同步更新状态、正文与入站链接。已实施记录随代码更新，决策反转另写新记录并互链。
- `archived/` 保存已实施决定的冻结历史，不作为当前实现依据；已提交的归档不可修改、移动或删除。
- notes 记录开发决策，README 与 `docs/` 说明当前行为。提案不自动构成执行授权，需结合当前会话已明确的授权和约束；不把未来 Agent 能力写成已实现。
- 按需运行 `pnpm notes:check` 检查格式、链接与归档基线。
