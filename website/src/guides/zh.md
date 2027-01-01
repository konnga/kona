# 快速上手

Kona 把本机的编程 Agent、项目文件和 Git 变更放在同一个窗口。第一次使用时，选一个熟悉的项目，让 Agent 带你读一遍代码。

<figure>
  <img width="1920" height="1173" class="for-light" src="../../shots/workbench-light.webp" alt="Kona 工作台中的项目、会话和文件编辑器" />
  <img width="1920" height="1173" class="for-dark" src="../../shots/workbench-dark.webp" alt="Kona 工作台中的项目、会话和文件编辑器" />
</figure>

## 安装 Kona

打开[下载页](../../download/)，选择操作系统和处理器架构。Mac 用户可以在苹果菜单的「关于本机」中查看芯片型号。

- **macOS**　打开 DMG，把 Kona 拖到「应用程序」后启动。
- **Windows**　运行 EXE 并按向导完成安装，或解压 ZIP 后运行 Kona。
- **Linux**　为 AppImage 添加可执行权限后启动。Debian 和 Ubuntu 也可以安装 DEB 包。

## 接入第一个 Agent

1. 点击左下角的齿轮，进入 **设置 → Agent**，选择「检测本机 Agent」。
2. 选择已安装的 Agent。如果没有找到，可以指定可执行文件路径，或使用该 Agent 提供的安装选项。
3. 登录账号或选择模型服务，点击「检查连接」确认 Kona 能与本机程序通信。

「验证默认模型」会向模型发送一次真实请求，可能消耗额度。有关多账号和自定义服务的配置，参见 [Agent 接入](../agent-setup/)。

## 打开项目并开始会话

在左侧栏添加一个项目文件夹，选中项目并新建会话。选择刚接入的 Agent，发送下面这条消息。

> 请阅读这个项目的 README 和入口文件，告诉我怎样在本地启动项目，并列出你参考的文件。先不要修改代码。

在中间的对话区查看回复，点击回复中的文件链接，就能在右侧工作区对照源码。想接着上次的工作继续，可以在项目下查找[已有会话](../workspace/)。

## 审阅第一次修改

可以让 Agent 为 README 补充一条启动说明。遇到授权请求时，先核对操作和涉及的文件。完成后，点击会话状态栏的 Git 分支，逐个文件查看差异，选中要保留的行并暂存。

继续了解 [Git 变更审阅](../git-workspace/)，或查看[设置与快捷键](../settings/)。
