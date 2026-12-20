# Agent Note: Electron 与 Vue 桌面基础及 Buddy UI 软链接

Status: implemented

## Problem

Kona 需要桌面界面承载多种 Agent。用户选择自研 Buddy UI，但组件库仍在开发，希望直接联调相邻仓库的改动。Buddy UI 当前提供 Vue 3 实现，早先讨论的 React 前端不适合直接消费。

本记录于 2026-12-03 补录 2026-12-02 已交付的工程决定。2026-12-20 起 Buddy UI 已发布 npm 包，依赖消费方式已由 [Buddy UI 改为消费已发布的 npm 包](2026-12-20-buddy-ui-npm-package.md) 接替，本记录保留桌面基础、preload 与窗口外壳边界。

## Decision

桌面工程使用 Electron、Vue 3 与 TypeScript。四个 `@buddy-ui` 包通过 [package.json](../../../../package.json) 中的 `link:../apple-ui/packages/...` 软链接消费，保留组件库独立仓库与包边界。

[渲染构建配置](../../../../build/renderer.ts) 在开发时将 JS/SFC 与样式导向链接包源码，通过 dedupe 共享 Vue runtime。生产构建先构建 Buddy UI 依赖，再从实际包 exports 消费；不把开发别名当作生产包验证。

Electron 主进程持有窗口与原生项目目录选择器；[preload](../../../../src/preload/index.ts) 暴露具名方法，渲染进程保留 contextIsolation、sandbox 且不启用 Node integration。当前会话工作台和持久后台在此底座上扩展，边界由 [独立后台与工作目录](2026-12-03-runtime-workspaces.md) 记录。运行命令见 [README](../../../../README.md)。

开发窗口允许渲染进程重新加载配置中的 Vite 入口 URL。冷启动时，Vite 首次发现 Buddy UI 的第三方依赖后会触发整页刷新，拦截这次刷新会让界面停在空白页。开发窗口继续拦截其他目标的主框架导航，生产窗口拦截所有渲染进程发起的主框架导航。

macOS 使用 Electron `titleBarStyle: hidden`，保留原生关闭／最小化／全屏按钮，放在侧栏品牌左侧。preload 根据主进程传入的专用启动参数设置布局标记；[样式](../../../../src/renderer/src/styles.css)将会话、任务、总览页眉设为拖动区域，交互控件排除拖动。窄屏页眉与覆盖顶部的侧边弹窗预留按钮空间，底部弹窗沿用 Buddy UI 的间距；其他平台保留原生标题栏。此平台判断只处理 Electron 原生窗口覆盖，不改变 Buddy UI 按视口选择布局的规则。

## Alternatives considered

**Electron + React。** 前期讨论时作为候选；读取 Buddy UI 后确认其框架为 Vue，因此改用 Vue 3，避免增加跨框架包装。

**按 Buddy UI 默认 registry 复制源码。** 适合由消费端持有组件副本，但用户明确要求软链接联调，当前采用兼容包消费路径。

**开发和生产始终使用源码别名。** 能直接看到修改，却无法验证包 exports 与构建产物，故只在开发启用。

**用 Buddy UI BWindowFrame 替代原生窗口按钮。** 该组件只管理页面内窗口状态，不能控制系统窗口；当前使用 Electron 的原生按钮与拖动区域，避免重复窗口外壳和额外的窗口控制协议。

## Consequences

组件库修改可直接热更新，生产仍验证真实导出；成本是开发时需要相邻的 apple-ui 仓库及其依赖。第三方依赖变化需要在组件库安装，必要时重启 Kona。安装产物打包后不再依赖该软链接；当前本地 macOS 打包与发布验证边界见 [验收记录](../../../../docs/verification.md#打包与剩余范围)。

2026-12-02 已执行 `pnpm check`，并启动隐藏 Electron 窗口检查渲染、preload 与沙箱配置；查看桌面浅色、深色及窄屏画面，用临时样式变更验证了链接 SFC 的 HMR 后移除标记。这些验证覆盖工程集成，不代表真实 Agent、原生目录选择交互或所有平台已经验收。

此前本地软链接联调期通过 `scripts/verify-buddy-hmr.mjs` 验证过链接 SFC 的源码 HMR（该脚本与强制软链接检查已随 [Buddy UI 改为消费已发布的 npm 包](2026-12-20-buddy-ui-npm-package.md) 移除）。

后续运行时范围见 [多 Agent 后台提案](../../proposed/architecture/2026-12-02-multi-agent-runtime.md)。
