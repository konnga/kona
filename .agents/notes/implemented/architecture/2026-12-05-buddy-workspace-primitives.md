# Agent Note: 工作区改用 Buddy UI 持久标签和轻量展开行

Status: implemented

## Problem

[统一工作区](../simplification/2026-12-05-session-workspace.md)最初因 BTabView 只挂载活动内容而自行组合标签与焦点逻辑，展开行也通过 Kona 的 CSS 修改库内部外观。用户明确允许直接完善相邻 Buddy UI 源码，使通用交互能回到组件库维护。

## Decision

固定功能标签阶段通过本地软链接包中的 BTabView keepMounted 保留面板，关闭按钮使用 actions 插槽。用户随后明确要求可新增、关闭、承载多种内容的标签，工作区宿主现由[通用内容标签决定](2026-12-07-workspace-content-tabs.md)替代。Buddy UI 的公共 keepMounted API 仍保持兼容；Kona 的展开行继续使用以下公共组件。

对话过程、已处理审批和任务详情改用 BDisclosureGroup 的 plain 外观，移除应用中对应的库内部样式覆盖。Buddy UI 的 keepMounted 默认 false，标签与展开行的默认 boxed 外观保持兼容；库不增加 Kona 会话、权限或数据库依赖。详情见[组件库决定](../../../../../apple-ui/.agents/notes/implemented/feature/2026-12-05-persistent-workspace-primitives.md)。

本次替代[先前的基础控件组合](../simplification/2026-12-05-session-workspace.md)，文件草稿、渲染进程批注和人工验收的原有边界保持生效。

## Alternatives considered

**继续维护 Kona 私有标签与样式。** 会重复组件库已有的 Reka 焦点与外观规则，因此转为明确的公共可选 API。

**让组件默认挂载所有内容。** 会改变其他消费者的生命周期和读取行为，因此默认不保留，开启后也只挂载访问过的内容。

## Consequences

Kona 继续通过本地软链接使用同源组件与展开行；通用内容标签的资源生命周期改由应用宿主管理。缓存只在组件生命周期内有效，后台请求、草稿持久化和许可仍由应用管理，不将隐藏组件自动视为暂停的 Agent。
