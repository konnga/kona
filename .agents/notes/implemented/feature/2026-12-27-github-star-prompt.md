# Agent Note: GitHub Star 提示

Status: implemented

## Problem

Kona 通过 GitHub Releases 开源分发，但应用内没有任何让满意的用户发现并支持项目的入口。同类产品 Orca 会在用户完成真实工作后弹出非阻塞的 Star 提示。需要在不打断工作、不反复打扰已支持用户的前提下加入类似提示。

## Decision

[主进程 StarPrompt](../../../../apps/desktop/src/main/star-prompt.ts)拥有计数、冷却与 gh 调用，[共享模块](../../../../packages/shared/src/star-prompt.ts)保存状态结构与纯决策，经[具名 IPC](../../../../apps/desktop/src/main/star-prompt-ipc.ts)和 preload 方法 `starPromptRunCompleted` / `starPromptDismiss` / `starPromptStar` 暴露。状态原子写入应用数据目录的 `star-prompt.json`，不进入 localStorage，不采集遥测。

触发以「干净完成」为准：[渲染层](../../../../apps/web/src/star-prompt.ts)复用快照差分统计状态为 completed 的运行（取消、失败不计）并上报；累计 3 次后主进程决定是否询问。关闭提示视为稍后：步长翻倍（3 → 6 → 12…）并进入 3 天冷却。

询问前用用户本机的 gh 查询 `user/starred/konnga/kona`（15 秒超时，结果缓存 10 分钟，失败 1 分钟）。已 star 则永久静默；无法判断（未安装、未登录、限流）时回退为打开浏览器；确认未 star 时在应用内直接 `gh api -X PUT`，失败再回退浏览器。浏览器跳转不算已 star，只进入冷却。仓库所有者与普通用户同样处理，GitHub 允许 star 自己的仓库。

展示复用统一的顶部消息栏（常驻、可关闭、单个操作按钮），不新增浮动卡片，且只在安静时刻出现：没有运行中会话、没有覆盖层、1.2 秒无键入；gh 探测返回后再次检查。

## Alternatives considered

- 启动时或定时弹窗：与用户是否获得价值无关，首次试用就会打扰；改为在完成真实运行后询问。
- 独立浮动卡片（Orca 的形式）：需要新增通知面并适配窄屏；Kona 已有统一消息栏，审批提示也走这里，复用更一致。
- 只跳转浏览器、不接 gh：无法识别已 star 的用户，会反复打扰；用一次本机只读查询换取永久静默和应用内一键 star。
- 渲染层 localStorage 保存状态：违反持久化归属应用后台的约定，渲染进程重载或清理缓存会丢失计数。
- Orca 的双触发（价值时刻 + Agent 启动次数阈值）：两套计数与基线并存较复杂；合并为单一完成计数加指数退避。

## Consequences

用户在获得真实成果后被询问，拒绝后下次询问的距离指数增长且有冷却；已 star 的用户不会再看到，仓库所有者 star 一次同样永久静默。代价是每次询问前一次 gh 只读调用。子 Agent 与编排工作会话的完成同样计数，一个大型任务可能一次满足阈值；若反馈认为过于频繁，可改为只统计用户直接发起的会话。开发环境没有 gh 时同样会出现浏览器回退提示，删除数据目录中的 `star-prompt.json` 可重置。

2026-12-27 验证：desktop、web、shared 测试全部通过。Electron 内用协议 fixture 真实完成 3 次运行后提示自动出现，核对了浅色、深色与 390px 窄屏；点击 Star 成功、关闭后的退避持久化、无 gh 时的浏览器回退、PUT 失败后的回退均已核对。本机未安装 gh，以上 gh 路径由 PATH 中的假 gh 脚本覆盖，未向 GitHub 发出真实请求；未实际点击「打开 GitHub」，因为会打开外部浏览器。
