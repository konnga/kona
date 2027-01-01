import type { DocPage } from '../lib/docs'
import type { Locale } from './content'

type Topic = DocPage['id']

// Keep the homepage labels short. Anchors always come from the Markdown headings.
const links: Record<Topic, [string, string][]> = {
  'quick-start': [
    ['安装 Kona', 'Install Kona'], ['接入第一个 Agent', 'Connect your first agent'],
    ['新建项目会话', 'Start a project session'], ['审阅第一次修改', 'Review your first change'],
  ],
  'agent-setup': [
    ['安装与可执行路径', 'Installation and paths'], ['自定义模型服务', 'Custom model providers'],
    ['登录与多账号', 'Sign-in and accounts'], ['运行限制', 'Runtime limits'],
  ],
  workspace: [
    ['会话与历史记录', 'Sessions and history'], ['会话状态栏', 'Session status bar'],
    ['文件与编辑器', 'Files and editor'], ['内置终端', 'Terminal'],
    ['端口与 Worktree', 'Ports and worktrees'], ['内置浏览器', 'Browser'],
  ],
  'git-workspace': [
    ['审阅与暂存', 'Review and staging'], ['解决合并冲突', 'Resolve merge conflicts'],
    ['分支历史与比较', 'Branch history'], ['远程与推送', 'Remotes and push'], ['GitHub PR', 'GitHub pull requests'],
  ],
  'work-overview': [
    ['工作总览', 'Work overview'], ['任务与验收', 'Tasks and review'],
    ['分派子任务', 'Delegate subtasks'], ['依赖与队列', 'Dependencies and queues'], ['角色与模板', 'Roles and templates'],
  ],
  'agent-capabilities': [
    ['来源与作用范围', 'Sources and scope'], ['发现与同步', 'Discovery and sync'], ['安全与恢复', 'Safety and recovery'],
  ],
  'usage-dashboard': [
    ['用量统计', 'Usage reports'], ['数据来源与计价', 'Data sources and pricing'], ['剩余额度与余额', 'Quotas and balances'],
  ],
  settings: [['偏好设置', 'Preferences'], ['常用快捷键', 'Keyboard shortcuts']],
  readiness: [['支持的 Agent', 'Supported agents'], ['平台与功能限制', 'Platform limits'], ['验证命令', 'Verification commands']],
}

export function docLinks(lang: Locale, pages: DocPage[]) {
  return pages.map(page => ({
    ...page,
    links: page.sections.map((section, index) => ({
      href: page.href + '#' + section.slug,
      label: links[page.id][index]?.[lang === 'zh' ? 0 : 1] ?? section.text,
    })),
  }))
}
