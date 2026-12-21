import type { BrandKey } from '../data/brands'

export type Locale = 'zh' | 'en'

export interface AgentEntry {
  id: string
  name: string
  brand: BrandKey
  tier: 'native' | 'acp'
  protocol?: string
  customProvider?: boolean
}

export interface FaqItem {
  id: string
  q: string
  a: string
}

export type WorkbenchShotId = 'orchestrate' | 'split' | 'diff' | 'worktrees' | 'routing' | 'usage' | 'terminal'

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
    workbench: string
    hive: string
    workflow: string
    agents: string
    faq: string
    docs: string
    download: string
    github: string
    paletteHint: string
    menuLabel: string
    languageLabel: string
    themeTitles: {
      system: string
      light: string
      dark: string
    }
  }
  palette: {
    title: string
    placeholder: string
    empty: string
    close: string
    groups: {
      sections: string
      workbench: string
      actions: string
    }
    actions: {
      simulateClose: string
      cycleTheme: string
      switchLang: string
      download: string
      github: string
    }
  }
  hero: {
    titleLine1: string
    titleLine2Before: string
    titleLine2Accent: string
    titleLine2After: string
    subtitle: string
    primaryCta: string
    secondaryCta: string
    metaItems: string[]
  }
  workbench: {
    tabs: WorkbenchTab[]
  }
  ecosystem: {
    title: string
    filters: { id: 'all' | 'native' | 'provider' | 'acp'; label: string }[]
    items: AgentEntry[]
  }
  manifesto: {
    segments: { text: string; accent?: boolean }[]
  }
  hive: {
    title: string
    subtitle: string
    modes: {
      reel: string
      worktree: string
      daemon: string
      handoff: string
    }
  }
  chapters: {
    diff: {
      title: string
      sub: string
      alt: string
      bullets: { bold: string; text: string }[]
      demoFile: string
      demoLineOld: string
      demoLineNew: string
      demoComment: string
      demoBtn: string
      demoDone: string
    }
    routing: {
      title: string
      sub: string
      tabProviders: string
      tabUsage: string
      altProviders: string
      altUsage: string
      bullets: { bold: string; text: string }[]
    }
    terminal: {
      title: string
      sub: string
      alt: string
      bullets: { bold: string; text: string }[]
    }
  }
  blueprint: {
    title: string
    moreLabel: string
    closeLabel: string
    prevLabel: string
    nextLabel: string
    items: {
      icon: 'config' | 'shield' | 'snapshot' | 'queue' | 'sync' | 'home'
      eyebrow: string
      title: string
      body: string
      detail: string
      specs: string[]
    }[]
  }
  faq: {
    title: string
    sub: string
    items: FaqItem[]
  }
  final: {
    title: string
    sub: string
    primaryCta: string
    secondaryCta: string
    meta: string
  }
  footer: {
    links: { label: string; href: string; external?: boolean }[]
    legal: string
    licenseNote: string
  }
}

export const GITHUB_REPO_URL = 'https://github.com/konnga/kona'
export const GITHUB_RELEASES_URL = 'https://github.com/konnga/kona/releases'

const AGENTS_ZH: AgentEntry[] = [
  { id: 'codex', name: 'Codex CLI', brand: 'codex', tier: 'native', protocol: '恢复 · 审批', customProvider: true },
  { id: 'claude', name: 'Claude Code', brand: 'claude', tier: 'native', protocol: '目录 · 路由', customProvider: true },
  { id: 'pi', name: 'Pi 1.7+', brand: 'pi', tier: 'native', protocol: '写入审批', customProvider: true },
  { id: 'deepseek', name: 'DeepSeek Harness', brand: 'deepseek', tier: 'native', protocol: '原生历史', customProvider: true },
  { id: 'antigravity', name: 'Antigravity', brand: 'antigravity', tier: 'native', protocol: '跨 Agent 交接' },
  { id: 'workbuddy', name: 'WorkBuddy', brand: 'workbuddy', tier: 'native', protocol: '多配置切换', customProvider: true },
  { id: 'zcode', name: 'ZCode', brand: 'zcode', tier: 'native', protocol: '原生运行时' },
  { id: 'doubao', name: '豆包', brand: 'doubao', tier: 'native', protocol: '开放协议' },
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
]

const AGENTS_EN: AgentEntry[] = [
  { id: 'codex', name: 'Codex CLI', brand: 'codex', tier: 'native', protocol: 'Resume', customProvider: true },
  { id: 'claude', name: 'Claude Code', brand: 'claude', tier: 'native', protocol: 'Catalog', customProvider: true },
  { id: 'pi', name: 'Pi 1.7+', brand: 'pi', tier: 'native', protocol: 'Approvals', customProvider: true },
  { id: 'deepseek', name: 'DeepSeek Harness', brand: 'deepseek', tier: 'native', protocol: 'History', customProvider: true },
  { id: 'antigravity', name: 'Antigravity', brand: 'antigravity', tier: 'native', protocol: 'Handoff' },
  { id: 'workbuddy', name: 'WorkBuddy', brand: 'workbuddy', tier: 'native', protocol: 'Profiles', customProvider: true },
  { id: 'zcode', name: 'ZCode', brand: 'zcode', tier: 'native', protocol: 'Runtime' },
  { id: 'doubao', name: 'Doubao', brand: 'doubao', tier: 'native', protocol: 'Open API' },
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
]

export const CONTENT: Record<Locale, SiteContent> = {
  zh: {
    langAttr: 'zh-CN',
    meta: {
      title: 'Kona — 为优质的多 Agent 操作体验而来',
      description:
        '把你本机已装好的 Claude Code、Codex、DeepSeek Harness、Pi 聚进同一个桌面工作台：独立 Worktree 并发、关窗不中断、Diff 行级批注回传、零侵入路由与全量 Token 用量。',
    },
    nav: {
      workbench: '工作台',
      hive: '并发与后台',
      workflow: '审阅闭环',
      agents: '运行时',
      faq: 'FAQ',
      docs: '文档',
      download: '下载',
      github: 'GitHub',
      paletteHint: '命令面板',
      menuLabel: '导航菜单',
      languageLabel: '切换语言',
      themeTitles: {
        system: '主题：跟随系统',
        light: '主题：暖纸浅色',
        dark: '主题：暖碳深色',
      },
    },
    palette: {
      title: 'Kona 命令面板',
      placeholder: '跳转章节、切换工作台视图或执行操作…',
      empty: '没有匹配的命令',
      close: '关闭',
      groups: {
        sections: '页面章节',
        workbench: '工作台视图',
        actions: '快捷操作',
      },
      actions: {
        simulateClose: '体验关窗后后台保活',
        cycleTheme: '切换外观（跟随系统 / 暖纸 / 暖碳）',
        switchLang: 'Switch to English',
        download: '前往下载 Kona',
        github: '打开 GitHub 仓库',
      },
    },
    hero: {
      titleLine1: '为优质的多 Agent',
      titleLine2Before: '',
      titleLine2Accent: '操作体验',
      titleLine2After: '而来',
      subtitle:
        '把你本机的 Claude Code、Codex、DeepSeek 和 Pi 聚进同一张桌面。多任务在独立分支里并行推进，随时分屏对照、逐行批注，哪怕合上窗口，它们也在后台继续为你干活。',
      primaryCta: '下载 Kona',
      secondaryCta: '查看 GitHub',
      metaItems: ['免费开源', 'macOS · Windows · Linux', '零改写本机 CLI 配置'],
    },
    workbench: {
      tabs: [
        { id: 'orchestrate', label: '三栏工作台', shortLabel: '工作台', shot: 'workbench', alt: 'Kona 三栏协同工作台' },
        { id: 'split', label: '会话分屏', shortLabel: '分屏', shot: 'split-panes', alt: 'Kona 多会话分屏并行' },
        { id: 'diff', label: 'Diff 批注', shortLabel: 'Diff', shot: 'diff', alt: 'Kona 变更审阅与行级批注' },
        { id: 'worktrees', label: '工作总览', shortLabel: '总览', shot: 'overview', alt: 'Kona 工作总览与集中审批' },
        { id: 'routing', label: '模型路由', shortLabel: '路由', shot: 'providers', alt: 'Kona 零侵入模型供应商路由' },
        { id: 'usage', label: '用量看板', shortLabel: '用量', shot: 'usage', alt: 'Kona 多来源 Token 热力图与费用看板' },
        { id: 'terminal', label: '内置终端', shortLabel: '终端', shot: 'terminal', alt: 'Kona 内置真实 PTY 终端' },
      ],
    },
    ecosystem: {
      title: '直接驱动你本机装好的真实 CLI',
      filters: [
        { id: 'all', label: '全部 20' },
        { id: 'native', label: '原生集成 8' },
        { id: 'provider', label: '自定义路由 5' },
        { id: 'acp', label: 'ACP 扩展 12' },
      ],
      items: AGENTS_ZH,
    },
    manifesto: {
      segments: [
        { text: '每个任务都有自己的独立分支与工坊。' },
        { text: '独立后台常驻托管全部子进程与终端，' },
        { text: '关掉窗口，编排依旧稳步推进。', accent: true },
        { text: '不改写一行本机配置，全部代码留在本机。' },
      ],
    },
    hive: {
      title: '一个后台，多间独立工坊。',
      subtitle:
        '独立后台服务持有全部子进程、PTY 与 Worktree 写入锁。先看 60fps 全景动效演示，再随时切进右侧标签亲手操作审批、红灯关窗保活与跨 Agent 接力。',
      modes: {
        reel: '全景动效',
        worktree: 'Worktree 分室',
        daemon: '关窗保活',
        handoff: '跨 Agent 接力',
      },
    },
    chapters: {
      diff: {
        title: '看完 Diff 直接批注，发回修订。',
        sub: '不用来回复制代码段。在变更面板里按文件、按块或单行精细暂存，点行号写意见一键发回当前会话修订，满意后直接发起 GitHub PR。',
        alt: 'Kona 实机变更审阅界面：单行暂存与行级批注反馈',
        bullets: [
          { bold: '按块或单行精细暂存', text: '把确认无误的部分先收进暂存区，只退回有瑕疵的那几行。' },
          { bold: '精确行号上下文回传', text: '每条意见自动附带文件路径与行号范围，Agent 改得准、不跑偏。' },
          { bold: '外部冲突自动保草稿', text: '文件在外部被改写时保留当前草稿并支持直观对比合并。' },
        ],
        demoFile: 'src/auth/refresh-queue.ts · L42',
        demoLineOld: '  if (inflight) return inflight',
        demoLineNew: '  if (inflight) return withTimeoutGuard(inflight, signal)',
        demoComment: '复用 inflight 时也透传 AbortSignal，避免调用方取消后悬空等待。',
        demoBtn: '发送批注给 Claude Code',
        demoDone: '已按批注修订并更新 Diff',
      },
      routing: {
        title: '零侵入模型路由与全量用量。',
        sub: '支持从 cc-switch 只读导入供应商配置，仅在启动子进程时注入隔离配置目录与环境变量——绝不改写 ~/.claude 或 ~/.codex。同时自动聚合本机日志呈献年度热力图与费用估算。',
        tabProviders: '模型路由',
        tabUsage: '用量看板',
        altProviders: 'Kona 模型供应商与零侵入 Agent 路由界面',
        altUsage: 'Kona 多来源 Token 年度热力图、趋势与费用看板',
        bullets: [
          { bold: '子进程级隔离注入', text: '终端里单独运行 CLI 照样走原生配置，Kona 会话互不串味。' },
          { bold: '跨 Agent 同步 Skills 与 MCP', text: '集中查看、对比并同步各 Agent 能力配置，不再手工折腾 JSON。' },
          { bold: '多来源日志自动聚合', text: '按日/按模型拆解缓存命中与预估费用，年度活跃热力图一目了然。' },
        ],
      },
      terminal: {
        title: '内置真实 PTY 与隔离预览。',
        sub: '内置真实交互式 PTY，窗口缩放自适应且关窗重连不断；消息和终端里的 localhost 链接一键在权限隔离的内置浏览器打开，搭配目录树与 ⌘⇧F 树形/列表搜索。',
        alt: 'Kona 实机内置 PTY 终端与工作区联动界面',
        bullets: [
          { bold: 'PTY 随后台服务保活', text: '关窗再重开，dev server 和构建日志现场原封不动。' },
          { bold: 'localhost 一键隔离预览', text: '核对前端界面无需切走，且与本机 Agent 文件权限隔离。' },
          { bold: '多语言与 Shebang 高亮', text: '支持 TypeScript、Vue、Go、SQL、TOML、Dockerfile 及无后缀脚本。' },
        ],
      },
    },
    blueprint: {
      title: '本地优先，每一处边界都克制。',
      moreLabel: '查看技术细节',
      closeLabel: '关闭',
      prevLabel: '上一张卡片',
      nextLabel: '下一张卡片',
      items: [
        {
          icon: 'config',
          eyebrow: '配置隔离',
          title: '绝不改写全局 CLI 配置',
          body: '自定义供应商通过独立配置目录与子进程环境变量隔离注入，终端里原有工作流零干扰。',
          detail: '启动每个 Agent 子进程时，Kona 仅在当前进程环境里注入临时隔离目录与 Base URL / Key，绝不触碰 ~/.claude、~/.codex 或你的全局 Shell 配置。',
          specs: ['子进程级 env 隔离', '支持 cc-switch 只读导入', '原生终端零串味'],
        },
        {
          icon: 'shield',
          eyebrow: '安全边界',
          title: '沙箱隔离与钥匙串加密',
          body: '渲染进程默认开启 contextIsolation 与 sandbox，API 密钥存进系统钥匙串，代码不出本机。',
          detail: '所有系统读写、进程调度与密钥访问均收口到具名 preload 通道与后台服务；API Key 使用系统级加密钥匙串托管，对话与源码全程留存在本机磁盘。',
          specs: ['contextIsolation + sandbox', 'OS Keychain 加密托管', '零云端中转'],
        },
        {
          icon: 'snapshot',
          eyebrow: '可审计交付',
          title: '每轮快照与人工验收留痕',
          body: '自动记录每轮文件变动快照与执行命令依据，支持人工打标验收与结果导出。',
          detail: '每一轮 Agent 执行完毕自动归档文件变更摘要、执行命令与耗时；支持在 Diff 面板逐行批注返工，并在合并前留下清晰的人工验收记录。',
          specs: ['逐轮文件快照', '命令与测试留痕', '可导出验收报告'],
        },
        {
          icon: 'queue',
          eyebrow: '协同编排',
          title: '角色模板与有界并发队列',
          body: '沉淀常用角色职责、默认 Agent 与模型为模板，按同级依赖关系有序推进复杂任务。',
          detail: '把架构评审、单测补齐、前端微调等常见分工沉淀为角色预设；多个子任务按依赖拓扑排队并在独立 Worktree 中受控并发，不再失控刷屏。',
          specs: ['可复用角色预设', '依赖拓扑调度', '同目录写锁互斥'],
        },
        {
          icon: 'sync',
          eyebrow: '原生历史',
          title: '原生会话无缝续聊',
          body: '直接读取各 CLI 原生历史记录，终端里聊到一半的对话随时接回 Kona 继续推进。',
          detail: '无需迁移或锁定专有格式。Kona 直接发现并索引各 Agent CLI 的原生历史线程，支持一键接续上下文、跨 Agent 结构化移交或切回终端继续。',
          specs: ['直读原生会话日志', '无专有格式锁定', '支持跨 Agent 交接'],
        },
        {
          icon: 'home',
          eyebrow: '多开隔离',
          title: 'KONA_HOME 多实例隔离',
          body: '指定独立数据目录即可在同一台电脑并行跑多个互不干扰的 Kona 实例。',
          detail: '通过环境变量指定独立的 KONA_HOME 路径，即可同时运行日常开发与实验环境两套完全隔离的数据库、后台守护进程与主题偏好。',
          specs: ['独立数据库与日志', '独立后台守护进程', '日常 / 调试互不干扰'],
        },
      ],
    },
    faq: {
      title: '常见问题',
      sub: '关于本机登录、配置隔离、后台保活与安全边界的直接说明。',
      items: [
        {
          id: 'account',
          q: '要另外注册账号或购买 API 吗？',
          a: '不用。Kona 直接复用各个 Agent CLI 本机的登录与订阅，本身不需要注册账号。想接第三方中转或自定义模型时，在「设置 → 模型供应商」添加或从 cc-switch 只读导入即可。',
        },
        {
          id: 'config',
          q: '会改我本机 CLI 的配置吗？终端里还能照常用吗？',
          a: '不会改写，终端里照常用。自定义模型供应商通过独立配置目录和进程级环境变量注入，仅对 Kona 启动的会话生效；终端里聊到一半的原生会话也可以直接在 Kona 里继续。',
        },
        {
          id: 'daemon',
          q: '关掉窗口，正在跑的 Agent 会停吗？',
          a: '不会。Agent 子进程与 PTY 终端由独立的后台服务托管，关闭窗口不中断任务，重新打开就能接着看流式输出、连回终端并处理审批。',
        },
        {
          id: 'worktree',
          q: '多个会话同时改同一个项目会不会打架？',
          a: '同一工作目录同一时间只允许运行一个活跃会话，避免互相覆盖。需要并行修改同一仓库时，打开 Worktree 模式或通过子任务分派，每个任务运行在独立目录与分支中；临时问答也可以选「不在项目中工作」在独立空目录里并行。',
        },
        {
          id: 'security',
          q: '密钥和本地数据的安全边界是什么？',
          a: '渲染进程默认开启 contextIsolation 与 sandbox，API 密钥通过系统钥匙串加密存储，对话和代码全部留在本机，并支持通过 KONA_HOME 隔离多实例数据。',
        },
      ],
    },
    final: {
      title: '为优质的多 Agent 操作体验而来',
      sub: '直接复用本机已有 CLI 与登录态，本地优先，不改写全局配置。',
      primaryCta: '下载 Kona',
      secondaryCta: '在 GitHub 查看源码',
      meta: 'macOS · Windows · Linux · 本地优先',
    },
    footer: {
      links: [
        { label: '快速上手', href: `${GITHUB_REPO_URL}/blob/main/README.zh-CN.md#安装`, external: true },
        { label: 'Agent 接入', href: `${GITHUB_REPO_URL}/blob/main/docs/zh-CN/agent-setup.md`, external: true },
        { label: 'Git 工作区', href: `${GITHUB_REPO_URL}/blob/main/docs/zh-CN/git-workspace.md`, external: true },
        { label: '用量看板', href: `${GITHUB_REPO_URL}/blob/main/docs/zh-CN/usage-dashboard.md`, external: true },
        { label: 'GitHub', href: GITHUB_REPO_URL, external: true },
        { label: '版本发布', href: GITHUB_RELEASES_URL, external: true },
        { label: '问题反馈', href: `${GITHUB_REPO_URL}/issues`, external: true },
      ],
      legal: '© 2026 Kona',
      licenseNote: '本地优先的多 Agent 桌面工作台',
    },
  },

  en: {
    langAttr: 'en',
    meta: {
      title: 'Kona — Built for a great multi-agent experience.',
      description:
        'Bring your installed Claude Code, Codex, DeepSeek Harness, and Pi into one calm workbench: isolated Git worktrees, background daemon that survives closing, inline diff comments, zero-drift routing, and unified token usage.',
    },
    nav: {
      workbench: 'Workbench',
      hive: 'Parallel & Daemon',
      workflow: 'Workflow',
      agents: 'Runtimes',
      faq: 'FAQ',
      docs: 'Docs',
      download: 'Download',
      github: 'GitHub',
      paletteHint: 'Command palette',
      menuLabel: 'Menu',
      languageLabel: 'Language',
      themeTitles: {
        system: 'Theme: system',
        light: 'Theme: Warm Paper',
        dark: 'Theme: Warm Dark',
      },
    },
    palette: {
      title: 'Kona Command Palette',
      placeholder: 'Jump to a section, switch workbench view, or run an action…',
      empty: 'No matching commands',
      close: 'Close',
      groups: {
        sections: 'Sections',
        workbench: 'Workbench Views',
        actions: 'Quick Actions',
      },
      actions: {
        simulateClose: 'Try closing window with live daemon',
        cycleTheme: 'Cycle theme (System / Paper / Dark)',
        switchLang: '切换到简体中文',
        download: 'Go to Download',
        github: 'Open GitHub repository',
      },
    },
    hero: {
      titleLine1: 'Built for a great',
      titleLine2Before: '',
      titleLine2Accent: 'multi-agent experience',
      titleLine2After: '.',
      subtitle:
        'Bring your local Claude Code, Codex, DeepSeek, and Pi onto one calm desk. Run tasks side by side on isolated branches, review diffs line by line, and close the window without pausing their work.',
      primaryCta: 'Download Kona',
      secondaryCta: 'View on GitHub',
      metaItems: ['Free & Open Source', 'macOS · Windows · Linux', 'Zero global config drift'],
    },
    workbench: {
      tabs: [
        { id: 'orchestrate', label: 'Workbench', shortLabel: 'Workbench', shot: 'workbench', alt: 'Kona three-column desktop workbench' },
        { id: 'split', label: 'Split Panes', shortLabel: 'Split', shot: 'split-panes', alt: 'Kona split-pane parallel sessions' },
        { id: 'diff', label: 'Inline Diff', shortLabel: 'Diff', shot: 'diff', alt: 'Kona inline diff review and line annotations' },
        { id: 'worktrees', label: 'Overview', shortLabel: 'Overview', shot: 'overview', alt: 'Kona overview and centralized approvals' },
        { id: 'routing', label: 'Providers', shortLabel: 'Routing', shot: 'providers', alt: 'Kona zero-drift model provider routing' },
        { id: 'usage', label: 'Usage', shortLabel: 'Usage', shot: 'usage', alt: 'Kona multi-source token heatmap and cost dashboard' },
        { id: 'terminal', label: 'Terminal', shortLabel: 'Terminal', shot: 'terminal', alt: 'Kona integrated real PTY terminal' },
      ],
    },
    ecosystem: {
      title: 'Runs your real local CLIs out of the box',
      filters: [
        { id: 'all', label: 'All 20' },
        { id: 'native', label: 'Native 8' },
        { id: 'provider', label: 'Custom Routing 5' },
        { id: 'acp', label: 'ACP 12' },
      ],
      items: AGENTS_EN,
    },
    manifesto: {
      segments: [
        { text: 'Every task gets its own isolated worktree.' },
        { text: 'One local daemon owns every process and PTY,' },
        { text: 'so closing the window never stops a run.', accent: true },
        { text: 'Zero global config drift. All code stays on your machine.' },
      ],
    },
    hive: {
      title: 'One daemon. Isolated cells for every task.',
      subtitle:
        'An independent local daemon owns every child process, PTY, and worktree write-lock. Watch the 60fps spring reel or switch tabs to test approvals, close-window survival, and cross-agent handoff live.',
      modes: {
        reel: 'Motion Reel',
        worktree: 'Worktrees',
        daemon: 'Close-Window',
        handoff: 'Handoff',
      },
    },
    chapters: {
      diff: {
        title: 'Annotate diffs inline. Send them straight back.',
        sub: 'Stop pasting code blocks back into chat. Stage changes by file, hunk, or single line, drop notes right on line numbers to steer revisions, and open GitHub PRs in place.',
        alt: 'Kona diff review with single-line staging and inline feedback',
        bullets: [
          { bold: 'Stage by hunk or single line', text: 'Keep clean lines staged while returning only the rough spots for revision.' },
          { bold: 'Exact line anchors attached', text: 'Every comment includes file path and line context so agents edit the exact target.' },
          { bold: 'External edit draft guard', text: 'When a file changes on disk, Kona preserves your draft for visual comparison.' },
        ],
        demoFile: 'src/auth/refresh-queue.ts · L42',
        demoLineOld: '  if (inflight) return inflight',
        demoLineNew: '  if (inflight) return withTimeoutGuard(inflight, signal)',
        demoComment: 'Forward AbortSignal when reusing inflight so canceled callers never hang.',
        demoBtn: 'Send comment to Claude Code',
        demoDone: 'Revised from comment & diff updated',
      },
      routing: {
        title: 'Zero-drift routing and unified token spend.',
        sub: 'Import custom providers read-only from cc-switch and inject them per child process via isolated config dirs—never mutating ~/.claude or ~/.codex. Local logs aggregate into heatmaps and spend trends.',
        tabProviders: 'Model Routing',
        tabUsage: 'Usage Dashboard',
        altProviders: 'Kona zero-drift model provider routing mapped to local agents',
        altUsage: 'Kona multi-source token heatmap, daily trends, and estimated spend',
        bullets: [
          { bold: 'Per-process isolated injection', text: 'Your terminal CLIs keep their native config untouched.' },
          { bold: 'Sync Skills & MCP across agents', text: 'Inspect, compare, and sync capabilities in one calm view.' },
          { bold: 'Automatic local log aggregation', text: 'Track annual activity heatmaps, cache hits, and estimated cost.' },
        ],
      },
      terminal: {
        title: 'Real PTY terminals and a sandboxed preview pane.',
        sub: 'Adaptive PTYs survive closing and reopening the window; localhost URLs in chat or logs open inside a permission-isolated preview browser alongside the file tree and ⌘⇧F search.',
        alt: 'Kona integrated PTY terminal docked inside the workspace',
        bullets: [
          { bold: 'Daemon-hosted PTYs', text: 'Dev servers and test output stay alive across window closes.' },
          { bold: 'Isolated localhost preview', text: 'Verify UI changes in place without sharing local agent permissions.' },
          { bold: 'Multi-language & shebang editor', text: 'Highlights TypeScript, Vue, Go, SQL, TOML, Dockerfile, and extensionless scripts.' },
        ],
      },
    },
    blueprint: {
      title: 'Local-first, with clear boundaries.',
      moreLabel: 'Technical details',
      closeLabel: 'Close',
      prevLabel: 'Previous card',
      nextLabel: 'Next card',
      items: [
        {
          icon: 'config',
          eyebrow: 'Isolation',
          title: 'Never mutates global CLI configs',
          body: 'Custom providers inject through isolated directories and child-process env vars only.',
          detail: 'Each spawned agent receives its own scoped config directory and process environment—leaving ~/.claude, ~/.codex, and your shell defaults completely untouched.',
          specs: ['Per-process env injection', 'Read-only cc-switch import', 'Zero terminal drift'],
        },
        {
          icon: 'shield',
          eyebrow: 'Security',
          title: 'Sandboxed renderer & OS keychain',
          body: 'contextIsolation and sandbox stay enabled; API keys live in encrypted OS storage.',
          detail: 'All filesystem access, PTY lifecycle, and credential storage stay behind named preload bridges and the local daemon, with API keys encrypted in OS keychain storage.',
          specs: ['contextIsolation + sandbox', 'OS Keychain storage', 'No cloud relay'],
        },
        {
          icon: 'snapshot',
          eyebrow: 'Verification',
          title: 'Per-turn snapshots & sign-off',
          body: 'Records file snapshots and command evidence for human review and export.',
          detail: 'Every turn captures changed-file snapshots, command logs, and timing so you can annotate diffs inline and record explicit human sign-off before merging.',
          specs: ['Turn-level file snapshots', 'Command & test evidence', 'Exportable acceptance log'],
        },
        {
          icon: 'queue',
          eyebrow: 'Orchestration',
          title: 'Role presets & bounded queues',
          body: 'Save roles, default agents, and models as presets to drive dependent subtasks.',
          detail: 'Turn recurring workflows into reusable role presets and run dependent subtasks through a bounded concurrency queue with per-directory write locks.',
          specs: ['Reusable role presets', 'Dependency-aware queue', 'Per-directory write locks'],
        },
        {
          icon: 'sync',
          eyebrow: 'Continuity',
          title: 'Native session continuity',
          body: 'Reads native CLI histories directly so terminal sessions can continue inside Kona.',
          detail: 'No proprietary lock-in. Kona discovers native threads straight from your installed CLIs so you can resume terminal chats, hand off across agents, or drop back to CLI anytime.',
          specs: ['Direct native history', 'Zero format lock-in', 'Cross-agent handoff'],
        },
        {
          icon: 'home',
          eyebrow: 'Multi-Instance',
          title: 'Multi-instance KONA_HOME',
          body: 'Point KONA_HOME to separate directories to isolate dev and daily workbenches.',
          detail: 'Launch parallel Kona instances with independent databases, daemons, and preferences simply by setting KONA_HOME per workspace.',
          specs: ['Isolated DB & logs', 'Independent daemon PID', 'Clean dev / daily split'],
        },
      ],
    },
    faq: {
      title: 'Questions & answers',
      sub: 'Direct answers on local logins, config isolation, background runs, and security.',
      items: [
        {
          id: 'account',
          q: 'Do I need a Kona account or separate API credits?',
          a: 'No. Kona directly reuses your existing local CLI logins and subscriptions. Add custom providers anytime under Settings → Model Providers or import read-only from cc-switch.',
        },
        {
          id: 'config',
          q: 'Will Kona modify my local CLI configs?',
          a: 'Never. Custom providers use isolated directories and child-process environment variables strictly for Kona sessions. Your terminal works normally, and you can resume native terminal sessions inside Kona.',
        },
        {
          id: 'daemon',
          q: 'What happens if I close the window while an agent is working?',
          a: 'Nothing stops. Agent processes and PTY terminals live in an independent background service—reopen Kona anytime to reconnect to live output and pending approvals.',
        },
        {
          id: 'worktree',
          q: 'Can multiple sessions edit the same repository safely?',
          a: 'Each working directory allows one active session at a time to prevent overwrites. For parallel edits, enable Worktree mode or delegate subtasks—each runs in its own branch and folder.',
        },
        {
          id: 'security',
          q: 'How are secrets and local data isolated?',
          a: 'Renderer processes enforce contextIsolation and sandbox by default, API keys live in OS encrypted storage, all code stays on your machine, and KONA_HOME isolates multiple instances.',
        },
      ],
    },
    final: {
      title: 'Built for a great multi-agent experience.',
      sub: 'Reuses your local CLIs and logins—local-first, with zero global config drift.',
      primaryCta: 'Download Kona',
      secondaryCta: 'Browse source on GitHub',
      meta: 'macOS · Windows · Linux · Local-first',
    },
    footer: {
      links: [
        { label: 'Quick Start', href: `${GITHUB_REPO_URL}#installation`, external: true },
        { label: 'Agent Setup', href: `${GITHUB_REPO_URL}/blob/main/docs/agent-setup.md`, external: true },
        { label: 'Git Workspace', href: `${GITHUB_REPO_URL}/blob/main/docs/git-workspace.md`, external: true },
        { label: 'Usage Dashboard', href: `${GITHUB_REPO_URL}/blob/main/docs/usage-dashboard.md`, external: true },
        { label: 'GitHub', href: GITHUB_REPO_URL, external: true },
        { label: 'Releases', href: GITHUB_RELEASES_URL, external: true },
        { label: 'Issues', href: `${GITHUB_REPO_URL}/issues`, external: true },
      ],
      legal: '© 2026 Kona',
      licenseNote: 'Local-first multi-agent desktop workbench',
    },
  },
}
