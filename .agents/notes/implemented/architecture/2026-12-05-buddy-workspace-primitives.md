# Agent Note: 工作区改用 Buddy UI 持久标签和轻量展开行

Status: implemented

## Problem

[统一工作区](../simplification/2026-12-05-session-workspace.md)最初因 BTabView 只挂载活动内容而自行组合标签与焦点逻辑，展开行也通过 Kona 的 CSS 修改库内部外观。用户明确允许直接完善相邻 Buddy UI 源码，使通用交互能回到组件库维护。

## Decision

[会话工作区](../../../../src/renderer/src/components/SessionWorkspace.vue)改用本地软链接包中的 BTabView，开启 keepMounted 按访问保留面板；关闭按钮使用 actions 插槽，位于 tablist 外。手动键盘激活、隐藏面板的可访问语义和局部状态保留由组件实现，业务读取继续由 Kona 的 open/view 控制。

对话过程、已处理审批和任务详情改用 BDisclosureGroup 的 plain 外观，移除应用中对应的库内部样式覆盖。Buddy UI 的 keepMounted 默认 false，标签与展开行的默认 boxed 外观保持兼容；库不增加 Kona 会话、权限或数据库依赖。详情见[组件库决定](../../../../../apple-ui/.agents/notes/implemented/feature/2026-12-05-persistent-workspace-primitives.md)。

本次替代[先前的基础控件组合](../simplification/2026-12-05-session-workspace.md)，文件草稿、渲染进程批注和人工验收的原有边界保持生效。

## Alternatives considered

**继续维护 Kona 私有标签与样式。** 会重复组件库已有的 Reka 焦点与外观规则，因此转为明确的公共可选 API。

**让组件默认挂载所有内容。** 会改变其他消费者的生命周期和读取行为，因此默认不保留，开启后也只挂载访问过的内容。

## Consequences

Kona 使用同源组件的标签与展开行，通用键盘及样式改进可通过本地软链接复用。缓存只在组件生命周期内有效，后台请求、草稿持久化和许可仍由应用管理，不将隐藏组件自动视为暂停的 Agent。
