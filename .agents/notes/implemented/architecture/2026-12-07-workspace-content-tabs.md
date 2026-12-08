# Agent Note: 工作区标签承载可选择的内容与独立资源

Status: implemented

## Problem

用户提供的 Codex 桌面截图展示的是新标签页入口，可选择内容后承载文件、终端或网页；原先的固定文件／改动／提交标签并不能表达这种交互。浏览器又有单独的网页标签栏，终端位于对话底部，资源和显示入口分散。

## Decision

[SessionWorkspace](../../../../src/renderer/src/components/SessionWorkspace.vue)管理按会话保留的通用标签和活动 ID。每个会话最多 24 个，新标签页选择内容后转为实际内容标签；关闭最后一页补一个新标签页。视图菜单及原有任务／结果／反馈入口优先定位最近的同类标签；新标签页可创建同类内容的独立实例。扩大工作区后回到对话编辑会恢复分栏。

[标签类型](../../../../src/renderer/src/workspace-tabs.ts)以 kind 区分文件目标、浏览器 ID 等字段，内容转换替换完整标签对象而非逐个修改种类与可选字段。终端的异步队列、绑定和错误由[WorkspaceTerminals](../../../../src/renderer/src/workspace-terminals.ts)持有，工作区消费状态并调用连接／关闭；浏览器订阅、创建响应、修订号与关闭由[WorkspaceBrowsers](../../../../src/renderer/src/workspace-browsers.ts)持有，原生页面继续由单一 viewport 显示。创建响应按自身页面 ID 绑定，避免同时到来的弹窗错配；关闭失败保留标签及错误，丢失响应时先读取原生状态确认页面消失。

此决定替代[固定标签使用 BTabView 的决定](2026-12-05-buddy-workspace-primitives.md)中工作区标签部分。库目前没有可关闭标签的公开插槽，因此使用本地链接的 BButton、BScrollArea、BMenu 和 BTextField 组合应用层标签栏，保持 tablist／tabpanel、方向键、Home／End、Delete、关闭后焦点和窄栏滚动。通用组件不承担会话或原生资源管理，不复制 registry 源码。整体分栏沿用[会话工作区布局](../simplification/2026-12-05-session-workspace.md)。

[新标签页](../../../../src/renderer/src/components/WorkspaceNewTab.vue)提供文件名／相对路径搜索和 HTTP／HTTPS 地址入口，读取通过具名 preload 与[后台文件服务](../../../../src/service/files.ts)。目录检查复用现有路径／软链接限制，并限制扫描目录、条目、时间和结果数量；不全文搜索、不遍历隐藏及常见生成目录。搜索在前端去抖和串行合并，旧响应不改变当前结果。

文件面板按标签隔离路径偏好，编辑草稿仍按会话与文件共享；关闭含未保存文件的标签被阻止，需先保存或放弃。隐藏内容保持挂载，按 open／active 控制读取和交互，切回保留选中文件与当前页面。

浏览器只保留一个 renderer 显示宿主，对应多个主进程 WebContentsView。切换标签选择原生页面并报告显示区域，隐藏、菜单和弹窗遮挡时清空区域；避免多个隐藏宿主发送空区域覆盖活动页。网页新窗口映射为内容标签，关闭网页标签释放 webContents；账号／协议／分区边界继续遵循[浏览器决定](2026-12-06-embedded-browser.md)。

新标签页创建的终端绑定独立 PTY ID，隐藏时暂停输出轮询和尺寸同步。关闭终端标签按后续[终端标签生命周期](2026-12-07-terminal-tab-lifecycle.md)结束对应 PTY，替代原先只释放显示实例的选择；新建／切换统一由标签栏承载，Ctrl+C 中断当前命令。隐藏工作区和窗口重开仍按[终端后台生命周期](2026-12-04-terminal-workspace.md)保留／重连。标签不产生 Agent 请求，也不改变后台写入准入规则。

## Alternatives considered

**只重绘固定功能标签。** 不能满足用户明确的新标签页内容选择，也无法承载多个同类内容。

**每个网页标签挂载一个完整 BrowserPanel。** 多个动画循环会竞争一个窗口的原生显示区域；使用单一 viewport 所有者，并保留主进程里的多页状态。

**复制组件库标签实现。** 会增加重复维护，且库缺少关闭标签插槽；使用已公开的基础控件组合，资源注册与会话路由归应用负责。

## Consequences

文件、变更、终端与网页共享一个标签栏，原有提交、历史、结果和任务仍可进入。内容和草稿在当前窗口内保留，额外内容标签不承诺跨重启恢复；文件路径偏好、终端后台重连和网站存储沿用各自机制。尚未增加独立侧边聊天、标签拖动或多窗共享。

验证入口为[通用标签专项](../../../../scripts/verify-workspace-tabs.mjs)、文件／编辑／审阅／Git 原有回归和真实浏览器、PTY 专项；具体已运行结果见[验证记录](../../../../docs/verification.md)。
