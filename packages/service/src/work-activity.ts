import { t } from '@kona/shared/i18n'
import type { ChatItem } from '@kona/shared/protocol'
import type { WorkActivity } from '@kona/shared/work-overview'
import type { RunEvidence } from '@kona/shared/run-results'
import { fileToolTarget } from './agents/approval-target'

/** Display only a short event summary, never tool output, arguments or private answers. */
export function activityText(value: string): string {
  return value.slice(0, 4000)
    .replace(/(?:Bearer\s+)[\w.+\/-]+/gi, 'Bearer …')
    .replace(/((?:api[_-]?key|access[_-]?token|password|secret|authorization)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1…')
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1…@')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
}

function toolLabel(item: ChatItem, cwd: string): string {
  let target = '', command = ''
  // Only known input contracts are inspected. Arbitrary output is not a source of activity.
  if (['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash'].includes(item.title) && item.text.length <= 65536) {
    try {
      const input: unknown = JSON.parse(item.text)
      target = fileToolTarget(item.title, input, cwd).approvalTarget ?? ''
      if (item.title === 'Bash' && input && typeof input === 'object' && 'command' in input && typeof input.command === 'string') command = input.command
    } catch { /* Partial streamed input: show the actual tool name until complete. */ }
  }
  const label = activityText(command || [item.title || t('工具调用'), target].filter(Boolean).join(' · '))
  return t('正在执行 · {0}', { 0: label })
}

/** Lives only with a run; completed tools and resolved requests cannot become current again. */
export class RunActivity {
  private tools = new Map<string, WorkActivity>()
  private requests = new Map<string, WorkActivity>()
  private retry: WorkActivity | null = null
  private response: WorkActivity | null = null
  private privateInteraction = false
  constructor(private sessionId: string, private runId: string, private cwd: string) {}

  private summary(kind: WorkActivity['kind'], label: string, item?: ChatItem): WorkActivity {
    return { sessionId: this.sessionId, runId: this.runId, kind, label, ...(item ? { itemId: item.id } : {}) }
  }

  item(key: string, item: ChatItem & { approvalTarget?: string }): void {
    if (item.runId !== this.runId || item.sessionId !== this.sessionId) return
    if (item.questions?.some(question => question.secret)) this.privateInteraction = true
    if (item.kind === 'approval' || item.kind === 'question') {
      if (item.nonBlocking) { this.requests.delete(key); return }
      if (item.state !== 'pending' || !item.requestId) { this.requests.delete(key); return }
      const label = item.kind === 'question'
        ? this.privateInteraction ? t('等待私密回答') : activityText(item.questions?.[0]?.text || item.title || t('等待回答'))
        : activityText([item.title || t('等待确认'), item.approvalTarget].filter(Boolean).join(' · '))
      this.requests.set(key, { ...this.summary('request', label, item), requestId: item.requestId })
      return
    }
    if (item.kind === 'tool') {
      this.retry = null
      this.tools.delete(key)
      if (item.state === 'running') this.tools.set(key, this.summary('tool', toolLabel(item, this.cwd), item))
    } else if (item.kind === 'assistant' || item.kind === 'thinking') {
      this.retry = null
      this.response = item.kind === 'assistant' && item.state === 'running' ? this.summary('response', t('正在生成回复'), item) : null
    } else if (item.kind === 'notice' && key === 'api-retry') {
      // This key is emitted by the Claude adapter from a structured api_retry event.
      this.retry = this.summary('retry', activityText(`${item.title} · ${item.text}`), item)
    }
  }

  evidence(key: string, evidence: Pick<RunEvidence, 'kind' | 'paths' | 'state'>): void {
    const activity = this.tools.get(key)
    if (!activity) return
    if (evidence.state !== 'running') { this.tools.delete(key); return }
    if (evidence.kind === 'file' && evidence.paths.length) {
      activity.label = t('正在修改文件 · {0}', { 0: activityText(evidence.paths.slice(0, 3).join('、')) })
    }
  }

  current(): WorkActivity | null {
    const activity = this.requests.values().next().value ?? this.retry ?? [...this.tools.values()].at(-1) ?? this.response
    if (!activity) return null
    // A private answer may appear in later tool input. Keep the overview generic for this run.
    if (this.privateInteraction) return { ...activity, label: activity.kind === 'request' ? t('等待确认或私密回答') : t('正在处理当前请求') }
    return { ...activity }
  }

  failure(message: string): WorkActivity {
    return this.summary('failure', this.privateInteraction ? t('运行失败，请查看原会话') : activityText(message) || t('运行失败，请查看原会话'))
  }
}
