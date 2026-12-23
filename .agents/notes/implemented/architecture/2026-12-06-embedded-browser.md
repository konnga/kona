# Agent Note: 内置浏览器使用独立网页进程与具名桌面接口

Status: implemented

## Problem

用户要求像 Codex 桌面端一样在应用内浏览网页、预览本地项目，并与三栏对话工作区相邻。原有链接只打开系统浏览器。远程网页不能继承 Kona 的本地文件、Agent、终端或账号权限；页面也不能遮挡应用弹窗与审批。

## Decision

[浏览器主进程控制器](../../../../apps/desktop/src/main/browser.ts)为每个窗口管理至多 12 个 WebContentsView 标签。仅接收来自该窗口主渲染进程的具名 preload 调用，校验标签归属、URL、动作与可见区域。网页启用 sandbox、contextIsolation、webSecurity，关闭 Node、webview 和不安全混合内容，不加载 Kona preload。已有桌面 IPC 同时核对 sender 必须是主窗口 webContents，不能仅凭原生宿主窗口判断可信性。

网页使用独立的 `persist:kona-browser` 分区，网站登录和存储可保留在本机，与 Kona 主渲染分区分离；标签与浏览历史仅保留到当前窗口关闭，不写入会话数据库。摄像头、麦克风、位置、通知、屏幕共享等权限默认拒绝，下载交由用户显式打开系统浏览器处理，证书错误不绕过。顶层允许无嵌入账号密码的 HTTP／HTTPS（含 localhost、127.0.0.1、IPv6 loopback）以及用户从地址栏显式打开的本机绝对路径 `file://` 文件（拒绝远程 `file://host/...` 与账号密码）；主进程在 `will-navigate`、`will-redirect`、`will-frame-navigate`、`setWindowOpenHandler` 与 `webRequest.onBeforeRequest` 中严格阻断远程 HTTP／HTTPS 页面向 `file:` 的跨协议跳转与子资源读取。`file:` 页面也不透传到系统 `shell.openExternal`，自定义协议继续拦截。

[浏览器面板](../../../../apps/web/src/components/BrowserPanel.vue)使用 Buddy UI 按钮和地址栏、Lucide 图标。网页纳入[通用内容标签](2026-12-07-workspace-content-tabs.md)，只保留一个 BrowserPanel 报告当前活动网页的 viewport，防止多个隐藏实例互相覆盖显示区域。网页内容不放进 DOM iframe；面板只提交其可见区域，在隐藏、切换、弹窗、窗口缩放或渲染退出时隐藏原生视图。区域带单调序号并有存活超时，旧请求不能恢复过期位置；关闭标签和窗口显式释放网页 webContents。

顶部地球按钮、新标签页和 Markdown／终端链接进入浏览器；供应商登录和显式「在系统浏览器打开」继续用原接口。新会话也可浏览，不创建 Agent 会话。用户可把页面标题与地址加入对话草稿，不读取网页正文、不自动发送、不提供 Agent 网页点击／填写或页面注入接口。

## Alternatives considered

**iframe 内嵌网站。** 网站可通过 X-Frame-Options／frame-ancestors 禁止嵌入；独立网页视图能承载正常顶层导航，不修改网站安全头。

**给远程网页复用 Kona preload 或开启 webview。** 会扩大本地接口与进程边界，采用主进程创建、独立分区和无 preload 的 WebContentsView。

**直接接入 Agent 自动操控。** 当前明确需求是内置浏览器，自动化需要独立工具、授权和真实执行验证，本次没有把手动浏览宣称为 Agent 浏览能力。

## Consequences

用户能边对话边浏览网页、预览 localhost，并保留当前网页状态。原生视图不属于 DOM，必须同步布局与弹窗可见性，截图需要分别验证主界面和网页内容。浏览器并非完整 Chrome 配置文件，未实现扩展、下载管理、权限放行、跨窗口标签同步及跨重启恢复标签。说明与验证入口见[浏览器文档](../../../../docs/workspace.md)。
