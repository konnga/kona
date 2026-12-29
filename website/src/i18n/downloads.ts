import type { Locale } from './content'
import type { DownloadArch, DownloadSystem } from '../lib/downloads'

export function architectureLabel(lang: Locale, system: DownloadSystem, arch: DownloadArch) {
  if (system === 'mac') return arch === 'arm64' ? (lang === 'zh' ? 'Apple 芯片' : 'Apple Silicon') : 'Intel'
  return arch === 'arm64' ? 'ARM64' : 'x64'
}

export function architectureHint(lang: Locale, system: DownloadSystem, arch: DownloadArch) {
  if (system === 'mac') return arch === 'arm64' ? (lang === 'zh' ? 'M1 及以后' : 'M1 and later') : (lang === 'zh' ? '较早的 Mac' : 'Older Macs')
  return arch === 'arm64' ? (lang === 'zh' ? 'ARM 设备' : 'ARM devices') : (lang === 'zh' ? '大多数电脑' : 'Most PCs')
}

export const DOWNLOAD_CONTENT = {
  zh: {
    title: '下载 Kona',
    pageDescription: '下载适用于 macOS、Windows 和 Linux 的 Kona，查看安装步骤和全部安装包。',
    more: '更多下载版本',
    recommended: '推荐',
    allAndInstall: '安装步骤和全部文件',
    githubDownload: '从 GitHub 下载',
    releaseNotes: '更新说明',
    platformLabel: '选择操作系统',
    download: '下载',
    install: '安装与启动',
    firstRun: '准备好你的 Agent',
    firstRunText: '复用已安装并登录的 Agent CLI，或在设置中配置模型供应商。打开 Kona 后，前往 Agent 设置检测本机环境。',
    setupDocs: 'Agent 接入指南',
    allFiles: '全部文件',
    system: '系统',
    architecture: '芯片架构',
    file: '文件',
    size: '大小',
    otherVersions: '历史版本',
    checksums: 'SHA-256 校验文件',
    source: '从源码构建',
    macHelp: '不确定 Mac 芯片？打开苹果菜单中的“关于本机”，查看“芯片”或“处理器”。',
    linuxHelp: 'AppImage 适用于多种发行版，Debian 和 Ubuntu 也可选择 DEB 安装包。',
    winHelp: '大多数 Intel / AMD 电脑选择 x64，Windows ARM 设备选择 ARM64。',
    steps: {
      mac: [
        { title: '打开 DMG 安装包', text: '选择与你的 Mac 芯片对应的版本，下载后打开 .dmg 文件。' },
        { title: '移入“应用程序”', text: '将 Kona 拖入“应用程序”文件夹，然后从那里启动。' },
        { title: '接入本机 Agent', text: '在 Agent 设置中检测并连接你已安装的 CLI。' },
      ],
      win: [
        { title: '运行 EXE 安装程序', text: '下载对应架构的 .exe 文件，双击开始安装。' },
        { title: '选择安装位置', text: '按安装向导完成设置，或下载 ZIP 解压使用。' },
        { title: '启动 Kona', text: '从开始菜单或安装目录打开，在 Agent 设置中接入 CLI。' },
      ],
      linux: [
        { title: '选择安装格式', text: '下载 AppImage，或为 Debian / Ubuntu 选择 DEB。' },
        { title: '安装或添加执行权限', text: '为 AppImage 添加可执行权限后启动，DEB 可通过系统软件安装器安装。' },
        { title: '连接本机环境', text: '打开 Kona，在 Agent 设置中检测已安装的 CLI。' },
      ],
    },
  },
  en: {
    title: 'Download Kona',
    pageDescription: 'Download Kona for macOS, Windows, and Linux. Find installation steps and all available packages.',
    more: 'More downloads',
    recommended: 'Recommended',
    allAndInstall: 'Installation and all files',
    githubDownload: 'Download from GitHub',
    releaseNotes: 'Release notes',
    platformLabel: 'Choose your operating system',
    download: 'Download',
    install: 'Install and get started',
    firstRun: 'Bring your own agents',
    firstRunText: 'Reuse the Agent CLIs you have installed and signed into, or configure a model provider in Settings. Open Agent settings in Kona to discover your local tools.',
    setupDocs: 'Agent setup guide',
    allFiles: 'All files',
    system: 'System',
    architecture: 'Architecture',
    file: 'File',
    size: 'Size',
    otherVersions: 'Previous versions',
    checksums: 'SHA-256 checksums',
    source: 'Build from source',
    macHelp: 'Unsure which Mac you have? Open About This Mac in the Apple menu and check Chip or Processor.',
    linuxHelp: 'AppImage works across distributions. Debian and Ubuntu users can also choose a DEB package.',
    winHelp: 'Choose x64 for most Intel / AMD PCs, or ARM64 for Windows on ARM devices.',
    steps: {
      mac: [
        { title: 'Open the DMG', text: 'Download the build for your Mac chip and open the .dmg file.' },
        { title: 'Move to Applications', text: 'Drag Kona into Applications, then launch it from there.' },
        { title: 'Connect your agents', text: 'Discover and connect your installed CLIs in Agent settings.' },
      ],
      win: [
        { title: 'Run the EXE installer', text: 'Download the .exe for your architecture and double-click it.' },
        { title: 'Choose an installation folder', text: 'Follow the installer, or download and extract the ZIP package.' },
        { title: 'Launch Kona', text: 'Open Kona from Start or the installation folder, then connect your CLIs in Agent settings.' },
      ],
      linux: [
        { title: 'Choose a package', text: 'Download an AppImage, or choose DEB for Debian and Ubuntu.' },
        { title: 'Install or allow execution', text: 'Make the AppImage executable before launching it, or install the DEB with your software installer.' },
        { title: 'Connect your local tools', text: 'Open Kona and discover your installed CLIs in Agent settings.' },
      ],
    },
  },
}
