# Agent Note: 多语言国际化（i18n）架构

Status: implemented

## Problem

Kona 的渲染层、共享层、Electron 主进程弹窗与后台 `src/service` 状态/报错文案此前全部硬编码为简体中文，无法支持多语言开发者按系统语言或显式偏好使用界面与诊断信息。

## Decision

建立覆盖渲染层、共享层、主进程与后台服务、同时衔接 Buddy UI 的统一国际化机制：

- **支持语言**：`zh-CN`（简体中文）、`en`（English）、`ja`（日本語）、`ko`（한국어），以及 `auto`（跟随系统语言；所有 `zh*` 归入 `zh-CN`，未覆盖的系统语言回退到 `en`）。核心类型、系统语言解析与翻译运行时位于 [共享 i18n 模块](../../../../packages/shared/src/i18n/index.ts)，各语言词典位于 [语言包目录](../../../../packages/shared/src/i18n/messages/index.ts)。
- **源文键与响应式切换**：采用简体中文原文作为 `t(key, params)` 的键，回退链为 `当前语言 -> en -> 原文`。渲染层在 [renderer i18n](../../../../apps/web/src/i18n.ts) 通过 `registerLocaleAccessor` 接入 Vue `ref`，使每次 `t()` / `intlLocale()` 调用自动成为响应式依赖；静态映射表与选项列表通过 `liveI18n(() => ...)` 惰性 Proxy 随语言切换实时更新。日期、时间与数字格式统一使用 `intlLocale()` 替代硬编码 `'zh-CN'`。
- **持久化与跨进程同步**：主进程 [locale 模块](../../../../apps/desktop/src/main/locale.ts) 将语言偏好原子写入应用数据目录的 `locale-preference.json`（与 `currency-preference.json` 同构），通过 [locale IPC](../../../../apps/desktop/src/main/locale-ipc.ts) 暴露具名 preload 方法（`localeState` / `setLocale` / `onLocaleChange`），在切换与后台连接时通过内部协议 `internal.locale-set` 同步到后台 `src/service`，同时同步 `<html lang>`。
- **设置入口与组件库衔接**：在「设置 → 通用」提供「语言」选择器，并纳入设置备份导出/导入。向 `@buddy-ui/vue` 的 `BProvider` 传入 `:locale` 与 `:messages`（[buddy-i18n](../../../../apps/web/src/buddy-i18n.ts)），使 Buddy UI 内置组件（包括 `ja`/`ko` 覆盖与内置 `zh-CN`/`en-US`）与 Kona 保持一致。

## Alternatives considered

- **引入第三方 `vue-i18n` 与抽象点分键（如 `settings.general.title`）**：需要同步维护主进程、后台 service 与渲染层三套运行时，且大面积抽象键会降低现有 300+ 文件的可读性与调试效率；源文键零依赖方案在 Node 与浏览器双端共享同一实现，维护成本更低。
- **仅翻译渲染层，后台保持中文**：后台 `src/service` 会直接返回审批、Git、任务、能力与 Agent 状态/错误文案，仅译前端会在非中文界面下混出大量中文提示，因此选择全栈覆盖。

## Consequences

- 全部 4 种语言共用统一词典校验（见 [tests/i18n.test.ts](../../../../apps/desktop/tests/i18n.test.ts)），确保键集合一致且 `{0}` 等占位符不被破坏。
- 新增用户可见文案时应使用 `t('...')` 并在 `src/shared/i18n/messages/{en,ja,ko}.ts` 补齐译文；独立子进程脚本模板（如 `src/service/terminal-host.ts`、`src/service/agents/dsh-history-plugin.ts`）未直接引入模块依赖，保持内联源码原样。
- 已执行 `tests/i18n.test.ts` 与 Node 侧 `tsc --noEmit -p tsconfig.node.json` 验证；Electron 界面实机多语言与窄屏/深色截图尚未在此会话执行。
