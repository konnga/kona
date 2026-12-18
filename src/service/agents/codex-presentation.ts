import { t } from '../../shared/i18n'
import type { ChatItem } from '../../shared/protocol'
import type { ConversationLink } from '../../shared/conversation-details'
import { record, textOf } from './json-process'
import { codexImages } from './codex-images'
import { codexToolDetails, toolItemState } from './tool-presentation'
import { codexAsyncQuestions, codexQuestionReplies } from './codex-async-questions'

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
const printed = (value: unknown) => value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2)
const rawDetails = (value: unknown) => { const text = JSON.stringify(value, (_key, entry) => typeof entry === 'string' && entry.startsWith('data:') ? t('[内嵌资源]') : entry, 2); return text.length > 64000 ? text.slice(0, 64000) + t('\n[原始事件超过展示上限]') : text }
function links(value: unknown): ConversationLink[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(raw => {
    const entry = record(raw), url = entry.url ?? entry.link
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return []
    return [{ url, title: typeof entry.title === 'string' ? entry.title : url }]
  }).slice(0, 100)
}
export function codexHistoryItem(threadId: string, turnId: string, raw: unknown, createdAt: number): ChatItem {
  const item = record(raw)
  const result: ChatItem = { id: `native:${turnId}:${item.id}`, nativeItemId: String(item.id), nativeType: String(item.type), turnId,
    sessionId: threadId, runId: turnId, kind: 'notice', title: String(item.type), text: '', state: 'done', createdAt }
  const timing: NonNullable<ChatItem['timing']> = {}
  if (typeof item.startedAtMs === 'number') timing.startedAt = item.startedAtMs
  if (typeof item.completedAtMs === 'number') timing.completedAt = item.completedAtMs
  if (typeof item.durationMs === 'number') timing.durationMs = item.durationMs
  else if (timing.startedAt !== undefined && timing.completedAt !== undefined) timing.durationMs = Math.max(0, timing.completedAt - timing.startedAt)
  if (Object.keys(timing).length) result.timing = timing
  switch (item.type) {
    case 'userMessage':
      result.kind = 'user'; result.title = ''
      result.text = (Array.isArray(item.content) ? item.content : []).flatMap(block => {
        const value = record(block)
        if (value.type === 'image' || value.type === 'localImage') return []
        return [value.type === 'text' ? String(value.text ?? '') : `[${value.type ?? t('内容')}] ${value.name ?? value.path ?? ''}`]
      }).join('\n')
      result.images = codexImages(item)
      { const replies = codexQuestionReplies(result.text); if (replies) result.questionReplies = replies }
      break
    case 'agentMessage':
      result.kind = 'assistant'; result.title = ''; result.text = String(item.text ?? '')
      if (['commentary', 'final_answer'].includes(item.phase)) result.messagePhase = item.phase
      if (Array.isArray(record(item.memoryCitation).entries)) result.memoryCitations = record(item.memoryCitation).entries.flatMap((raw: unknown) => {
        const entry = record(raw)
        return typeof entry.path === 'string' && Number.isSafeInteger(entry.lineStart) && Number.isSafeInteger(entry.lineEnd)
          ? [{ path: entry.path, lineStart: entry.lineStart, lineEnd: entry.lineEnd, note: String(entry.note ?? '') }] : []
      })
      if (Array.isArray(item.questions)) result.historicalQuestions = item.questions.flatMap(raw => {
        const question = record(raw)
        return typeof question.title === 'string' ? [{ title: question.title, options: strings(question.options) }] : []
      })
      { const set = codexAsyncQuestions(item); if (set) result.questionSet = set }
      break
    case 'reasoning':
      result.kind = 'thinking'; result.title = t('思考过程')
      result.text = [...strings(item.summary), ...strings(item.content)].join('\n')
      break
    case 'commandExecution': case 'fileChange': case 'mcpToolCall': case 'dynamicToolCall':
      result.kind = 'tool'
      result.title = item.type === 'commandExecution' ? String(item.command ?? t('执行命令')) : item.type === 'fileChange' ? t('文件改动')
        : item.type === 'mcpToolCall' ? `${item.server ?? ''} / ${item.tool ?? t('工具')}` : String(item.tool ?? t('工具调用'))
      result.tool = codexToolDetails(item)
      result.text = result.tool.output ?? ''
      result.images = codexImages(item)
      break
    case 'functionCallOutput':
      result.kind = 'tool'; result.title = [item.namespace, item.name].filter(Boolean).join(' / ') || t('工具结果')
      result.text = typeof item.output === 'string' ? item.output : textOf(item.output)
      result.tool = { id: String(item.id), phase: 'result', category: 'function', output: result.text }
      result.images = codexImages(item)
      break
    case 'imageView':
      result.title = ''; result.presentation = 'image'; result.images = codexImages(item)
      break
    case 'webSearch': {
      const action = record(item.action)
      result.kind = 'tool'
      result.title = action.type === 'openPage' ? t('打开网页') : action.type === 'findInPage' ? t('查找网页内容') : t('搜索网页')
      const input = action.type === 'search' ? strings(action.queries).join('\n') || action.query || item.query
        : [action.url, action.pattern].filter(Boolean).join('\n') || item.query
      result.text = printed(item.results)
      result.tool = { id: String(item.id), phase: 'complete', category: 'web', summary: `${result.title}${input ? ` · ${String(input).slice(0, 100)}` : ''}`,
        input: String(input ?? ''), links: [...links(item.results), ...links(action.url ? [{ url: action.url }] : [])], ...(item.results != null ? { output: result.text } : {}) }
      break
    }
    case 'plan':
      result.title = t('计划'); result.text = String(item.text ?? '')
      result.details = { type: 'plan' }
      break
    case 'collabAgentToolCall': {
      const labels: Record<string, string> = { spawnAgent: t('创建子 Agent'), sendInput: t('向子 Agent 发送信息'), wait: t('等待子 Agent'), closeAgent: t('结束子 Agent'), resumeAgent: t('恢复子 Agent'), sendMessage: t('发送协作信息'), followupTask: t('继续子任务'), interruptAgent: t('中断子 Agent'), listAgents: t('查看子 Agent') }
      result.title = labels[item.tool] ?? String(item.tool ?? t('Agent 协作'))
      result.text = String(item.prompt ?? '')
      result.details = { type: 'collaboration', agents: Object.entries(record(item.agentsStates)).map(([id, value]) => {
        const agent = record(value)
        return { id, status: String(agent.status ?? 'unknown'), ...(typeof agent.message === 'string' ? { message: agent.message } : {}) }
      }), entries: [typeof item.model === 'string' ? { label: t('模型'), value: item.model } : null,
        typeof item.reasoningEffort === 'string' ? { label: t('推理强度'), value: item.reasoningEffort } : null].filter(value => value !== null) }
      break
    }
    case 'subAgentActivity':
      result.title = ({ started: t('子 Agent 开始'), interacted: t('子 Agent 交互'), interrupted: t('子 Agent 已中断'), completed: t('子 Agent 已结束') } as Record<string, string>)[item.kind] ?? t('子 Agent 活动')
      result.details = { type: 'collaboration', agents: [{ id: String(item.agentThreadId ?? ''), status: String(item.kind ?? ''), path: String(item.agentPath ?? ''), ...(typeof item.model === 'string' ? { model: item.model } : {}) }] }
      break
    case 'sleep':
      result.kind = 'tool'; result.title = t('等待'); result.tool = { id: String(item.id), phase: 'complete', category: 'wait', ...(typeof item.durationMs === 'number' ? { durationMs: item.durationMs, summary: t('等待 {0} 秒', { 0: Math.ceil(item.durationMs / 1000) }) } : {}) }
      break
    case 'imageGeneration':
      result.title = t('生成图片'); result.text = typeof item.revisedPrompt === 'string' ? item.revisedPrompt : ''
      if (item.failure) { result.state = 'error'; result.text += `\n${printed(item.failure)}` }
      result.images = codexImages(item); result.details = { type: 'image-generation' }
      break
    case 'enteredReviewMode': case 'exitedReviewMode':
      result.title = item.type === 'enteredReviewMode' ? t('开始审查') : t('审查结束')
      result.text = printed(item.review); result.details = { type: 'review' }
      break
    case 'contextCompaction': result.title = t('上下文已整理'); result.details = { type: 'context' }; break
    case 'hookPrompt':
      result.title = t('环境上下文'); result.presentation = 'context'
      result.text = textOf(item.fragments) || textOf(item.content) || (typeof item.text === 'string' ? item.text : '')
      break
    default:
      result.title = t('原生事件 · {0}', { 0: String(item.type ?? 'unknown') })
      result.presentation = 'unsupported'
      result.details = { type: 'unknown', raw: rawDetails(item) }
  }
  if (['failed', 'declined', 'error'].includes(item.status)) result.state = 'error'
  else if (item.status === 'inProgress') result.state = 'running'
  if (result.tool) {
    if (timing.durationMs !== undefined && result.tool.durationMs === undefined) result.tool.durationMs = timing.durationMs
    result.state = toolItemState(result.tool, result.state)
  }
  return result
}
