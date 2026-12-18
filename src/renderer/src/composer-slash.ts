import { t, liveI18n } from './i18n'
import { ref } from 'vue'

export type ComposerSlashCommandId =
  | 'new'
  | 'plan'
  | 'default'
  | 'auto'
  | 'full-access'
  | 'review'
  | 'compact'
  | 'diff'
  | 'worktree'
  | 'skills'
  | 'providers'
  | 'delegate'

export interface ComposerSlashCommand {
  id: ComposerSlashCommandId
  name: string
  label: string
  description: string
  keywords: readonly string[]
  requiresSession?: boolean
  newSessionOnly?: boolean
}

export interface ComposerSlashSkill {
  id: string
  name: string
  description: string
  scope: 'project' | 'global'
}

export const BUILTIN_SLASH_COMMANDS: readonly ComposerSlashCommand[] = liveI18n(() => ([
  { id: 'plan', name: 'plan', label: t('规划模式'), description: t('切换为只读规划模式（不修改文件、不执行写入命令）'), keywords: ['plan', 'readonly', '规划', '只读', '方案'] },
  { id: 'default', name: 'default', label: t('默认审批'), description: t('切换为默认审批模式（写入与命令执行前逐项确认）'), keywords: ['default', 'ask', '默认', '审批'] },
  { id: 'auto', name: 'auto', label: t('自动批准'), description: t('切换为沙箱内自动批准模式（保留只读参考目录保护）'), keywords: ['auto', '自动', '放行'] },
  { id: 'full-access', name: 'full-access', label: t('完全访问'), description: t('解除沙箱限制并免审批直接执行'), keywords: ['full', 'full-access', 'bypass', 'yolo', 'danger', '完全访问', '无沙箱'] },
  { id: 'review', name: 'review', label: t('审查当前改动'), description: t('填入代码审查提示，检查当前工作区改动'), keywords: ['review', 'diff', '审查', '代码'] },
  { id: 'compact', name: 'compact', label: t('压缩整理上下文'), description: t('请 Agent 汇总当前进展与关键决策，精简后续上下文'), keywords: ['compact', 'summarize', '压缩', '总结'], requiresSession: true },
  { id: 'diff', name: 'diff', label: t('查看工作区变更'), description: t('打开右侧工作区 Git 变更面板'), keywords: ['diff', 'git', '变更', '改动'], requiresSession: true },
  { id: 'worktree', name: 'worktree', label: t('切换独立工作副本'), description: t('开启或关闭新会话的 Git Worktree 隔离副本'), keywords: ['worktree', 'isolated', '副本', '分支'], newSessionOnly: true },
  { id: 'delegate', name: 'delegate', label: t('派发子 Agent'), description: t('打开子 Agent 委派面板'), keywords: ['delegate', 'subagent', '委派', '子任务'], requiresSession: true },
  { id: 'new', name: 'new', label: t('新建会话'), description: t('开启一条全新对话'), keywords: ['new', 'clear', '新建', '清空'] },
  { id: 'skills', name: 'skills', label: t('Skills 与 MCP'), description: t('打开 Skills 与 MCP 能力管理'), keywords: ['skills', 'mcp', '能力', '技能'] },
  { id: 'providers', name: 'providers', label: t('模型供应商'), description: t('打开自定义模型供应商配置'), keywords: ['providers', 'model', 'api', '供应商', '模型'] },
]))

export function matchSlashDraft(draft: string): string | null {
  const match = /^\/([^\s/]{0,60})$/.exec(draft)
  return match ? (match[1] ?? '') : null
}

export function filterSlashCommands(
  query: string,
  options: { hasSession: boolean; canDelegate: boolean },
): ComposerSlashCommand[] {
  const q = query.trim().toLowerCase()
  return BUILTIN_SLASH_COMMANDS.filter(cmd => {
    if (cmd.requiresSession && !options.hasSession) return false
    if (cmd.newSessionOnly && options.hasSession) return false
    if (cmd.id === 'delegate' && !options.canDelegate) return false
    if (!q) return true
    return cmd.name.includes(q)
      || cmd.label.toLowerCase().includes(q)
      || cmd.description.toLowerCase().includes(q)
      || cmd.keywords.some(k => k.toLowerCase().includes(q))
  })
}

export function filterSlashSkills(query: string, skills: readonly ComposerSlashSkill[]): ComposerSlashSkill[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...skills].slice(0, 12)
  return skills
    .filter(skill =>
      skill.name.toLowerCase().includes(q)
      || skill.description.toLowerCase().includes(q),
    )
    .slice(0, 12)
}

export function extractPromptHistory(messages: readonly { kind: string; text: string }[]): string[] {
  const result: string[] = []
  for (const item of messages) {
    if (item.kind !== 'user') continue
    const text = item.text.trim()
    if (!text) continue
    if (result[result.length - 1] !== text) result.push(text)
  }
  return result
}

export function createPromptHistoryNavigator() {
  const cursor = ref<number | null>(null)
  const savedDraft = ref('')

  function reset() {
    cursor.value = null
    savedDraft.value = ''
  }

  function step(
    direction: 'up' | 'down',
    history: readonly string[],
    currentDraft: string,
  ): string | null {
    if (!history.length) return null
    if (direction === 'up') {
      if (cursor.value === null) {
        savedDraft.value = currentDraft
        cursor.value = history.length - 1
      } else if (cursor.value > 0) {
        cursor.value -= 1
      } else {
        return null
      }
      return history[cursor.value] ?? null
    }
    if (cursor.value === null) return null
    if (cursor.value < history.length - 1) {
      cursor.value += 1
      return history[cursor.value] ?? null
    }
    const restored = savedDraft.value
    reset()
    return restored
  }

  return { cursor, reset, step }
}
