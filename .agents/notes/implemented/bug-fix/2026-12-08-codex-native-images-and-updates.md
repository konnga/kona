# Agent Note: Codex 原生图片与外部会话更新

Status: implemented

## Problem

用户对照 Codex 与 Kona 的同一会话，发现用户截图缺失、imageView 显示不支持占位，且 Codex 正在产生的回复未进入 Kona。原解析器把 localImage 转为文字、未处理 imageView；原生历史只在选择会话或显式刷新时读取，独立 Codex 客户端的进度不会发出 Kona 后台运行事件。

本机 Codex 0.172.0 的实际 app-server 读取确认：用户图片是 userMessage.content 中的 localImage，工具看图是 imageView.path；当前会话仍在 Codex 客户端执行时，独立历史进程 thread/read 返回 notLoaded，最新轮次也可能返回 interrupted。因此不能依赖该独立进程的活动状态决定是否刷新，更不能为观看进度调用 thread/resume。

## Decision

[图片解析](../../../../packages/service/src/agents/codex-images.ts)将 localImage、内嵌 image 与 imageView 转为轻量图片引用。历史列表只返回图片序号和名称，具体字节通过具名 nativeImage 接口按需读取。后台按会话绑定配置、项目、原生会话、轮次和条目身份核对，并使用 thread/items/read 重新取得该条目；renderer 不提交任意路径或 URL。

支持 PNG、JPEG、GIF、WebP，单图最多 5 MB。文件读取复用原有普通文件、软链接和读前后身份检查；内嵌 data URL 验证编码与真实文件头，不自动请求远程图片。用户粘贴的临时路径可以在原记录明确引用时读取；文件失效或不支持时显示实际错误并可重试，不展示假图片，也不复制入 Kona 附件库。

[图片组件](../../../../apps/web/src/components/ConversationImages.vue)在图片接近可见区域时加载，渲染受限 data 图片，并在会话变化／卸载后丢弃迟到响应。主会话和原生历史预览均提供原生来源上下文；Kona 自己运行时收到的 imageView 也保留引用。

[共用查看器](../../../../apps/web/src/components/ImageViewer.vue)使用已读取的图片内容打开会话工作区标签、添加到草稿、复制图像和下载副本。Finder 定位仅对有本地文件的图片可用。[主进程](../../../../apps/desktop/src/main/image-ipc.ts)按原生条目、会话附件或会话工作目录引用重新核对文件和预览版本，再交给系统定位。绝对路径只在后台与主进程之间传递。

[原生阅读控制器](../../../../apps/web/src/native-transcript.ts)对当前可见的 Codex 历史按[已核对的原生记录文件变更](../../../../packages/service/src/agents/codex-rollout-watch.ts)合并触发最新页读取。两秒轮询负责补漏，失败后十秒重试；通过[桌面窗口显示状态](../../../../apps/desktop/src/main/window-visibility.ts)判断是否主动隐藏／最小化，切到其他页面、实时来源或 Kona 接管执行时停止。窗口仅失焦或被其他应用遮挡继续同步，不以 Chromium 的 document.hidden 误判用户停止观看；显示／聚焦及返回会话立即补读，重复状态通知不推迟定时器。按原生条目 ID 更新现有文字、追加新条目，并在需要时读取中间页找到旧尾部，最多补十页。保留已展开旧页与游标；内容未变化时保留数组身份，避免不必要的滚动恢复。快速切会话仍使用代次丢弃旧响应。

同步的是 Codex 已写入原生历史的内容，不承诺读取尚未写出的逐 token 流。只读进程不恢复会话、不发 prompt、不接管外部审批；不凭不可靠的活动标记伪造 Kona 执行状态。其他供应商继续原有读取行为。

## Alternatives considered

**用 thread/resume 订阅外部会话。** 可能接管执行或改变原客户端上下文，不符合只读观看的边界。

**依赖独立 app-server 的 thread.active。** 已观察到实际执行中会话被标为 notLoaded，不能作为刷新门槛。

**把路径直接交给图片元素或开放任意本地读取接口。** renderer 不持有原生文件能力；以原生条目身份核对后返回受限栅格数据。

**每次刷新替换成最近 50 条。** 会丢失用户已加载旧页和阅读位置，改为按身份合并并补足新旧页之间的缺口。

## Consequences

用户在 Kona 可以看到原生截图和已落盘的新回复，保留当前会话的只读归属与阅读位置。代价是观看中的 Codex 会话每两秒使用一次受队列限制的历史读取；窗口隐藏后停止。超过同步补页上限时保留旧快照并提示手动刷新，不静默遗漏中间内容。

[用户消息显示](../../../../apps/web/src/conversation-user-text.ts)仅在所有图片名称与结构化图片引用逐一对应时，识别 Codex 已知附件包装格式并显示实际请求；原始文字保持不变，可在逐条记录中核对。独立 browser-complete 界面指令也只在逐条记录中显示。普通文本、未知包装和不匹配附件保持原文。阅读控制器观察消息内容高度，图片延迟解码后保持底部跟随；用户上翻时继续保留位置。

原生图片仍依赖供应商原文件的可用性，不恢复已删除的临时截图、远程 fileId 或远端 URL。证据与验证限制记录于[验证说明](../../../../docs/readiness.md)。
