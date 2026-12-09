# Agent Note: 设置独立成页，原生历史入口继承项目

Status: implemented

## Problem

侧栏底部多行操作占用会话空间，原生历史需要重复选择项目，外观和 Agent 配置也缺少统一的设置入口。用户要求按项目就近打开原生历史，底部操作同排，并提供类似 Codex 的设置页面。

## Decision

[项目导航](../../../../src/renderer/src/components/SessionNavigation.vue)在项目标题旁增加原生会话入口。[原生会话面板](../../../../src/renderer/src/components/NativeSessionsPanel.vue)固定所选项目，仍可切换支持历史读取的 Agent；项目或目标变化时清空旧结果并使迟到请求失效。沿用现有后台的项目核验、分页和原生关联语义，不导入另一份会话正文。

[设置页](../../../../src/renderer/src/components/SettingsPage.vue)按通用、工作区、Agent、项目和关于组织已实现功能。[底部操作](../../../../src/renderer/src/components/NavigationActions.vue)在桌面、收起图标栏与窄屏共用归档和设置两个入口。按用户要求，Agent 配置集中到设置页的 Agent 分类，外观集中到通用分类；移除侧栏快捷切换和独立 Agent 总表抽屉，避免同一配置维护多个入口。[Agent 总表](../../../../src/renderer/src/components/AgentSettings.vue)由设置页承载，账号、安装和模型检查继续由既有界面与后台完成。

设置页面打开时保留工作台实例和草稿，隐藏浏览器原生视图与不可见工作区读取。返回恢复原视图与可见操作的焦点，不通过切换设置重建会话。新会话历史与独立副本默认值使用独立本地偏好，不改变已有会话元数据、凭据或权限。应用版本来自构建时读取的 package.json；当前行为见[设置说明](../../../../docs/settings.md)。

## Alternatives considered

继续增加底部多行按钮会压缩项目列表，采用共用图标行并将历史放在项目旁。把全部设置放入原 Agent 抽屉会混合通用偏好和运行诊断，采用分类页面并复用 Agent 内容。将设置修改应用到正在运行的会话会改变已保存的执行边界，因此新会话默认值只影响以后创建的会话。

## Consequences

项目历史入口省去重复选择项目，应用偏好有统一位置。设置页面需要同步隐藏原生浏览器视图，并保留工作台实例以维护未保存编辑。持久化仍只保存非敏感偏好，草稿不会因此获得跨重启恢复。验证入口为[设置交互脚本](../../../../scripts/verify-settings.mjs)，使用真实 Electron 与临时文件，原生协议替身不代表真实新增 Agent 接入。
