# Agent Note: Buddy UI 改为消费已发布的 npm 包

Status: implemented

## Problem

在 [桌面基础与 Buddy UI 接入](2026-12-02-desktop-buddy-ui.md) 时期，Buddy UI 尚未发布到 npm，因此 Kona 桌面应用与官网通过 `link:../apple-ui/packages/...` 本地软链接消费组件库，并要求本地维护相邻 `../apple-ui` 仓库以及前置 `pnpm buddy:build` / `pnpm buddy:check` 步骤。

随着 `@buddy-ui/vue`（及其依赖 `@buddy-ui/core`、`@buddy-ui/tokens`）已正式发布到 npm，继续强制要求本地相邻仓库软链接增加了构建与协作门槛。

## Decision

Kona 的渲染端与编辑器通过[工作区依赖目录](../../../../pnpm-workspace.yaml)统一声明 `@buddy-ui/vue` 版本，官网在 [website/package.json](../../../../website/package.json) 中独立声明。两处均消费 npm 发布包，`@buddy-ui/core` 和 `@buddy-ui/tokens` 由 `@buddy-ui/vue` 传递引入。

`@buddy-ui/vue@0.1.7` 的发布清单仍以 `workspace:*` 引用这两个包。根目录和[官网工作区](../../../../website/pnpm-workspace.yaml)的 pnpm overrides 仅对该版本指定同版 npm 依赖。升级到已修复清单的版本时可移除这两条覆盖。

移除强制检查或构建相邻 `../apple-ui` 仓库的 `buddy:check`、`buddy:build`、`verify:buddy-hmr` 脚本及对应脚本文件，`build` 与 `check` 不再前置构建组件库。

[渲染构建配置](../../../../build/renderer.ts) 保持按需探测机制：当 `node_modules/@buddy-ui/*` 为已发布 npm 包（仅含 `dist/`）时，开发与生产均直接消费包 exports；若开发者在联调时临时手动链接含 `src/` 的本地源码仓库，仍自动启用源码别名与 HMR。

## Alternatives considered

**继续保留 `../apple-ui` 本地软链接作为默认方式。** 适合组件库尚未发版的高频联调期，但会导致拉取仓库或独立构建官网/桌面端时必须额外准备相邻目录并先编译组件库。

**彻底删除 `build/renderer.ts` 的源码探测逻辑。** 代码略短，但后续若需要临时本地联调未发版的 Buddy UI 改动，就需要反复改构建配置；当前按 `src/` 是否存在自动切换没有运行时开销，保留兼容性更好。

## Consequences

桌面应用与官网均不再依赖本地 `../apple-ui` 目录即可安装、类型检查与构建；组件库升级改为标准的 npm 版本升级与 lockfile 更新流程。此前记录于 [桌面基础与 Buddy UI 接入](2026-12-02-desktop-buddy-ui.md) 的 Electron/Vue/preload/macOS 窗口外壳边界不变，仅 Buddy UI 的依赖消费方式由本地软链接切换为 npm 包。
