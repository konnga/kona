# Agent Note: 会话明确链接的工作目录外图片按需预览

Status: implemented

## Problem

ZCode 会话的回复用 Markdown 链接引用工作目录外的图片（例如 `kona-promo/x-v0.1.3/images/en/01-hero.png`，而会话 cwd 是 `kona`）。[工作区引用解析](../../../../apps/web/src/conversation-workspace.ts)只允许 cwd 内的本地路径，越界链接在渲染时退化为纯文本：既没有文件类型图标，也没有任何可点击的入口，用户对照 ZCode 原生界面时看到的是“图片没有渲染”。

原有边界是有意设置的：渲染进程不能凭消息里的路径取得任意文件。但 Codex／Claude 原生图片已有先例（见[原生图片修正](2026-12-08-codex-native-images-and-updates.md)）：只要路径来自已核对的原生记录，后台就按受限方式读取栅格图。

## Decision

本地文件引用先保留展示：无论能否打开，都渲染文件类型图标与路径提示；cwd 内的链接照旧可打开，其他文件与其他协议保持不可打开。

消息明确链接的本地图片可以按需预览，读取必须经过后台三步核对（[链接核对](../../../../packages/service/src/linked-images.ts)、[文件读取](../../../../packages/service/src/files.ts)、[后台入口](../../../../packages/service/src/manager.ts)）：

1. 渲染进程只提交 Kona 会话 id、条目 id 与链接路径，经由具名接口 `files.linked-image`（[preload](../../../../apps/desktop/src/preload/index.ts)）与 Finder 定位的 `linked` 图片位置。
2. 后台从自己的来源取回该条目正文：Kona 存储中的用户／助手消息直接查询；原生历史条目通过读取器的 `text()` 回读。目前 [ZCode 与 Codex 读取器](../../../../packages/service/src/agents/native-history.ts)实现了回读，其他读取器不启动进程，保持不可读取。
3. 链接路径必须以 Markdown 链接、图片、引用定义或 `<img src>` 的形式出现在该正文中（接受原文与百分号编码两种写法），散文中提到的路径不算数；相对路径按会话 cwd 解析。

通过后才读取文件：复用工作区文件的普通文件、软链接、读前读后身份检查，≤5 MB，仅 `previewImageMime` 识别的栅格签名；SVG、文本与非图片一律拒绝并显示原因。Finder 定位走同一条核对，并要求字节版本与预览一致。

界面复用 [ConversationResource](../../../../apps/web/src/components/ConversationResource.vue)：带图片扩展名的越界引用显示为可点击条目，点击后在消息内展开，不自动读取；读取失败显示实际错误。[ConversationItem](../../../../apps/web/src/components/ConversationItem.vue)把条目 id 传给 [MarkdownMessage](../../../../apps/web/src/components/MarkdownMessage.vue)，没有条目 id 的场合（任务目标、设置页等）仍是只读引用。

## Alternatives considered

**只修复展示，不读取内容。** 能恢复“这是文件”的提示，但与 ZCode 原生界面相比仍然点了没反应；用户确认需要可预览。

**让渲染层直接提交绝对路径，后台只做文件检查。** 等于向渲染进程开放任意本地图片读取，违背“消息里的路径不能绕过访问边界”。

**后台记录已下发条目的授权表，按表核对。** 对所有读取器通用且不用回读，但引入新的后台状态，重启后依赖重新下发；沿用原生图片“重新取得该条目”的无状态做法更一致，代价是每次点击启动一次读取器进程。

**用系统默认应用打开或仅在 Finder 显示。** 不在 Kona 内呈现图片，且仍需要后台核对路径；保留为 Finder 定位，不作为主路径。

**对正文做完整 Markdown 解析后再核对。** 需要把 marked 引入后台；链接目标语法有限，保守的文本匹配足够，误判只会导致不可预览而不会放开读取。

## Consequences

用户在 Kona 中可以直接查看会话明确引用的目录外图片；目录外的其他文件、未被链接的路径、工具输出里的路径仍不可读取。每次预览会对 Kona 存储做一次条目查找，或为原生条目启动一次读取器进程（ZCode 回读整个会话，受既有 2000 条／8 MB 上限约束）。

原生回读目前只覆盖 ZCode 与 Codex；Claude、Pi、ACP、DSH、WorkBuddy 的原生历史条目仍是只读引用，Kona 存储中的条目（含各 Agent 的实时运行记录）不受此限。SVG 不在可预览范围内。依赖路径在磁盘上的原文件，文件被删除或改动后显示错误而不是旧图。

验证：单元测试覆盖链接核对、文件边界与 Kona 存储／ZCode／Codex 夹具路径；使用真实 ZCode app-server 对一条真实会话做只读核对（仅 `session/list` 与 `session/messages`，四张图片读取成功，非图片、未链接路径与错误条目被拒绝）；以注入的会话记录在真实 Electron 中核对点击预览、错误显示与浅色／深色／窄屏布局。未执行：Codex 真实数据、其他读取器、Finder 定位的界面操作（后台路径解析已验证）。当前行为见[工作区说明](../../../../docs/workspace.md)。
