# Agent Note: Git 领域目录、GitService 门面与应用级 Composables

Status: implemented

## Problem

第二批结构整理前有三处结构问题：

- `src/service/` 平铺 11 个 `git-*.ts`，与 Agent、任务、终端等模块混排，Git 领域边界只能靠文件名前缀识别；计划生命周期、写入准入与会话 Git 摘要读取仍直接写在 [Manager](../../../../packages/service/src/manager.ts) 内，是其中最大的一块领域逻辑。
- [App.vue](../../../../apps/web/src/App.vue) 接近 3000 行，外观、分屏、项目移除等互不相关的状态与操作同处一个作用域，任何局部修改都要在整份文件内追踪依赖。
- `package.json` 有 100 个 `verify:*` 脚本，只能逐个翻阅或按全名运行，没有统一的查看与调度入口。

## Decision

**Git 领域归组与门面。** 11 个模块原样迁入 [`src/service/git/`](../../../../packages/service/src/git/index.ts)（`branches`、`command`、`conflicts`、`history`、`line-selection`、`operations`、`push`、`remotes`、`statistics`、`sync`、`workspace`），函数、错误文案与校验顺序不变，仅改写相对导入；`index.ts` 汇出领域函数。新增 [GitService](../../../../packages/service/src/git/service.ts) 承接原 Manager 中的 Git 实现：会话 Git 摘要读取、暂存与冲突写入、操作／推送／分支三组两阶段计划及其清理。Manager 保留全部对外方法与签名，改为一行委托。

GitService 不持有运行时，只通过 `GitServiceHost` 借用 Manager 的状态与守卫：`store`、关闭标记、文件保存与结果任务计数、运行中的会话、账号守卫、项目任务校验、驱动释放和变更通知。`writes` 集合收口在门面内部，对外通过 `writeCount`、`write` 与 `trackWrite` 暴露，任务委派、任务队列与 Pull Request 的写入继续共用同一准入闸，“同一会话同一时刻只有一个工作区写入”的语义不变。`src/shared/git*.ts` 与 `src/service/session-git.ts` 保持原位。

**应用级 Composables。** 新建 [`src/renderer/src/composables/`](../../../../apps/web/src/composables/use-split-panes.ts) 存放从 App.vue 拆出、依赖应用状态的 Composable：`use-appearance`（主题、外观、根样式变量、指针光标、缩放、常亮）、`use-split-panes`（分屏增删聚焦、权重与布局持久化、聚焦会话的派生状态、拖放入格）、`use-project-removal`（移除项目的确认弹窗与流程）。Composable 通过宿主对象读取应用状态并把控制权交回（`select`、`closeOverlays`、`collapseWorkspace`、`onRemoved`），App.vue 仍是唯一的装配根，模板与 DOM 结构不变。既有按文件平铺的 `use-*.ts` 约定不受影响，新目录只收需要宿主的应用级有状态逻辑。

**统一校验入口。** [`scripts/verify.mjs`](../../../../scripts/verify.mjs) 提供 `pnpm verify --list`（按前缀分组列出全部 `verify:*`）与 `pnpm verify <name>`（短名或 `verify:name`，透传参数与退出码）。调度器直接执行 `package.json` 中的脚本命令，原有 `verify:*` 全部保留。

## Alternatives considered

- **让 GitService 继承 Manager，或把 Manager 实例传入 GitService**：Git 逻辑会重新耦合到全部运行时状态并形成循环依赖。宿主接口把门面需要的运行时面收窄为 9 个成员，任务委派、Pull Request 等仍嵌在 Manager 的写入门后的能力后续可照此模式继续抽离。
- **只迁移领域函数，把 Git 写入准入留在 Manager**：准入检查（关闭、结果任务、账号、项目任务、同仓运行中的 Agent）与计划生命周期互相依赖，拆开后两处都要理解对方状态，收益有限。
- **上移 `useWorkspaceLayout()` 等调用，直接传入 Ref**：会改变监听器与挂载钩子的注册顺序。改为在调用点用 getter 延迟读取后定义的 `activeProject`、`displayedItems`、`navigationDisplayWidth`，保持原有注册顺序。
- **不建目录，继续在 `src/renderer/src/` 平铺**：这三个 Composable 共享“应用宿主”这一约束，集中存放更易识别；平铺的 `use-*.ts` 多为无宿主的独立逻辑，两类不必混排。
- **调度器转调 `pnpm run verify:<name>`**：pnpm 10 会把 `--` 原样传给脚本，已知 flag 的归属依赖 pnpm 的解析行为；直接执行命令并以 `node_modules/.bin` 前置 PATH，参数与退出码的透传是确定的。

## Consequences

- Manager 由 2179 行降到 2052 行，App.vue 由 2977 行降到 2578 行；对外方法签名、RPC 注册与模板不变。
- Git 领域的新文件统一放 `src/service/git/`；需要 Manager 运行时状态的能力经 `GitServiceHost` 暴露，不再直接访问 Manager 私有字段。
- 整理中发现 [git-branches](../../../../packages/service/tests/git-branches.test.ts)、[git-conflicts](../../../../packages/service/tests/git-conflicts.test.ts)、[git-operations](../../../../packages/service/tests/git-operations.test.ts)、[git-push](../../../../packages/service/tests/git-push.test.ts) 中 5 个 Manager 用例在基线 `37f0698` 即已失败：它们仍断言“终端打开时 Git 写入被拒绝”，与[全局独立终端](2026-12-13-independent-global-terminal.md)解除目录互斥的决定矛盾（守卫自 `6525fa7` 起移除，断言未同步）。本次把断言改为与当前语义一致（终端打开时 Git 写入与终端创建照常进行，`git-operations` 仍验证空 revision 被拒绝），没有恢复任何守卫。
- 验证：`pnpm arch:check`、`pnpm typecheck`、`node --import tsx --test tests/git*.test.ts tests/service-rpc-router.test.ts tests/i18n.test.ts`（101 项）与 `npx electron-vite build` 通过；真实 Electron 上冒烟了外观变量、分屏开合／最大化／持久化／重载恢复／窄屏收起、深色跟随系统与移除项目弹窗，渲染进程无报错。
