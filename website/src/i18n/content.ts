import type { BrandKey } from '../data/brands'

export type Locale = 'zh' | 'en'

export interface AgentEntry {
  id: string
  name: string
  brand: BrandKey
  tier: 'native' | 'acp'
  customProvider?: boolean
  note?: string
}

export interface FaqItem {
  q: string
  a: string
}

export type WorkbenchShotId = 'orchestrate' | 'diff' | 'worktrees' | 'routing' | 'usage' | 'terminal'

export interface WorkbenchTab {
  id: WorkbenchShotId
  label: string
  shortLabel: string
  shot: string
  alt: string
}

export interface SiteContent {
  langAttr: string
  meta: {
    title: string
    description: string
  }
  nav: {
    capabilities: string
    daemon: string
    agents: string
    faq: string
    download: string
    github: string
    switchLangLabel: string
    switchLangHref: string
    switchLangShort: string
    themeToggleLabel: string
    paletteHint: string
    menuLabel: string
  }
  palette: {
    placeholder: string
    empty: string
    groups: {
      workbench: string
      actions: string
    }
    actions: {
      closeWindow: string
      toggleTheme: string
      switchLang: string
      download: string
    }
    footerNav: string
    footerSelect: string
    footerClose: string
  }
  hero: {
    title: string
    subtitle: string
    primaryCta: string
    secondaryCta: string
  }
  workbench: {
    tabs: WorkbenchTab[]
    controls: {
      compare: string
      compareActive: string
      zoom: string
      close: string
      prev: string
      next: string
      lightLabel: string
      darkLabel: string
    }
  }
  daemonBand: {
    title: string
    copy: string
    closeBtn: string
    reopenBtn: string
    closedHeadline: string
    closedMeta: string
    handoffBtn: string
    handoffDone: string
    uptimePrefix: string
    shotAlt: string
  }
  gallery: {
    title: string
    subtitle: string
    cards: {
      id: 'diff' | 'worktree' | 'browser' | 'search' | 'routing' | 'usage'
      shot: string
      targetTab: WorkbenchShotId
      title: string
      body: string
    }[]
  }
  agents: {
    title: string
    filters: { id: 'all' | 'core' | 'provider' | 'acp'; label: string }[]
    acpBadge: string
    items: AgentEntry[]
  }
  faq: {
    title: string
    items: FaqItem[]
  }
  download: {
    title: string
    subtitle: string
    macosBtn: string
    githubBtn: string
    platformNote: string
  }
  footer: {
    tagline: string
    columns: {
      title: string
      links: { label: string; href: string; external?: boolean }[]
    }[]
    bottom: string
  }
}

export const GITHUB_REPO_URL = 'https://github.com/konnga/kona'
export const GITHUB_RELEASES_URL = 'https://github.com/konnga/kona/releases'

export const CONTENT: Record<Locale, SiteContent> = {
  zh: {
    langAttr: 'zh-CN',
    meta: {
      title: 'Kona — 属于本机 Coding Agents 的协同工作台',
      description:
        '并行驱动 Codex、Claude Code、DeepSeek Harness、Pi 等本机 CLI，每个任务拥有独立 Worktree；关窗不中断、Diff 行级批注回传、零侵入模型路由与多来源 Token 用量。',
    },
    nav: {
      capabilities: '核心能力',
      daemon: '后台与接力',
      agents: 'Agent 生态',
      faq: 'FAQ',
      download: '下载',
      github: 'GitHub',
      switchLangLabel: 'Switch to English',
      switchLangHref: '/en/',
      switchLangShort: 'EN',
      themeToggleLabel: '切换深浅色主题',
      paletteHint: '命令面板',
      menuLabel: '导航菜单',
    },
    palette: {
      placeholder: '搜索工作台视图或快速操作…',
      empty: '没有匹配的命令',
      groups: {
        workbench: '工作台视图',
        actions: '快速操作',
      },
      actions: {
        closeWindow: '关闭窗口并保持后台服务运行',
        toggleTheme: '切换深色 / 浅色外观',
        switchLang: 'Switch to English',
        download: '前往下载 Kona',
      },
      footerNav: '选择',
      footerSelect: '执行',
      footerClose: '关闭',
    },
    hero: {
      title: '用一个工作台，并行驱动你所有的 Coding Agents',
      subtitle:
        '把本机已装好的 Codex、Claude Code、DeepSeek 与 Pi 聚进同一窗口，在独立 Worktree 里并行推进，看 Diff 直接批注返工，关窗任务也不停。',
      primaryCta: '下载 macOS 版本',
      secondaryCta: '查看 GitHub',
    },
    workbench: {
      tabs: [
        { id: 'orchestrate', label: '三栏工作台', shortLabel: '工作台', shot: 'workbench', alt: 'Kona 三栏协同工作台：会话导航、对话与代码编辑器' },
        { id: 'diff', label: 'Diff 批注', shortLabel: 'Diff', shot: 'diff', alt: 'Kona 变更审阅：单行暂存与行级批注反馈' },
        { id: 'worktrees', label: '工作总览', shortLabel: '总览', shot: 'overview', alt: 'Kona 工作总览：独立 Worktree 并发与集中审批' },
        { id: 'routing', label: '模型路由', shortLabel: '路由', shot: 'providers', alt: 'Kona 模型供应商与零侵入 Agent 路由' },
        { id: 'usage', label: '用量看板', shortLabel: '用量', shot: 'usage', alt: 'Kona 多来源 Token 热力图、趋势与费用看板' },
        { id: 'terminal', label: '内置终端', shortLabel: '终端', shot: 'terminal', alt: 'Kona 内置真实 PTY 终端与工作区联动' },
      ],
      controls: {
        compare: '深浅对比',
        compareActive: '退出对比',
        zoom: '全屏查看',
        close: '关闭',
        prev: '上一张',
        next: '下一张',
        lightLabel: '暖纸浅色',
        darkLabel: '暖碳深色',
      },
    },
    daemonBand: {
      title: '窗口关了，活没停。换个 Agent，上下文不断。',
      copy: 'Kona 用独立后台服务托管所有真实进程。随时关掉窗口腾出屏幕，或把 Claude Code 排查到一半的现场一键移交给 Codex 接着干。',
      closeBtn: '模拟关闭窗口',
      reopenBtn: '重新打开窗口，接回现场',
      closedHeadline: '窗口已关闭 · 后台服务持续托管中',
      closedMeta: 'worktree/release-check · PTY 与审批会话保持活跃',
      handoffBtn: '切换总览 / 工作台',
      handoffDone: '已切回三栏工作台',
      uptimePrefix: '后台运行',
      shotAlt: 'Kona 桌面工作台深色实机界面',
    },
    gallery: {
      title: '为多 Agent 打造，从头到尾。',
      subtitle: '传统 IDE 是为你一个人设计的；Kona 是为你和并行干活的多个 Agent 一起设计的。',
      cards: [
        {
          id: 'diff',
          shot: 'crop-diff',
          targetTab: 'diff',
          title: 'Diff 上批注，直接发回改',
          body: '按块或单行精细暂存，点行号写意见一键发回当前会话修订，直接发起 GitHub PR。',
        },
        {
          id: 'worktree',
          shot: 'crop-overview',
          targetTab: 'worktrees',
          title: '独立 Worktree 并发不打架',
          body: '从固定提交派生隔离副本，配合角色模板与依赖队列，所有审批汇总在侧栏总览。',
        },
        {
          id: 'browser',
          shot: 'crop-terminal',
          targetTab: 'terminal',
          title: '真实 PTY 终端与隔离预览',
          body: '终端尺寸自适应且重连不断；消息里的 localhost 链接在权限隔离的内置浏览器打开。',
        },
        {
          id: 'search',
          shot: 'crop-editor',
          targetTab: 'orchestrate',
          title: '内置代码编辑器与目录树',
          body: '内置目录树、⌘⇧F 树形/列表搜索与多语言高亮；外部改写文件时自动保留草稿对比。',
        },
        {
          id: 'routing',
          shot: 'crop-providers',
          targetTab: 'routing',
          title: '零侵入模型路由与能力同步',
          body: '支持 cc-switch 只读导入，仅在进程启动时隔离注入；可视化映射每个供应商与目标 Agent。',
        },
        {
          id: 'usage',
          shot: 'crop-usage',
          targetTab: 'usage',
          title: '多来源 Token 热力图与账单',
          body: '自动聚合本机各 Agent 日志，一张图看清年度活跃热力分布、趋势曲线与预估费用。',
        },
      ],
    },
    agents: {
      title: '直接驱动你装好的真实运行时',
      filters: [
        { id: 'all', label: '全部' },
        { id: 'core', label: '原生集成' },
        { id: 'provider', label: '自定义供应商' },
        { id: 'acp', label: 'ACP 扩展' },
      ],
      acpBadge: 'ACP',
      items: [
        { id: 'codex', name: 'Codex CLI', brand: 'codex', tier: 'native', customProvider: true, note: '原生恢复、审批、自定义供应商与跨 Agent 交接' },
        { id: 'claude', name: 'Claude Code', brand: 'claude', tier: 'native', customProvider: true, note: '原生模型目录、会话继续与隔离供应商注入' },
        { id: 'pi', name: 'Pi', brand: 'pi', tier: 'native', customProvider: true, note: '真实进程、写入审批扩展与自定义供应商' },
        { id: 'deepseek', name: 'DeepSeek Harness', brand: 'deepseek', tier: 'native', customProvider: true, note: '原生历史留存与自定义模型路由' },
        { id: 'antigravity', name: 'Antigravity', brand: 'antigravity', tier: 'native', note: '原生历史读取与跨 Agent 交接' },
        { id: 'workbuddy', name: 'WorkBuddy', brand: 'workbuddy', tier: 'native', customProvider: true, note: 'WorkBuddy 运行时接入与多配置切换' },
        { id: 'zcode', name: 'ZCode', brand: 'zcode', tier: 'native', note: '原生历史读取与真实 Runtime 驱动' },
        { id: 'doubao', name: '豆包', brand: 'doubao', tier: 'native', note: '开放平台接口与会话协议接入' },
        { id: 'cursor', name: 'Cursor', brand: 'cursor', tier: 'acp' },
        { id: 'opencode', name: 'OpenCode', brand: 'opencode', tier: 'acp' },
        { id: 'gemini', name: 'Gemini CLI', brand: 'gemini', tier: 'acp' },
        { id: 'kimi', name: 'Kimi CLI', brand: 'kimi', tier: 'acp' },
        { id: 'qwen', name: 'Qwen Code', brand: 'qwen', tier: 'acp' },
        { id: 'codebuddy', name: 'CodeBuddy', brand: 'codebuddy', tier: 'acp' },
        { id: 'trae', name: 'Trae', brand: 'trae', tier: 'acp' },
        { id: 'qoder', name: 'Qoder', brand: 'qoder', tier: 'acp' },
        { id: 'kiro', name: 'Kiro', brand: 'kiro', tier: 'acp' },
        { id: 'copilot', name: 'Copilot CLI', brand: 'copilot', tier: 'acp' },
        { id: 'goose', name: 'Goose', brand: 'goose', tier: 'acp' },
        { id: 'cline', name: 'Cline', brand: 'cline', tier: 'acp' },
      ],
    },
    faq: {
      title: '常见问题',
      items: [
        {
          q: '要另外注册账号或购买 API 吗？',
          a: '不用。Kona 直接复用各个 Agent CLI 本机的登录与订阅，本身不需要注册账号。需要自定义中转或模型时，在「设置 → 模型供应商」添加或从 cc-switch 只读导入即可。',
        },
        {
          q: '会改我本机 CLI 的配置吗？终端里还能照常用吗？',
          a: '不会改写，终端里照常用。自定义供应商通过独立配置目录和进程级环境变量注入，仅对 Kona 启动的会话生效；终端里聊到一半的原生会话也能直接在 Kona 继续。',
        },
        {
          q: '关掉窗口，正在跑的 Agent 会停吗？',
          a: '不会。Agent 子进程与 PTY 终端由独立的后台服务托管，关闭窗口不中断任务，重新打开就能接着看流式输出、连回终端并处理审批。',
        },
        {
          q: '多个会话同时改同一个项目会不会打架？',
          a: '同一工作目录同一时间只允许一个活跃会话，避免互相覆盖。需要并行改动同一仓库时，打开 Worktree 模式或派发子任务，每个任务运行在独立目录与分支中；临时问答也可在独立空目录里并行。',
        },
        {
          q: '密钥和本地数据的安全边界是什么？',
          a: '渲染进程默认开启 contextIsolation 与 sandbox，API 密钥通过系统钥匙串加密存储，对话和代码全部留在本机，并支持通过 KONA_HOME 隔离多实例数据。',
        },
      ],
    },
    download: {
      title: '把你的本机 Agents 收进一个窗口',
      subtitle: '复用你已装好的 CLI 与订阅，不锁专有格式，不改本机配置。',
      macosBtn: '下载 macOS 版本',
      githubBtn: '查看 GitHub',
      platformNote: 'macOS 14+ · Apple Silicon',
    },
    footer: {
      tagline: '让你的本机 Coding Agents 在同一个工作台里协同干活。',
      columns: [
        {
          title: '产品',
          links: [
            { label: '下载 macOS 版', href: GITHUB_RELEASES_URL, external: true },
            { label: '核心能力', href: '#capabilities' },
            { label: '支持的 Agent', href: '#agents' },
            { label: '常见问题', href: '#faq' },
          ],
        },
        {
          title: '文档',
          links: [
            { label: '快速上手', href: `${GITHUB_REPO_URL}#三分钟上手`, external: true },
            { label: 'Agent 接入指南', href: `${GITHUB_REPO_URL}/blob/main/docs/agent-setup.md`, external: true },
            { label: 'Git 工作区', href: `${GITHUB_REPO_URL}/blob/main/docs/git-workspace.md`, external: true },
            { label: '用量看板', href: `${GITHUB_REPO_URL}/blob/main/docs/usage-dashboard.md`, external: true },
          ],
        },
        {
          title: '社区',
          links: [
            { label: 'GitHub', href: GITHUB_REPO_URL, external: true },
            { label: '问题反馈', href: `${GITHUB_REPO_URL}/issues`, external: true },
            { label: '更新日志', href: GITHUB_RELEASES_URL, external: true },
          ],
        },
      ],
      bottom: '© 2026 Kona · Local-first Coding Agents Workbench',
    },
  },

  en: {
    langAttr: 'en',
    meta: {
      title: 'Kona — One desktop workbench for all your local Coding Agents',
      description:
        'Run Codex, Claude Code, DeepSeek Harness, and Pi side by side in isolated Git worktrees. Background daemon survives window close, inline diff comments steer agents directly, zero-intrusion routing, and unified token analytics.',
    },
    nav: {
      capabilities: 'Capabilities',
      daemon: 'Daemon & Handoff',
      agents: 'Agents',
      faq: 'FAQ',
      download: 'Download',
      github: 'GitHub',
      switchLangLabel: '切换到简体中文',
      switchLangHref: '/',
      switchLangShort: '中文',
      themeToggleLabel: 'Toggle light and dark theme',
      paletteHint: 'Command palette',
      menuLabel: 'Navigation menu',
    },
    palette: {
      placeholder: 'Jump to workbench view or run an action…',
      empty: 'No matching commands',
      groups: {
        workbench: 'Workbench Views',
        actions: 'Quick Actions',
      },
      actions: {
        closeWindow: 'Close window while keeping daemon live',
        toggleTheme: 'Toggle Light / Dark appearance',
        switchLang: '切换到简体中文',
        download: 'Jump to Download',
      },
      footerNav: 'Navigate',
      footerSelect: 'Run',
      footerClose: 'Close',
    },
    hero: {
      title: 'Run every local coding agent in one calm workbench',
      subtitle:
        'Drive your installed Codex, Claude Code, DeepSeek Harness, and Pi side by side in isolated worktrees. Annotate diffs inline to steer revisions—and close the window without stopping a run.',
      primaryCta: 'Download for Mac',
      secondaryCta: 'View on GitHub',
    },
    workbench: {
      tabs: [
        { id: 'orchestrate', label: 'Workbench', shortLabel: 'Workbench', shot: 'workbench', alt: 'Kona three-column desktop workbench with sidebar, conversation, and code editor' },
        { id: 'diff', label: 'Inline Diff', shortLabel: 'Diff', shot: 'diff', alt: 'Kona inline diff review with line comments and staging' },
        { id: 'worktrees', label: 'Overview', shortLabel: 'Overview', shot: 'overview', alt: 'Kona work overview showing parallel worktrees and pending approvals' },
        { id: 'routing', label: 'Providers', shortLabel: 'Routing', shot: 'providers', alt: 'Kona zero-drift model provider routing mapped to local agents' },
        { id: 'usage', label: 'Usage', shortLabel: 'Usage', shot: 'usage', alt: 'Kona multi-source token usage heatmap, trends, and cost dashboard' },
        { id: 'terminal', label: 'Terminal', shortLabel: 'Terminal', shot: 'terminal', alt: 'Kona integrated real PTY terminal docked below conversation' },
      ],
      controls: {
        compare: 'Light / Dark',
        compareActive: 'Exit split',
        zoom: 'Expand',
        close: 'Close',
        prev: 'Previous',
        next: 'Next',
        lightLabel: 'Warm Paper',
        darkLabel: 'Warm Dark',
      },
    },
    daemonBand: {
      title: 'Close the window. Runs keep going. Switch agents without losing state.',
      copy: 'An independent background service hosts every process and terminal. Close Kona to clear your screen, or jump between Overview approvals and active workspaces without losing state.',
      closeBtn: 'Close window',
      reopenBtn: 'Reopen & reconnect live',
      closedHeadline: 'Window closed · background daemon active',
      closedMeta: 'worktree/release-check · PTY & approvals stay live',
      handoffBtn: 'Toggle Overview / Workbench',
      handoffDone: 'Viewing three-column workbench',
      uptimePrefix: 'Daemon live',
      shotAlt: 'Kona desktop app running in warm dark theme',
    },
    gallery: {
      title: 'Agent-first, end to end.',
      subtitle: 'Traditional IDEs were built for one person typing. Kona is built for you and your parallel agents together.',
      cards: [
        {
          id: 'diff',
          shot: 'crop-diff',
          targetTab: 'diff',
          title: 'Annotate diffs, steer the agent',
          body: 'Stage by hunk or single line, drop review notes directly on code lines to send back, and ship GitHub PRs.',
        },
        {
          id: 'worktree',
          shot: 'crop-overview',
          targetTab: 'worktrees',
          title: 'Isolated worktrees, zero collisions',
          body: 'Branch parallel subtasks from a pinned commit with role presets and queues—every approval lands in Overview.',
        },
        {
          id: 'browser',
          shot: 'crop-terminal',
          targetTab: 'terminal',
          title: 'Real PTY & isolated preview browser',
          body: 'Adaptive terminals reconnect across closes; localhost URLs open in a permission-isolated built-in browser.',
        },
        {
          id: 'search',
          shot: 'crop-editor',
          targetTab: 'orchestrate',
          title: 'Built-in code editor & file tree',
          body: 'Built-in file tree, ⌘⇧F tree/list search, multi-language highlighting, and draft diffing on external edits.',
        },
        {
          id: 'routing',
          shot: 'crop-providers',
          targetTab: 'routing',
          title: 'Zero-drift routing & Skills sync',
          body: 'Read-only cc-switch imports injected per child process, with visual mapping from each provider to its agents.',
        },
        {
          id: 'usage',
          shot: 'crop-usage',
          targetTab: 'usage',
          title: 'Unified token heatmap & spend',
          body: 'Aggregates local logs from every agent into annual heatmaps, daily trends, and estimated spend.',
        },
      ],
    },
    agents: {
      title: 'Runs your real local CLIs',
      filters: [
        { id: 'all', label: 'All' },
        { id: 'core', label: 'Native' },
        { id: 'provider', label: 'Custom Providers' },
        { id: 'acp', label: 'ACP' },
      ],
      acpBadge: 'ACP',
      items: [
        { id: 'codex', name: 'Codex CLI', brand: 'codex', tier: 'native', customProvider: true, note: 'Native resume, approvals, custom providers & handoff' },
        { id: 'claude', name: 'Claude Code', brand: 'claude', tier: 'native', customProvider: true, note: 'Native model catalog, resume & isolated provider routing' },
        { id: 'pi', name: 'Pi', brand: 'pi', tier: 'native', customProvider: true, note: 'Live process runtime, write approvals & custom providers' },
        { id: 'deepseek', name: 'DeepSeek Harness', brand: 'deepseek', tier: 'native', customProvider: true, note: 'Native history retention & custom model routing' },
        { id: 'antigravity', name: 'Antigravity', brand: 'antigravity', tier: 'native', note: 'Native history reading & cross-agent handoff' },
        { id: 'workbuddy', name: 'WorkBuddy', brand: 'workbuddy', tier: 'native', customProvider: true, note: 'WorkBuddy runtime & multi-profile switching' },
        { id: 'zcode', name: 'ZCode', brand: 'zcode', tier: 'native', note: 'Native history reading & real runtime driver' },
        { id: 'doubao', name: 'Doubao', brand: 'doubao', tier: 'native', note: 'Open-platform API & session protocol integration' },
        { id: 'cursor', name: 'Cursor', brand: 'cursor', tier: 'acp' },
        { id: 'opencode', name: 'OpenCode', brand: 'opencode', tier: 'acp' },
        { id: 'gemini', name: 'Gemini CLI', brand: 'gemini', tier: 'acp' },
        { id: 'kimi', name: 'Kimi CLI', brand: 'kimi', tier: 'acp' },
        { id: 'qwen', name: 'Qwen Code', brand: 'qwen', tier: 'acp' },
        { id: 'codebuddy', name: 'CodeBuddy', brand: 'codebuddy', tier: 'acp' },
        { id: 'trae', name: 'Trae', brand: 'trae', tier: 'acp' },
        { id: 'qoder', name: 'Qoder', brand: 'qoder', tier: 'acp' },
        { id: 'kiro', name: 'Kiro', brand: 'kiro', tier: 'acp' },
        { id: 'copilot', name: 'Copilot CLI', brand: 'copilot', tier: 'acp' },
        { id: 'goose', name: 'Goose', brand: 'goose', tier: 'acp' },
        { id: 'cline', name: 'Cline', brand: 'cline', tier: 'acp' },
      ],
    },
    faq: {
      title: 'Frequently asked questions',
      items: [
        {
          q: 'Do I need a Kona account or separate API credits?',
          a: 'No. Kona directly reuses your existing local CLI logins and subscriptions. Add custom providers anytime under Settings → Model Providers or import read-only from cc-switch.',
        },
        {
          q: 'Will Kona modify my local CLI configs?',
          a: 'Never. Custom providers use isolated directories and child-process environment variables strictly for Kona sessions. Your terminal works normally, and you can resume native terminal sessions inside Kona.',
        },
        {
          q: 'What happens if I close the window while an agent is working?',
          a: 'Nothing stops. Agent processes and PTY terminals live in an independent background service—reopen Kona anytime to reconnect to live output and pending approvals.',
        },
        {
          q: 'Can multiple sessions edit the same repository safely?',
          a: 'Each working directory allows one active session to prevent overwrites. For parallel edits, enable Worktree mode or delegate subtasks—each runs in its own branch and folder.',
        },
        {
          q: 'How are secrets and local data isolated?',
          a: 'Renderer processes enforce contextIsolation and sandbox by default, API keys live in OS encrypted storage, all code stays on your machine, and KONA_HOME isolates multiple instances.',
        },
      ],
    },
    download: {
      title: 'Ready to bring your agents together?',
      subtitle: 'Runs your local CLIs and logins—no proprietary lock-in, zero config drift.',
      macosBtn: 'Download for Mac',
      githubBtn: 'View on GitHub',
      platformNote: 'macOS 14+ · Apple Silicon',
    },
    footer: {
      tagline: 'One calm desktop workbench for all your local Coding Agents.',
      columns: [
        {
          title: 'Product',
          links: [
            { label: 'Download for Mac', href: GITHUB_RELEASES_URL, external: true },
            { label: 'Capabilities', href: '#capabilities' },
            { label: 'Agents', href: '#agents' },
            { label: 'FAQ', href: '#faq' },
          ],
        },
        {
          title: 'Docs',
          links: [
            { label: 'Quick Start', href: `${GITHUB_REPO_URL}#三分钟上手`, external: true },
            { label: 'Agent Setup', href: `${GITHUB_REPO_URL}/blob/main/docs/agent-setup.md`, external: true },
            { label: 'Git Workspace', href: `${GITHUB_REPO_URL}/blob/main/docs/git-workspace.md`, external: true },
            { label: 'Usage Dashboard', href: `${GITHUB_REPO_URL}/blob/main/docs/usage-dashboard.md`, external: true },
          ],
        },
        {
          title: 'Community',
          links: [
            { label: 'GitHub', href: GITHUB_REPO_URL, external: true },
            { label: 'Issues', href: `${GITHUB_REPO_URL}/issues`, external: true },
            { label: 'Changelog', href: GITHUB_RELEASES_URL, external: true },
          ],
        },
      ],
      bottom: '© 2026 Kona · Local-first Coding Agents Workbench',
    },
  },
}
