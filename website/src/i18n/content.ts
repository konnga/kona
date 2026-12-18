import type { BrandKey } from '../data/brands'

export type Locale = 'zh' | 'en'

export interface AgentEntry {
  id: string
  name: string
  brand: BrandKey
  tier: 'verified' | 'integrated' | 'acp'
  customProvider?: boolean
  note?: string
}

export interface FaqItem {
  q: string
  a: string
}

export interface DelegateWorker {
  id: 'codex' | 'pi' | 'deepseek'
  name: string
  brand: BrandKey
  mode: string
  branch: string
  working: string
  reply: string
  reading: string
  cmd: string
  out1: string
  out2: string
  summary: string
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
    platformNote: string
    pillars: {
      icon: 'key' | 'cpu' | 'layers'
      title: string
      body: string
    }[]
  }
  workbench: {
    tabs: {
      id: 'orchestrate' | 'diff' | 'worktrees' | 'routing' | 'usage' | 'terminal'
      label: string
      shortLabel: string
    }[]
    sidebar: {
      searchPlaceholder: string
      overview: string
      pendingBadge: string
      projects: string
      scratch: string
      daemonStatus: string
      themePresetsLabel: string
    }
    presets: {
      id: 'paper' | 'mist' | 'sage' | 'warm' | 'midnight'
      label: string
      swatch: string
    }[]
    orchestrate: {
      leftTab: string
      userPrompt: string
      workedFor: string
      agentSummary: string
      startedPrefix: string
      delegateHeader: string
      rightBanner: string
      composerPlaceholder: string
      workers: DelegateWorker[]
    }
    diff: {
      file: string
      stageHint: string
      stagedPrefix: string
      stagedSuffix: string
      commentLine: string
      commentBody: string
      sendBtn: string
      revisingBtn: string
      resetBtn: string
      appliedBadge: string
      prBtn: string
    }
    worktrees: {
      heading: string
      approveBtn: string
      runningLabel: string
      passedLabel: string
      replayBtn: string
      tasks: {
        id: string
        title: string
        branch: string
        agent: string
        brand: BrandKey
        cmd: string
        delta: string
        state: 'awaiting' | 'running' | 'done'
        badge: string
      }[]
    }
    routing: {
      modes: {
        id: 'native' | 'ccswitch' | 'custom'
        label: string
        env: string[]
        note: string
      }[]
      globalTitle: string
      globalLocked: string
      processTitle: string
      flowLabel: string
    }
    usage: {
      title: string
      dayPrefix: string
      totalTokens: string
      estCost: string
      activeDays: string
      filterAll: string
    }
    terminal: {
      termTitle: string
      browserTitle: string
      isolatedBadge: string
      previewHeading: string
      previewBtn: string
      desktopLabel: string
      mobileLabel: string
    }
  }
  daemonBand: {
    title: string
    copy: string
    closeBtn: string
    reopenBtn: string
    closedHeadline: string
    closedMeta: string
    handoffTitle: string
    handoffBtn: string
    handoffDone: string
    mainUntouched: string
    uptimePrefix: string
  }
  gallery: {
    title: string
    subtitle: string
    ui: {
      lineNote: string
      pending: string
      primary: string
      isolatedPreview: string
      draftKept: string
      readOnly: string
      processEnv: string
      skillsSynced: string
      mcpActive: string
    }
    cards: {
      id: 'diff' | 'worktree' | 'browser' | 'search' | 'routing' | 'usage'
      title: string
      body: string
    }[]
  }
  agents: {
    title: string
    filters: { id: 'all' | 'core' | 'provider' | 'acp'; label: string }[]
    tierLabels: {
      verified: string
      integrated: string
      acp: string
    }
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
    sourceLabel: string
    copyLabel: string
    copiedLabel: string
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
      placeholder: '搜索工作台标签或快速操作…',
      empty: '没有匹配的命令',
      groups: {
        workbench: '工作台视图',
        actions: '快速交互',
      },
      actions: {
        closeWindow: '演示：模拟关闭窗口，后台继续运行',
        toggleTheme: '切换页面深色 / 浅色外观',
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
        '把本机已装好的 Codex、Claude Code、DeepSeek Harness、Pi 聚进同一窗口，各自在独立 Worktree 里推进——看 Diff 直接批注返工，关窗任务也不停。',
      primaryCta: '下载 macOS 版本',
      secondaryCta: '查看 GitHub',
      platformNote: '已实测 macOS Apple Silicon (arm64) · 支持从源码构建',
      pillars: [
        {
          icon: 'key',
          title: '你的 CLI，你的订阅',
          body: '直接驱动本机已安装的真实运行时与登录，不需要注册新账号，也不改写你终端里的全局配置。',
        },
        {
          icon: 'cpu',
          title: '后台托管，关窗不中断',
          body: '独立后台服务持有真实进程与 PTY 终端。合上窗口去做别的事，重开瞬间接回输出与待处理审批。',
        },
        {
          icon: 'layers',
          title: '原生会话继续，跨 Agent 移交',
          body: '终端里聊到一半的原生会话可直接继续；随时把当前上下文与文件清单移交给另一个 Agent 接手。',
        },
      ],
    },
    workbench: {
      tabs: [
        { id: 'orchestrate', label: '并行编排', shortLabel: '编排' },
        { id: 'diff', label: 'Diff 批注', shortLabel: 'Diff' },
        { id: 'worktrees', label: 'Worktree 总览', shortLabel: 'Worktree' },
        { id: 'routing', label: '零侵入路由', shortLabel: '路由' },
        { id: 'usage', label: '用量看板', shortLabel: '用量' },
        { id: 'terminal', label: '终端与浏览器', shortLabel: '终端' },
      ],
      sidebar: {
        searchPlaceholder: '搜索文件或会话…',
        overview: '工作总览',
        pendingBadge: '1 待批',
        projects: '项目与 Worktree',
        scratch: '不在项目中工作',
        daemonStatus: '后台服务运行中',
        themePresetsLabel: '工作台主题',
      },
      presets: [
        { id: 'paper', label: '暖纸', swatch: '#f6f2ea' },
        { id: 'mist', label: '清雾蓝', swatch: '#dce8f8' },
        { id: 'sage', label: '护眼微绿', swatch: '#dcece1' },
        { id: 'warm', label: '暖碳', swatch: '#221e1a' },
        { id: 'midnight', label: '暗夜蓝', swatch: '#131f38' },
      ],
      orchestrate: {
        leftTab: '排查认证刷新竞态',
        userPrompt: '排查并发刷新 token 时的覆盖竞态，把隔离修复派给子 Agent，顺便检查 worktree 清理边界。',
        workedFor: '思考与检索 4s',
        agentSummary: '已定位并发 refresh 覆盖路径。点击下方 @ 委派列表可实时切换右侧分屏子任务，这边继续收紧 cleanupWorktree。',
        startedPrefix: '已派发子任务 ',
        delegateHeader: '@ 委派子 Agent（点击切换右侧分屏）',
        rightBanner: '由主会话 Claude Code 派发',
        composerPlaceholder: '输入指令，@ 引用文件、片段、历史会话或委派子 Agent…',
        workers: [
          {
            id: 'codex',
            name: 'Codex',
            brand: 'codex',
            mode: 'worktree',
            branch: 'worktree/auth-race',
            working: '执行中 9s',
            reply: '已在独立副本中复现竞态，正在为 RefreshQueue 添加互斥锁并补并发单测。',
            reading: '正在写入 src/auth/refresh-queue.ts',
            cmd: 'pnpm test tests/auth-refresh.test.ts',
            out1: '✓ prevents concurrent refresh overwrite (14ms)',
            out2: '✓ releases lock on provider timeout (9ms)',
            summary: '2 passing · main untouched',
          },
          {
            id: 'pi',
            name: 'Pi',
            brand: 'pi',
            mode: 'worktree',
            branch: 'worktree/usage-heatmap',
            working: '执行中 6s',
            reply: '已扫描本地 Codex 与 Claude JSONL 日志，增量缓存索引已建好，正在补热力图聚合测试。',
            reading: '正在写入 src/service/usage-aggregator.ts',
            cmd: 'pnpm test tests/usage-heatmap.test.ts',
            out1: '✓ aggregates multi-source daily buckets (11ms)',
            out2: '✓ skips unchanged log offsets via cache (4ms)',
            summary: '2 passing · main untouched',
          },
          {
            id: 'deepseek',
            name: 'DeepSeek Harness',
            brand: 'deepseek',
            mode: 'readonly',
            branch: 'readonly/git-audit',
            working: '只读审查完成 5s',
            reply: '已检查单行暂存与空分支回收逻辑，标出 2 处路径边界并已将建议汇总至评审面板。',
            reading: '只读检视 src/service/worktree.ts',
            cmd: 'kona audit --readonly src/service/worktree.ts',
            out1: '✓ verified managedByKona prefix guard',
            out2: '✓ 0 working tree files mutated',
            summary: 'readonly · 2 findings attached',
          },
        ],
      },
      diff: {
        file: 'src/service/worktree.ts',
        stageHint: '点击变更行可切换单行暂存',
        stagedPrefix: '已暂存 ',
        stagedSuffix: ' 行',
        commentLine: '第 42 行批注',
        commentBody: '只清理 Kona 派生的临时 worktree，同时校验 .kona/worktrees 路径前缀，避免误删手动目录。',
        sendBtn: '发回 Claude Code 修订',
        revisingBtn: 'Claude Code 正在修订…',
        resetBtn: '重置演示',
        appliedBadge: 'Claude Code 已按批注修订',
        prBtn: '创建 GitHub PR',
      },
      worktrees: {
        heading: '总览 · 并发 Worktree 与待批事项',
        approveBtn: '批准执行',
        runningLabel: '执行中…',
        passedLabel: '已通过',
        replayBtn: '重播演示',
        tasks: [
          {
            id: 't1',
            title: '修复 Token 刷新竞态并补并发回归测试',
            branch: 'worktree/auth-race',
            agent: 'Codex',
            brand: 'codex',
            cmd: 'pnpm test tests/auth-refresh.test.ts',
            delta: '+86 -12',
            state: 'awaiting',
            badge: '待审批',
          },
          {
            id: 't2',
            title: '聚合本机多来源日志生成 Token 热力图',
            branch: 'worktree/usage-heatmap',
            agent: 'Pi',
            brand: 'pi',
            cmd: '索引本地 JSONL 增量缓存…',
            delta: '+54 -8',
            state: 'running',
            badge: '运行中',
          },
          {
            id: 't3',
            title: '审查 Git 面板单行暂存边界与冲突提示',
            branch: 'readonly/git-audit',
            agent: 'DeepSeek Harness',
            brand: 'deepseek',
            cmd: '已输出 4 条审阅建议 · 0 文件改动',
            delta: '只读',
            state: 'done',
            badge: '待验收',
          },
        ],
      },
      routing: {
        modes: [
          {
            id: 'native',
            label: '本机原生登录',
            env: ['# 直接复用本机已登录订阅', 'KONA_ROUTE=native', 'GLOBAL_DOTFILES=untouched'],
            note: '零配置直连本机已有登录',
          },
          {
            id: 'ccswitch',
            label: 'cc-switch 只读导入',
            env: ['# 仅对子进程注入，绝不落盘改写全局配置', 'ANTHROPIC_BASE_URL=https://relay.internal/v1', 'KONA_PROVIDER_SOURCE=cc-switch (read-only)'],
            note: '隔离目录注入 · 终端照常用原生',
          },
          {
            id: 'custom',
            label: '自定义供应商',
            env: ['# 从系统钥匙串读取密钥，退出即释放', 'OPENAI_BASE_URL=https://api.deepseek.com/v1', 'KONA_KEYCHAIN_SECRET=••••••••'],
            note: '按会话独立切换模型与端点',
          },
        ],
        globalTitle: '本机全局配置',
        globalLocked: '只读 · 绝不改写',
        processTitle: 'Kona 子进程隔离环境',
        flowLabel: '进程级单向注入',
      },
      usage: {
        title: '多来源 Token 用量',
        dayPrefix: '第',
        totalTokens: '64.1M',
        estCost: '$48.60',
        activeDays: '26 天',
        filterAll: '全部来源',
      },
      terminal: {
        termTitle: 'PTY 终端 · worktree/auth-race',
        browserTitle: '内置预览浏览器',
        isolatedBadge: '权限隔离 · localhost',
        previewHeading: 'Kona Preview · 本地开发服务',
        previewBtn: '热更新已连接',
        desktopLabel: '桌面视口',
        mobileLabel: '窄屏视口',
      },
    },
    daemonBand: {
      title: '窗口关了，活没停。换个 Agent，上下文不断。',
      copy: 'Kona 用独立后台服务托管所有真实进程。随时关掉窗口腾出屏幕，或把 Claude Code 排查到一半的现场一键移交给 Codex 接着干。',
      closeBtn: '模拟关闭窗口',
      reopenBtn: '重新打开窗口，接回现场',
      closedHeadline: '窗口已关闭 · 后台服务持续托管中',
      closedMeta: 'Codex @ worktree/auth-race · PTY 保持连接',
      handoffTitle: '跨 Agent 移交现场',
      handoffBtn: '移交给 Codex →',
      handoffDone: '✓ 已携带摘要与变更文件移交至 Codex',
      mainUntouched: 'main @ a3f91c 保持干净',
      uptimePrefix: '后台运行',
    },
    gallery: {
      title: '为多 Agent 打造，从头到尾。',
      subtitle: '传统 IDE 是为你一个人设计的；Kona 是为你和并行干活的多个 Agent 一起设计的。',
      ui: {
        lineNote: '第 42 行 → 发回修订',
        pending: '1 待批',
        primary: '主分支',
        isolatedPreview: '隔离预览',
        draftKept: '草稿已保留',
        readOnly: '只读锁定',
        processEnv: '子进程注入',
        skillsSynced: 'Skills · 14 已同步',
        mcpActive: 'MCP · 6 已启用',
      },
      cards: [
        {
          id: 'diff',
          title: 'Diff 上批注，直接发回改',
          body: '按块或单行精细暂存，点行号写意见一键发回当前会话修订，直接发起 GitHub PR。',
        },
        {
          id: 'worktree',
          title: '独立 Worktree 并发不打架',
          body: '从固定提交派生隔离副本，配合角色模板与依赖队列，所有审批汇总在侧栏总览。',
        },
        {
          id: 'browser',
          title: '真实 PTY 终端与隔离预览',
          body: '终端尺寸自适应且重连不断；消息里的 localhost 链接在权限隔离的内置浏览器打开。',
        },
        {
          id: 'search',
          title: '全项目搜索与外部冲突保护',
          body: '内置目录树、⌘⇧F 树形/列表搜索与多语言高亮；外部改写文件时自动保留草稿对比。',
        },
        {
          id: 'routing',
          title: '零侵入模型路由与能力同步',
          body: '支持 cc-switch 只读导入，仅在进程启动时隔离注入；统一对比并跨 Agent 同步 Skills 与 MCP。',
        },
        {
          id: 'usage',
          title: '多来源 Token 热力图与账单',
          body: '自动聚合本机各 Agent 日志，一张图看清趋势、热力分布、模型占比与预估费用。',
        },
      ],
    },
    agents: {
      title: '直接驱动你装好的真实运行时',
      filters: [
        { id: 'all', label: '全部' },
        { id: 'core', label: '核心运行时' },
        { id: 'provider', label: '自定义供应商' },
        { id: 'acp', label: 'ACP 扩展' },
      ],
      tierLabels: {
        verified: '已实测',
        integrated: 'CLI 接入',
        acp: 'ACP',
      },
      items: [
        { id: 'codex', name: 'Codex CLI', brand: 'codex', tier: 'verified', customProvider: true, note: '原生恢复、审批、自定义供应商与跨 Agent 交接' },
        { id: 'claude', name: 'Claude Code', brand: 'claude', tier: 'integrated', customProvider: true, note: '原生模型目录、会话继续与隔离供应商注入' },
        { id: 'pi', name: 'Pi 1.7+', brand: 'pi', tier: 'verified', customProvider: true, note: '真实进程、写入审批扩展与自定义供应商' },
        { id: 'deepseek', name: 'DeepSeek Harness', brand: 'deepseek', tier: 'integrated', customProvider: true, note: '原生历史留存与自定义模型路由' },
        { id: 'antigravity', name: 'Antigravity', brand: 'antigravity', tier: 'verified', note: '原生历史读取与跨 Agent 交接' },
        { id: 'workbuddy', name: 'WorkBuddy', brand: 'workbuddy', tier: 'integrated', customProvider: true, note: 'WorkBuddy / WorkBuddy AI 运行时与配置管理' },
        { id: 'zcode', name: 'ZCode', brand: 'zcode', tier: 'integrated', note: '原生历史读取与真实 Runtime 驱动' },
        { id: 'doubao', name: '豆包', brand: 'doubao', tier: 'integrated', note: '开放平台接口与会话协议接入' },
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
          q: '支持哪些平台？密钥和本地数据如何隔离？',
          a: '桌面端基于 Electron 构建，当前安装包主要在 macOS Apple Silicon 实测。渲染进程开启 contextIsolation 与 sandbox，密钥走系统加密存储，支持通过 KONA_HOME 隔离多实例运行。',
        },
      ],
    },
    download: {
      title: '把你的本机 Agents 收进一个窗口',
      subtitle: '复用你已装好的 CLI 与订阅，不锁专有格式，不改本机配置。',
      macosBtn: '下载 macOS 版本',
      githubBtn: '查看 GitHub',
      platformNote: 'macOS Apple Silicon (arm64) · GitHub Releases',
      sourceLabel: '克隆仓库',
      copyLabel: '复制',
      copiedLabel: '已复制',
    },
    footer: {
      tagline: '让你的本机 Coding Agents 在同一个工作台里协同干活。',
      columns: [
        {
          title: '产品',
          links: [
            { label: '下载 Releases', href: GITHUB_RELEASES_URL, external: true },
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
            { label: 'GitHub 仓库', href: GITHUB_REPO_URL, external: true },
            { label: 'Issues 反馈', href: `${GITHUB_REPO_URL}/issues`, external: true },
            { label: 'Releases 日志', href: GITHUB_RELEASES_URL, external: true },
          ],
        },
      ],
      bottom: 'Kona Desktop Workbench · 复用本机真实 CLI，不改全局配置',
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
      placeholder: 'Jump to workbench tab or run an action…',
      empty: 'No matching commands',
      groups: {
        workbench: 'Workbench Views',
        actions: 'Quick Actions',
      },
      actions: {
        closeWindow: 'Demo: Simulate closing window (daemon stays alive)',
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
        'Drive your installed Codex, Claude Code, DeepSeek Harness, and Pi side by side, each in its own worktree. Annotate diffs inline to steer revisions—and close the window without stopping a run.',
      primaryCta: 'Download for Mac',
      secondaryCta: 'View on GitHub',
      platformNote: 'Verified on macOS Apple Silicon (arm64) · Build from source',
      pillars: [
        {
          icon: 'key',
          title: 'Your CLIs, your logins',
          body: 'Runs the real CLIs and subscriptions already on your machine—no new account, and zero mutations to your dotfiles.',
        },
        {
          icon: 'cpu',
          title: 'Outlives the window',
          body: 'An independent background service hosts live processes and PTYs. Close Kona anytime and reconnect straight to streams and approvals.',
        },
        {
          icon: 'layers',
          title: 'Native resume & cross-agent handoff',
          body: 'Pick up native terminal sessions mid-flight, or hand context and changed files cleanly from one agent to another.',
        },
      ],
    },
    workbench: {
      tabs: [
        { id: 'orchestrate', label: 'Orchestrate', shortLabel: 'Orchestrate' },
        { id: 'diff', label: 'Inline Diff', shortLabel: 'Diff' },
        { id: 'worktrees', label: 'Worktrees', shortLabel: 'Worktrees' },
        { id: 'routing', label: 'Zero-Drift Routing', shortLabel: 'Routing' },
        { id: 'usage', label: 'Usage', shortLabel: 'Usage' },
        { id: 'terminal', label: 'Terminal & Browser', shortLabel: 'Terminal' },
      ],
      sidebar: {
        searchPlaceholder: 'Search files or sessions…',
        overview: 'Overview',
        pendingBadge: '1 pending',
        projects: 'Projects & Worktrees',
        scratch: 'Scratch workspace',
        daemonStatus: 'Background service active',
        themePresetsLabel: 'Theme',
      },
      presets: [
        { id: 'paper', label: 'Warm Paper', swatch: '#f6f2ea' },
        { id: 'mist', label: 'Mist Blue', swatch: '#dce8f8' },
        { id: 'sage', label: 'Calm Sage', swatch: '#dcece1' },
        { id: 'warm', label: 'Warm Dark', swatch: '#221e1a' },
        { id: 'midnight', label: 'Midnight', swatch: '#131f38' },
      ],
      orchestrate: {
        leftTab: 'Fix token refresh race',
        userPrompt: 'Trace the concurrent token refresh race, delegate the isolated fix to a sub-agent, and tighten worktree cleanup.',
        workedFor: 'Worked for 4s',
        agentSummary: 'Located the concurrent overwrite path. Click any agent in the @ delegate popover below to switch the live split worker pane.',
        startedPrefix: 'Started worker ',
        delegateHeader: '@ Delegate Sub-agent (click to switch pane)',
        rightBanner: 'Dispatched by coordinator Claude Code',
        composerPlaceholder: 'Ask anything, @ to mention files, snippets, sessions, or delegate…',
        workers: [
          {
            id: 'codex',
            name: 'Codex',
            brand: 'codex',
            mode: 'worktree',
            branch: 'worktree/auth-race',
            working: 'Working for 9s',
            reply: 'Reproduced the race in the isolated checkout. Guarding RefreshQueue with a mutex and adding concurrent tests.',
            reading: 'Writing src/auth/refresh-queue.ts',
            cmd: 'pnpm test tests/auth-refresh.test.ts',
            out1: '✓ prevents concurrent refresh overwrite (14ms)',
            out2: '✓ releases lock on provider timeout (9ms)',
            summary: '2 passing · main untouched',
          },
          {
            id: 'pi',
            name: 'Pi',
            brand: 'pi',
            mode: 'worktree',
            branch: 'worktree/usage-heatmap',
            working: 'Working for 6s',
            reply: 'Indexed local Codex & Claude JSONL logs with incremental cache; adding daily bucket aggregation tests.',
            reading: 'Writing src/service/usage-aggregator.ts',
            cmd: 'pnpm test tests/usage-heatmap.test.ts',
            out1: '✓ aggregates multi-source daily buckets (11ms)',
            out2: '✓ skips unchanged log offsets via cache (4ms)',
            summary: '2 passing · main untouched',
          },
          {
            id: 'deepseek',
            name: 'DeepSeek Harness',
            brand: 'deepseek',
            mode: 'readonly',
            branch: 'readonly/git-audit',
            working: 'Read-only audit done · 5s',
            reply: 'Checked line-level staging and empty branch cleanup; attached 2 path-guard suggestions without touching files.',
            reading: 'Inspecting src/service/worktree.ts',
            cmd: 'kona audit --readonly src/service/worktree.ts',
            out1: '✓ verified managedByKona prefix guard',
            out2: '✓ 0 working tree files mutated',
            summary: 'readonly · 2 findings attached',
          },
        ],
      },
      diff: {
        file: 'src/service/worktree.ts',
        stageHint: 'Click changed lines to toggle single-line staging',
        stagedPrefix: '',
        stagedSuffix: ' lines staged',
        commentLine: 'Note on line 42',
        commentBody: 'Only prune temporary worktrees spawned by Kona, and check the .kona/worktrees prefix so manual directories stay untouched.',
        sendBtn: 'Send back to Claude Code',
        revisingBtn: 'Claude Code is revising…',
        resetBtn: 'Reset demo',
        appliedBadge: 'Revised by Claude Code',
        prBtn: 'Open GitHub PR',
      },
      worktrees: {
        heading: 'Overview · Parallel Worktrees & Approvals',
        approveBtn: 'Approve run',
        runningLabel: 'Running…',
        passedLabel: 'Passed',
        replayBtn: 'Replay',
        tasks: [
          {
            id: 't1',
            title: 'Fix token refresh race & add concurrent tests',
            branch: 'worktree/auth-race',
            agent: 'Codex',
            brand: 'codex',
            cmd: 'pnpm test tests/auth-refresh.test.ts',
            delta: '+86 -12',
            state: 'awaiting',
            badge: 'Approval',
          },
          {
            id: 't2',
            title: 'Aggregate local logs into token heatmap',
            branch: 'worktree/usage-heatmap',
            agent: 'Pi',
            brand: 'pi',
            cmd: 'Indexing incremental JSONL cache…',
            delta: '+54 -8',
            state: 'running',
            badge: 'Running',
          },
          {
            id: 't3',
            title: 'Audit line-level git staging & conflict edges',
            branch: 'readonly/git-audit',
            agent: 'DeepSeek Harness',
            brand: 'deepseek',
            cmd: '4 review findings · 0 files modified',
            delta: 'Read-only',
            state: 'done',
            badge: 'Ready',
          },
        ],
      },
      routing: {
        modes: [
          {
            id: 'native',
            label: 'Native CLI Login',
            env: ['# Reuses your local CLI login directly', 'KONA_ROUTE=native', 'GLOBAL_DOTFILES=untouched'],
            note: 'Direct subscription · zero extra config',
          },
          {
            id: 'ccswitch',
            label: 'cc-switch Import',
            env: ['# Injected per child process only—dotfiles stay intact', 'ANTHROPIC_BASE_URL=https://relay.internal/v1', 'KONA_PROVIDER_SOURCE=cc-switch (read-only)'],
            note: 'Isolated config dir · terminal untouched',
          },
          {
            id: 'custom',
            label: 'Custom Provider',
            env: ['# Loaded from OS keychain, cleared on exit', 'OPENAI_BASE_URL=https://api.deepseek.com/v1', 'KONA_KEYCHAIN_SECRET=••••••••'],
            note: 'Switch endpoint & model per session',
          },
        ],
        globalTitle: 'Global CLI dotfiles',
        globalLocked: 'Read-only · untouched',
        processTitle: 'Kona child process env',
        flowLabel: 'Per-process isolation',
      },
      usage: {
        title: 'Multi-source token usage',
        dayPrefix: 'Day',
        totalTokens: '64.1M',
        estCost: '$48.60',
        activeDays: '26d',
        filterAll: 'All sources',
      },
      terminal: {
        termTitle: 'PTY Terminal · worktree/auth-race',
        browserTitle: 'Preview Browser',
        isolatedBadge: 'Isolated · localhost',
        previewHeading: 'Kona Preview · Local Dev Server',
        previewBtn: 'HMR Connected',
        desktopLabel: 'Desktop',
        mobileLabel: 'Mobile',
      },
    },
    daemonBand: {
      title: 'Close the window. Runs keep going. Switch agents without losing state.',
      copy: 'An independent background service hosts every process and terminal. Close Kona to clear your screen, or hand off an active Claude Code investigation straight to Codex with full context.',
      closeBtn: 'Close window',
      reopenBtn: 'Reopen & reconnect live',
      closedHeadline: 'Window closed · background daemon active',
      closedMeta: 'Codex @ worktree/auth-race · PTY attached',
      handoffTitle: 'Cross-agent handoff',
      handoffBtn: 'Hand off to Codex →',
      handoffDone: '✓ Summary & file list handed off to Codex',
      mainUntouched: 'main @ a3f91c stays clean',
      uptimePrefix: 'Daemon live',
    },
    gallery: {
      title: 'Agent-first, end to end.',
      subtitle: 'Traditional IDEs were built for one person typing. Kona is built for you and your parallel agents together.',
      ui: {
        lineNote: 'Line 42 → Send back',
        pending: '1 pending',
        primary: 'primary',
        isolatedPreview: 'Isolated Preview',
        draftKept: 'Draft kept',
        readOnly: 'Read-only',
        processEnv: 'Process env',
        skillsSynced: 'Skills · 14 synced',
        mcpActive: 'MCP · 6 active',
      },
      cards: [
        {
          id: 'diff',
          title: 'Annotate diffs, steer the agent',
          body: 'Stage by hunk or single line, drop review notes directly on code lines to send back, and ship GitHub PRs.',
        },
        {
          id: 'worktree',
          title: 'Isolated worktrees, zero collisions',
          body: 'Branch parallel subtasks from a pinned commit with role presets and queues—every approval lands in Overview.',
        },
        {
          id: 'browser',
          title: 'Real PTY & isolated preview browser',
          body: 'Adaptive terminals reconnect across closes; localhost URLs open in a permission-isolated built-in browser.',
        },
        {
          id: 'search',
          title: 'Project search & conflict-safe editor',
          body: 'Built-in file tree, ⌘⇧F tree/list search, multi-language highlighting, and draft diffing on external edits.',
        },
        {
          id: 'routing',
          title: 'Zero-drift routing & Skills sync',
          body: 'Read-only cc-switch imports injected per child process, plus unified Skills & MCP syncing across agents.',
        },
        {
          id: 'usage',
          title: 'Unified token heatmap & spend',
          body: 'Aggregates local logs from every agent into daily heatmaps, model shares, and estimated cost.',
        },
      ],
    },
    agents: {
      title: 'Runs your real local CLIs',
      filters: [
        { id: 'all', label: 'All' },
        { id: 'core', label: 'Core Runtimes' },
        { id: 'provider', label: 'Custom Providers' },
        { id: 'acp', label: 'ACP' },
      ],
      tierLabels: {
        verified: 'Verified',
        integrated: 'CLI Ready',
        acp: 'ACP',
      },
      items: [
        { id: 'codex', name: 'Codex CLI', brand: 'codex', tier: 'verified', customProvider: true, note: 'Native resume, approvals, custom providers & handoff' },
        { id: 'claude', name: 'Claude Code', brand: 'claude', tier: 'integrated', customProvider: true, note: 'Native model catalog, resume & isolated provider routing' },
        { id: 'pi', name: 'Pi 1.7+', brand: 'pi', tier: 'verified', customProvider: true, note: 'Live process runtime, write approvals & custom providers' },
        { id: 'deepseek', name: 'DeepSeek Harness', brand: 'deepseek', tier: 'integrated', customProvider: true, note: 'Native history retention & custom model routing' },
        { id: 'antigravity', name: 'Antigravity', brand: 'antigravity', tier: 'verified', note: 'Native history reading & cross-agent handoff' },
        { id: 'workbuddy', name: 'WorkBuddy', brand: 'workbuddy', tier: 'integrated', customProvider: true, note: 'WorkBuddy / WorkBuddy AI runtime & profiles' },
        { id: 'zcode', name: 'ZCode', brand: 'zcode', tier: 'integrated', note: 'Native history reading & real runtime driver' },
        { id: 'doubao', name: 'Doubao', brand: 'doubao', tier: 'integrated', note: 'Open-platform API & session protocol ready' },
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
          q: 'Which platforms and security boundaries are supported?',
          a: 'Electron desktop app currently verified for macOS Apple Silicon packaging. Renderer enforces contextIsolation and sandbox, secrets use OS encrypted storage, and KONA_HOME isolates instances.',
        },
      ],
    },
    download: {
      title: 'Ready to bring your agents together?',
      subtitle: 'Runs your local CLIs and logins—no proprietary lock-in, zero config drift.',
      macosBtn: 'Download for Mac',
      githubBtn: 'View on GitHub',
      platformNote: 'macOS Apple Silicon (arm64) · GitHub Releases',
      sourceLabel: 'Clone repo',
      copyLabel: 'Copy',
      copiedLabel: 'Copied',
    },
    footer: {
      tagline: 'One calm desktop workbench for all your local Coding Agents.',
      columns: [
        {
          title: 'Product',
          links: [
            { label: 'Download Releases', href: GITHUB_RELEASES_URL, external: true },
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
            { label: 'Releases', href: GITHUB_RELEASES_URL, external: true },
          ],
        },
      ],
      bottom: 'Kona Desktop Workbench · Local CLIs, zero config drift',
    },
  },
}
