import { t } from '../../shared/i18n'
import type { ChatItem } from '../../shared/protocol'
import type { ConversationAgent, ConversationDiff, ConversationLink } from '../../shared/conversation-details'
import type { NativeThread } from '../../shared/native-history'
import type { SessionTokens } from '../../shared/session-metrics'
import { claudeTokens, sumTokens } from '../session-usage'
import { claudeImagePlaceholders, claudeImagesFromBlocks } from './claude-images'
import { record, textOf } from './json-process'
import { toolItemState } from './tool-presentation'

type Tool = NonNullable<ChatItem['tool']>
type CommandAction = NonNullable<Tool['commandActions']>[number]

export const CLAUDE_DEFERRED_OUTPUT_LIMIT = 32 * 1024

export interface ClaudeRawRecord {
  type: string
  subtype?: string
  uuid?: string
  parentUuid?: string | null
  logicalParentUuid?: string | null
  sessionId?: string
  cwd?: string
  timestamp?: string
  isSidechain?: boolean
  isMeta?: boolean
  isCompactSummary?: boolean
  agentId?: string
  durationMs?: number
  content?: unknown
  compactMetadata?: Record<string, unknown>
  origin?: Record<string, unknown>
  toolUseResult?: unknown
  message?: {
    id?: string
    role?: string
    model?: string
    stop_reason?: string | null
    usage?: Record<string, unknown>
    content?: unknown
  }
  error?: unknown
  [key: string]: unknown
}

export interface ClaudeSubagentSummary {
  agentId: string
  agentType?: string
  description?: string
  toolUseId?: string
  spawnDepth?: number
  background?: boolean
  model?: string
  finished?: boolean
  status: 'running' | 'unconfirmed' | 'completed' | 'failed' | 'interrupted'
  toolUses: number
  tokens?: number
  durationMs?: number
  startedAt?: number
  completedAt?: number
  updatedAt?: number
  lastActivity?: string
  lastAssistantText?: string
  hasTranscript: boolean
}

export interface ParsedTaskNotification {
  taskId?: string
  toolUseId?: string
  outputFile?: string
  status?: string
  summary?: string
  result?: string
  tokens?: number
  toolUses?: number
  durationMs?: number
}

function fileLabel(path: unknown): string {
  if (typeof path !== 'string' || !path.trim()) return ''
  const clean = path.replace(/[\\/]+$/, '')
  return clean.split(/[\\/]/).at(-1) || clean
}

function compactLine(text: string, max = 120): string {
  const first = text.split(/\r?\n/).find(line => line.trim())?.trim() ?? ''
  if (!first) return ''
  return first.length > max || text.includes('\n') ? `${first.slice(0, max)}…` : first
}

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string') {
    const ms = Date.parse(value)
    if (Number.isFinite(ms) && ms > 0) return ms
  }
  return fallback
}

function xmlTag(source: string, tag: string): string | undefined {
  const match = source.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))
  return match ? match[1]!.trim() : undefined
}

export function parseTaskNotification(text: string): ParsedTaskNotification | null {
  if (!text.includes('<task-notification>')) return null
  const body = xmlTag(text, 'task-notification')
  if (!body) return null
  const usageBlock = xmlTag(body, 'usage') ?? ''
  const toNum = (raw: string | undefined) => {
    if (!raw) return undefined
    const n = Number(raw.trim())
    return Number.isFinite(n) && n >= 0 ? n : undefined
  }
  const taskId = xmlTag(body, 'task-id')
  const toolUseId = xmlTag(body, 'tool-use-id')
  const outputFile = xmlTag(body, 'output-file')
  const status = xmlTag(body, 'status')
  const summary = xmlTag(body, 'summary')
  const result = xmlTag(body, 'result')
  const tokens = toNum(xmlTag(usageBlock, 'subagent_tokens') ?? xmlTag(usageBlock, 'total_tokens'))
  const toolUses = toNum(xmlTag(usageBlock, 'tool_uses'))
  const durationMs = toNum(xmlTag(usageBlock, 'duration_ms'))
  return {
    ...(taskId ? { taskId } : {}),
    ...(toolUseId ? { toolUseId } : {}),
    ...(outputFile ? { outputFile } : {}),
    ...(status ? { status } : {}),
    ...(summary ? { summary } : {}),
    ...(result ? { result } : {}),
    ...(tokens !== undefined ? { tokens } : {}),
    ...(toolUses !== undefined ? { toolUses } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
  }
}

export function parseLocalCommandText(text: string): { title: string; body: string; empty?: boolean } | null {
  const trimmed = text.trim()
  if (!trimmed.includes('<local-command-caveat>') && !trimmed.includes('<command-name>') && !trimmed.includes('<local-command-stdout>') && !trimmed.includes('<local-command-stderr>')) {
    return null
  }
  const cmdName = xmlTag(trimmed, 'command-name')
  const cmdArgs = xmlTag(trimmed, 'command-args')
  const stdout = xmlTag(trimmed, 'local-command-stdout')
  const stderr = xmlTag(trimmed, 'local-command-stderr')
  const stripAnsi = (value: string) => value.replace(/\x1b\[[0-9;]*m/g, '').trim()
  const parts: string[] = []
  if (cmdName) parts.push([cmdName, cmdArgs].filter(Boolean).join(' '))
  if (stdout) parts.push(stripAnsi(stdout))
  if (stderr) parts.push(stripAnsi(stderr))
  const body = parts.filter(Boolean).join('\n\n')
  if (!body) return { title: t('本地命令'), body: '', empty: true }
  return { title: cmdName ? t('本地命令 · {0}', { 0: cmdName }) : t('本地命令输出'), body }
}

function classifyBashActions(command: string): CommandAction[] {
  const first = command.trim().split(/&&|\|\||;|\n/)[0]?.trim() ?? ''
  const head = first.replace(/^(?:[A-Z0-9_]+=\S+\s+)+/, '').split(/\s+/)[0]?.split('/').at(-1) ?? ''
  if (['cat', 'head', 'tail', 'nl', 'wc', 'stat', 'file', 'sed'].includes(head) && !/\s-i\b/.test(first)) return ['read']
  if (['ls', 'find', 'tree', 'fd', 'pwd'].includes(head)) return ['listFiles']
  if (['rg', 'grep', 'egrep', 'fgrep', 'ag', 'ack'].includes(head)) return ['search']
  if (head === 'git' && /\b(?:status|log|diff|show|branch|rev-parse)\b/.test(first)) return ['read']
  return ['unknown']
}

function structuredPatchToUnifiedDiff(filePath: string, patch: unknown): string | null {
  if (!Array.isArray(patch) || !patch.length) return null
  const hunks: string[] = []
  for (const raw of patch) {
    const hunk = record(raw)
    if (!Array.isArray(hunk.lines)) continue
    const oldStart = typeof hunk.oldStart === 'number' ? hunk.oldStart : 1
    const oldLines = typeof hunk.oldLines === 'number' ? hunk.oldLines : 0
    const newStart = typeof hunk.newStart === 'number' ? hunk.newStart : 1
    const newLines = typeof hunk.newLines === 'number' ? hunk.newLines : 0
    const lines = hunk.lines.filter((line): line is string => typeof line === 'string')
    if (!lines.length) continue
    hunks.push(`@@ -${oldStart},${oldLines} +${newStart},${newLines} @@\n${lines.join('\n')}`)
  }
  if (!hunks.length) return null
  return `--- a/${filePath}\n+++ b/${filePath}\n${hunks.join('\n')}`
}

function simpleEditDiff(filePath: string, oldString: string, newString: string): string | null {
  if (oldString === newString) return null
  if (oldString.length + newString.length > 64 * 1024) return null
  const oldLines = oldString ? oldString.split('\n') : []
  const newLines = newString ? newString.split('\n') : []
  const body = [
    ...oldLines.map(line => `-${line}`),
    ...newLines.map(line => `+${line}`),
  ]
  return `--- a/${filePath}\n+++ b/${filePath}\n@@ -1,${oldLines.length} +1,${newLines.length} @@\n${body.join('\n')}`
}

function simpleWriteDiff(filePath: string, content: string): string | null {
  if (!content || content.length > 32 * 1024) return null
  const lines = content.split('\n')
  if (lines.length > 300) return null
  return `--- /dev/null\n+++ b/${filePath}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => `+${line}`).join('\n')}`
}

function extractUrlsFromResult(toolUseResult: Record<string, unknown>, text: string): ConversationLink[] {
  const links: ConversationLink[] = []
  const seen = new Set<string>()
  const add = (url: unknown, title?: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || seen.has(url)) return
    seen.add(url)
    links.push({ url, title: typeof title === 'string' && title.trim() ? title.trim() : url })
  }
  if (Array.isArray(toolUseResult.results)) {
    for (const entry of toolUseResult.results) {
      const value = record(entry)
      add(value.url ?? value.link, value.title)
      if (Array.isArray(value.content)) {
        for (const sub of value.content) {
          const item = record(sub)
          add(item.url ?? item.link, item.title)
        }
      }
    }
  }
  if (!links.length && text) {
    for (const match of text.matchAll(/\[([^\]]{1,120})\]\((https?:\/\/[^\s)]+)\)/g)) {
      add(match[2], match[1])
      if (links.length >= 20) break
    }
  }
  return links.slice(0, 30)
}

export interface ClaudeToolPresentation {
  title: string
  nativeType?: string
  tool: Tool
  state: ChatItem['state']
  text: string
}

export function claudeToolPresentation(
  name: string,
  rawInput: unknown,
  options: {
    id?: string
    phase: 'call' | 'complete'
    resultText?: string
    isError?: boolean
    toolUseResult?: unknown
    durationMs?: number
    deferLargeOutput?: boolean
  },
): ClaudeToolPresentation {
  const input = record(rawInput)
  const extra = record(options.toolUseResult)
  const hasResult = options.resultText !== undefined || options.isError !== undefined || options.toolUseResult !== undefined
  let outputText = options.resultText
  if (outputText === undefined && hasResult) {
    const stdout = typeof extra.stdout === 'string' ? extra.stdout : ''
    const stderr = typeof extra.stderr === 'string' ? extra.stderr : ''
    if (stdout || stderr) outputText = [stdout, stderr].filter(Boolean).join('\n')
  }
  const interrupted = extra.interrupted === true
  const status: Tool['status'] = !hasResult && options.phase === 'complete'
    ? 'running'
    : interrupted
      ? 'cancelled'
      : options.isError
        ? 'error'
        : hasResult
          ? 'done'
          : undefined

  const tool: Tool = {
    ...(options.id ? { id: options.id } : {}),
    phase: options.phase,
    ...(status ? { status } : {}),
    ...(options.durationMs !== undefined && options.durationMs >= 0 ? { durationMs: options.durationMs } : {}),
  }

  let title = name || t('工具调用')
  let nativeType: string | undefined
  let formattedInput = rawInput !== undefined ? JSON.stringify(rawInput ?? {}, null, 2) : undefined

  if (name === 'Read') {
    const filePath = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : ''
    const label = fileLabel(filePath)
    const offset = typeof input.offset === 'number' ? input.offset : undefined
    const limit = typeof input.limit === 'number' ? input.limit : undefined
    const pages = typeof input.pages === 'string' && input.pages.trim() ? ` p.${input.pages.trim()}` : ''
    const range = offset !== undefined && limit !== undefined ? `:${offset}-${offset + limit - 1}` : offset !== undefined ? `:${offset}+` : pages
    tool.category = 'file'
    tool.commandActions = ['read']
    tool.summary = label ? t('读取 {0}{1}', { 0: label, 1: range }) : t('读取文件')
    if (filePath) tool.files = [{ path: filePath }]
    title = tool.summary
  } else if (name === 'Edit' || name === 'MultiEdit') {
    const filePath = typeof input.file_path === 'string' ? input.file_path : typeof extra.filePath === 'string' ? extra.filePath : ''
    const label = fileLabel(filePath)
    nativeType = 'fileChange'
    tool.category = 'file'
    tool.summary = label ? t('修改 {0}', { 0: label }) : t('修改文件')
    title = tool.summary
    if (filePath) {
      tool.files = [{ path: filePath, change: 'update' }]
      const diff = structuredPatchToUnifiedDiff(filePath, extra.structuredPatch)
        ?? (typeof input.old_string === 'string' && typeof input.new_string === 'string'
          ? simpleEditDiff(filePath, input.old_string, input.new_string)
          : null)
      if (diff) tool.diffs = [{ path: filePath, change: 'update', diff }]
    }
  } else if (name === 'Write') {
    const filePath = typeof input.file_path === 'string' ? input.file_path : typeof extra.filePath === 'string' ? extra.filePath : ''
    const label = fileLabel(filePath)
    const isCreate = extra.type === 'create'
    const change: 'add' | 'update' = isCreate ? 'add' : 'update'
    nativeType = 'fileChange'
    tool.category = 'file'
    tool.summary = label ? `${isCreate ? t('新建') : t('写入')} ${label}` : t('写入文件')
    title = tool.summary
    if (filePath) {
      tool.files = [{ path: filePath, change }]
      const diff = structuredPatchToUnifiedDiff(filePath, extra.structuredPatch)
        ?? (typeof input.content === 'string' ? simpleWriteDiff(filePath, input.content) : null)
      if (diff) tool.diffs = [{ path: filePath, change, diff }]
    }
  } else if (name === 'NotebookEdit') {
    const filePath = typeof input.notebook_path === 'string' ? input.notebook_path : ''
    const label = fileLabel(filePath)
    nativeType = 'fileChange'
    tool.category = 'file'
    tool.summary = label ? t('编辑 Notebook {0}', { 0: label }) : t('编辑 Notebook')
    title = tool.summary
    if (filePath) tool.files = [{ path: filePath, change: 'update' }]
  } else if (name === 'Bash') {
    const command = typeof input.command === 'string' ? input.command : ''
    const desc = typeof input.description === 'string' ? input.description.trim() : ''
    nativeType = 'commandExecution'
    tool.category = 'command'
    tool.commandActions = command ? classifyBashActions(command) : ['unknown']
    tool.summary = desc && desc.length <= 120 && !desc.includes('\n') ? desc : (command ? compactLine(command, 120) : t('执行命令'))
    formattedInput = command || formattedInput
    title = tool.summary
  } else if (name === 'Glob') {
    const pattern = typeof input.pattern === 'string' ? input.pattern : ''
    const dir = fileLabel(input.path)
    tool.category = 'search'
    tool.commandActions = ['listFiles']
    tool.summary = pattern ? t('查找文件 {0}{1}', { 0: pattern, 1: dir ? ` (${dir})` : '' }) : t('查找文件')
    title = tool.summary
  } else if (name === 'Grep') {
    const pattern = typeof input.pattern === 'string' ? input.pattern : ''
    const dir = fileLabel(input.path)
    tool.category = 'search'
    tool.commandActions = ['search']
    tool.summary = pattern ? t('搜索 {0}{1}', { 0: compactLine(pattern, 80), 1: dir ? ` (${dir})` : '' }) : t('搜索内容')
    title = tool.summary
  } else if (name === 'WebFetch') {
    const url = typeof input.url === 'string' ? input.url.trim() : ''
    nativeType = 'webSearch'
    tool.category = 'web'
    tool.summary = url ? t('获取网页 {0}{1}', { 0: url.slice(0, 120), 1: url.length > 120 ? '…' : '' }) : t('获取网页')
    title = tool.summary
    if (url && /^https?:\/\//i.test(url)) tool.links = [{ title: url, url }]
  } else if (name === 'WebSearch') {
    const query = typeof input.query === 'string' ? input.query.trim() : ''
    nativeType = 'webSearch'
    tool.category = 'web'
    tool.summary = query ? t('搜索网页 · {0}', { 0: query.slice(0, 100) }) : t('搜索网页')
    title = tool.summary
    const links = extractUrlsFromResult(extra, outputText ?? '')
    if (links.length) tool.links = links
  } else if (name === 'Skill') {
    const skill = typeof input.skill === 'string' ? input.skill : ''
    const args = typeof input.args === 'string' && input.args.trim() ? ` ${compactLine(input.args, 60)}` : ''
    tool.category = 'function'
    tool.summary = skill ? t('调用技能 {0}{1}', { 0: skill, 1: args }) : t('调用技能')
    title = tool.summary
  } else if (name === 'ToolSearch') {
    const query = typeof input.query === 'string' ? input.query.trim() : ''
    tool.category = 'search'
    tool.summary = query ? t('加载工具 · {0}', { 0: compactLine(query, 80) }) : t('加载工具')
    title = tool.summary
  } else if (name === 'TaskCreate') {
    const subject = typeof input.subject === 'string' ? input.subject.trim() : ''
    tool.category = 'function'
    tool.summary = subject ? t('创建任务 · {0}', { 0: compactLine(subject, 90) }) : t('创建任务')
    title = tool.summary
  } else if (name === 'TaskUpdate') {
    const taskId = typeof input.taskId === 'string' ? input.taskId : ''
    const nextStatus = typeof input.status === 'string' ? input.status : ''
    tool.category = 'function'
    tool.summary = t('更新任务{0}{1}', { 0: taskId ? ` #${taskId}` : '', 1: nextStatus ? ` (${nextStatus})` : '' })
    title = tool.summary
  } else if (name === 'TaskStop') {
    const taskId = typeof input.task_id === 'string' ? input.task_id : ''
    tool.category = 'function'
    tool.summary = taskId ? t('停止任务 {0}', { 0: taskId }) : t('停止任务')
    title = tool.summary
  } else if (name === 'TaskOutput') {
    const taskId = typeof input.task_id === 'string' ? input.task_id : ''
    tool.category = 'function'
    tool.summary = taskId ? t('读取任务输出 {0}', { 0: taskId }) : t('读取任务输出')
    title = tool.summary
  } else if (name === 'AskUserQuestion') {
    const questions = Array.isArray(input.questions) ? input.questions.map(record) : []
    const first = typeof questions[0]?.question === 'string' ? compactLine(questions[0]!.question as string, 90) : ''
    tool.category = 'function'
    tool.summary = first ? t('询问用户 · {0}', { 0: first }) : t('询问用户')
    title = tool.summary
  } else if (name === 'EnterPlanMode') {
    tool.category = 'function'
    tool.summary = t('进入规划模式')
    title = tool.summary
  } else if (name === 'ExitPlanMode') {
    tool.category = 'function'
    tool.summary = t('退出规划模式')
    title = tool.summary
  } else if (name === 'EnterWorktree') {
    tool.category = 'function'
    tool.summary = typeof input.name === 'string' && input.name ? t('进入工作树 {0}', { 0: input.name }) : t('进入工作树')
    title = tool.summary
  } else if (name === 'ExitWorktree') {
    tool.category = 'function'
    tool.summary = t('退出工作树')
    title = tool.summary
  } else if (name.startsWith('mcp__')) {
    const parts = name.slice(5).split('__')
    const server = parts[0] || 'MCP'
    const method = parts.slice(1).join('__') || t('工具')
    tool.category = 'mcp'
    tool.summary = `${server} / ${method}`
    title = tool.summary
  } else {
    tool.category = 'function'
    const desc = typeof input.description === 'string' ? input.description.trim()
      : typeof input.title === 'string' ? input.title.trim() : ''
    tool.summary = desc && desc.length <= 120 && !desc.includes('\n') ? `${name} · ${desc}` : name
    title = tool.summary
  }

  if (options.phase === 'complete') {
    if (formattedInput !== undefined) tool.input = formattedInput
    if (outputText !== undefined) {
      if (options.deferLargeOutput && outputText.length > CLAUDE_DEFERRED_OUTPUT_LIMIT && !tool.diffs?.length) {
        tool.outputDeferred = true
      } else {
        tool.output = outputText
      }
    }
  }

  const fallbackState: ChatItem['state'] = options.phase === 'call' ? 'pending' : hasResult ? (options.isError ? 'error' : 'done') : 'running'
  const state = toolItemState(tool, fallbackState)
  const text = options.phase === 'call'
    ? (formattedInput ?? '')
    : (tool.outputDeferred ? '' : (outputText ?? formattedInput ?? ''))

  return { title, ...(nativeType ? { nativeType } : {}), tool, state, text }
}

function normalizeAgentStatus(raw: string | undefined): ConversationAgent['status'] {
  const value = (raw ?? '').toLowerCase()
  if (['completed', 'done', 'success'].includes(value)) return 'completed'
  if (['failed', 'error', 'errored'].includes(value)) return 'errored'
  if (['killed', 'cancelled', 'stopped', 'interrupted', 'aborted'].includes(value)) return 'interrupted'
  if (['running', 'async_launched', 'in_progress', 'pending', 'started'].includes(value)) return 'running'
  if (value === 'unconfirmed') return 'unconfirmed'
  return value || 'unknown'
}

function subagentItemState(status: string, isError?: boolean): ChatItem['state'] {
  if (isError || status === 'errored' || status === 'failed') return 'error'
  if (status === 'running') return 'running'
  return 'done'
}

export function buildClaudeSubagentAgent(input: {
  toolUseId?: string
  rawInput?: unknown
  resultText?: string
  isError?: boolean
  toolUseResult?: unknown
  notification?: ParsedTaskNotification
  summary?: ClaudeSubagentSummary
  createdAt?: number
}): ConversationAgent {
  const args = record(input.rawInput)
  const extra = record(input.toolUseResult)
  const notif = input.notification
  const sub = input.summary

  const id = sub?.agentId
    || notif?.taskId
    || (typeof extra.agentId === 'string' && extra.agentId ? extra.agentId : '')
    || input.toolUseId
    || 'subagent'

  const agentType = sub?.agentType
    || (typeof args.subagent_type === 'string' && args.subagent_type ? args.subagent_type : undefined)
  const description = sub?.description
    || (typeof args.description === 'string' && args.description ? args.description : undefined)
    || (typeof extra.description === 'string' && extra.description ? extra.description : undefined)
  const prompt = (typeof args.prompt === 'string' && args.prompt ? args.prompt : undefined)
    || (typeof extra.prompt === 'string' && extra.prompt ? extra.prompt : undefined)
  const model = sub?.model
    || (typeof extra.resolvedModel === 'string' && extra.resolvedModel ? extra.resolvedModel : undefined)
    || (typeof args.model === 'string' && args.model ? args.model : undefined)
  const background = sub?.background ?? (extra.isAsync === true || args.run_in_background === true)
  const spawnDepth = sub?.spawnDepth

  let status: string
  if (notif?.status) status = normalizeAgentStatus(notif.status)
  else if (input.isError) status = 'errored'
  else if (sub) status = normalizeAgentStatus(sub.status)
  else if (extra.isAsync === true || extra.status === 'async_launched') status = 'running'
  else if (typeof extra.status === 'string') status = normalizeAgentStatus(extra.status)
  else if (input.resultText !== undefined) status = 'completed'
  else status = 'running'

  const tokens = notif?.tokens
    ?? (typeof extra.totalTokens === 'number' ? extra.totalTokens : undefined)
    ?? sub?.tokens
  const toolUses = notif?.toolUses
    ?? (typeof extra.totalToolUseCount === 'number' ? extra.totalToolUseCount : undefined)
    ?? (sub && sub.toolUses > 0 ? sub.toolUses : undefined)
  const durationMs = notif?.durationMs
    ?? (typeof extra.totalDurationMs === 'number' ? extra.totalDurationMs : undefined)
    ?? sub?.durationMs

  const message = notif?.result
    || (extra.isAsync ? undefined : (input.resultText || undefined))
    || sub?.lastAssistantText
    || notif?.summary

  const startedAt = sub?.startedAt ?? input.createdAt
  const completedAt = sub?.completedAt

  return {
    id,
    status,
    ...(agentType ? { agentType } : {}),
    ...(description ? { description } : {}),
    ...(prompt ? { prompt } : {}),
    ...(model ? { model } : {}),
    ...(background ? { background: true } : {}),
    ...(spawnDepth !== undefined ? { spawnDepth } : {}),
    ...(toolUses !== undefined ? { toolUses } : {}),
    ...(tokens !== undefined ? { tokens } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(completedAt !== undefined ? { completedAt } : {}),
    ...(status === 'running' && sub?.lastActivity ? { lastActivity: sub.lastActivity } : {}),
    ...(message ? { message } : {}),
    ...(sub?.hasTranscript ? { hasTranscript: true } : {}),
  }
}

export function buildClaudeSubagentChatItem(params: {
  id: string
  nativeItemId: string
  sessionId: string
  turnId: string
  createdAt: number
  agent: ConversationAgent
  isError?: boolean
  kindLabel?: 'spawn' | 'completion'
}): ChatItem {
  const { agent } = params
  const prefix = params.kindLabel === 'completion'
    ? (agent.status === 'errored' ? t('子代理失败') : agent.status === 'interrupted' ? t('子代理已停止') : t('子代理已完成'))
    : (agent.agentType || t('子代理'))
  const title = agent.description ? `${prefix} · ${agent.description}` : prefix
  return {
    id: params.id,
    nativeItemId: params.nativeItemId,
    nativeType: params.kindLabel === 'completion' ? 'subAgentCompletion' : 'subAgent',
    sessionId: params.sessionId,
    runId: params.turnId,
    turnId: params.turnId,
    kind: 'notice',
    title,
    text: '',
    state: subagentItemState(agent.status, params.isError),
    createdAt: params.createdAt,
    ...(agent.startedAt || agent.completedAt || agent.durationMs !== undefined
      ? {
          timing: {
            ...(agent.startedAt ? { startedAt: agent.startedAt } : {}),
            ...(agent.completedAt ? { completedAt: agent.completedAt } : {}),
            ...(agent.durationMs !== undefined ? { durationMs: agent.durationMs } : {}),
          },
        }
      : {}),
    details: {
      type: 'collaboration',
      agents: [agent],
    },
  }
}

/** Single-message fallback mapper (also preserved for existing unit tests). */
export function claudeHistoryItems(
  thread: NativeThread,
  input: { type: 'user' | 'assistant' | 'system'; uuid: string; message?: unknown; timestamp?: string | undefined; subtype?: string; durationMs?: number; toolUseResult?: unknown },
): ChatItem[] {
  const message = record(input.message)
  const content = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : Array.isArray(message.content) ? message.content : []
  const createdAt = parseTimestamp(input.timestamp, thread.updatedAt)
  const base = { sessionId: thread.id, runId: '', createdAt, state: 'done' as const }
  if (input.type === 'system') {
    const subtype = input.subtype ?? (typeof message.subtype === 'string' ? message.subtype : '')
    if (subtype === 'turn_duration') {
      return [{
        ...base,
        id: `native:turn-end:${input.uuid}`,
        nativeItemId: `turn-end:${input.uuid}`,
        nativeType: 'turnEnd',
        kind: 'notice',
        presentation: 'turn-end',
        title: t('本轮完成'),
        text: '',
        turn: {
          status: 'completed',
          endedAt: createdAt,
          ...(typeof input.durationMs === 'number' && input.durationMs >= 0 ? { durationMs: input.durationMs } : {}),
        },
      }]
    }
    const text = textOf(message.content) || subtype
    return text ? [{ ...base, id: `native:${input.uuid}`, kind: 'notice', title: t('原生系统记录'), text }] : []
  }
  const role = input.type
  return content.map((raw, index) => {
    const block = record(raw), item: ChatItem = { ...base, id: `native:${input.uuid}:${index}`, kind: role, title: '', text: '' }
    if (block.type === 'text') item.text = String(block.text ?? '')
    else if (block.type === 'thinking') { item.kind = 'thinking'; item.title = t('思考过程'); item.text = String(block.thinking ?? '') }
    else if (block.type === 'tool_use') {
      const presented = claudeToolPresentation(String(block.name ?? t('工具调用')), block.input, {
        ...(typeof block.id === 'string' && block.id ? { id: block.id } : {}),
        phase: 'call',
      })
      item.kind = 'tool'
      item.title = presented.title
      item.text = presented.text
      item.state = 'pending'
      if (presented.nativeType) item.nativeType = presented.nativeType
      item.tool = presented.tool
    } else if (block.type === 'tool_result') {
      item.kind = 'tool'
      item.title = t('工具结果')
      item.text = textOf(block.content)
      item.state = block.is_error ? 'error' : 'done'
      item.tool = { phase: 'result', ...(typeof block.tool_use_id === 'string' && block.tool_use_id ? { id: block.tool_use_id } : {}) }
    } else if (block.type === 'image') {
      const images = claudeImagesFromBlocks([block])
      if (images.length) {
        item.presentation = 'image'
        item.images = images
      } else {
        item.kind = 'notice'; item.title = t('图片'); item.text = t('此图片暂时无法预览。')
      }
    } else {
      item.kind = 'notice'; item.title = String(block.type ?? t('原生内容')); item.text = t('此类型的原生内容暂未提供专用展示。')
    }
    return item
  })
}

export interface ClaudeTranscriptOptions {
  deferLargeOutput?: boolean
}

function todoPlanItem(params: {
  id: string
  nativeItemId: string
  sessionId: string
  turnId: string
  createdAt: number
  todos: unknown[]
  state: ChatItem['state']
}): ChatItem | null {
  const steps = params.todos.flatMap(raw => {
    const todo = record(raw)
    const text = typeof todo.content === 'string' ? todo.content.trim() : typeof todo.subject === 'string' ? todo.subject.trim() : ''
    if (!text) return []
    const status = typeof todo.status === 'string' ? todo.status : undefined
    return [{ text, ...(status ? { status } : {}) }]
  })
  if (!steps.length) return null
  const completed = steps.filter(step => step.status === 'completed').length
  return {
    id: params.id,
    nativeItemId: params.nativeItemId,
    nativeType: 'plan',
    sessionId: params.sessionId,
    runId: params.turnId,
    turnId: params.turnId,
    kind: 'notice',
    title: t('任务清单 · {0}/{1}', { 0: completed, 1: steps.length }),
    text: '',
    state: params.state,
    createdAt: params.createdAt,
    details: { type: 'plan', steps },
  }
}

function extractResultText(content: unknown, toolUseResult: unknown): string {
  const text = textOf(content)
  if (text) return text
  const extra = record(toolUseResult)
  if (typeof extra.stdout === 'string' || typeof extra.stderr === 'string') {
    return [typeof extra.stdout === 'string' ? extra.stdout : '', typeof extra.stderr === 'string' ? extra.stderr : ''].filter(Boolean).join('\n')
  }
  if (Array.isArray(extra.content)) return textOf(extra.content)
  return ''
}

function formatTokenShort(value: number): string {
  return value >= 1e6 ? `${(value / 1e6).toFixed(1)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value)
}

/** Full Claude JSONL transcript mapper with paired tool calls, diffs, subagents, turns, and system events. */
export function claudeTranscriptItems(
  thread: Pick<NativeThread, 'id' | 'updatedAt'>,
  records: readonly ClaudeRawRecord[],
  subagents: readonly ClaudeSubagentSummary[] = [],
  options: ClaudeTranscriptOptions = {},
): ChatItem[] {
  const resultsByToolId = new Map<string, { content: unknown; isError: boolean; toolUseResult: unknown; timestamp: number }>()
  const notifByToolUseId = new Map<string, ParsedTaskNotification>()
  const notifByTaskId = new Map<string, ParsedTaskNotification>()
  const subByAgentId = new Map<string, ClaudeSubagentSummary>()
  const subByToolUseId = new Map<string, ClaudeSubagentSummary>()

  for (const sub of subagents) {
    subByAgentId.set(sub.agentId, sub)
    if (sub.toolUseId) subByToolUseId.set(sub.toolUseId, sub)
  }

  for (const entry of records) {
    const ts = parseTimestamp(entry.timestamp, thread.updatedAt)
    const content = entry.message?.content
    if (entry.type === 'user' && Array.isArray(content)) {
      for (const raw of content) {
        const block = record(raw)
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string' && block.tool_use_id) {
          resultsByToolId.set(block.tool_use_id, {
            content: block.content,
            isError: block.is_error === true,
            toolUseResult: entry.toolUseResult,
            timestamp: ts,
          })
        }
      }
    }
    if (entry.type === 'user' && typeof content === 'string' && content.includes('<task-notification>')) {
      const parsed = parseTaskNotification(content)
      if (parsed) {
        if (parsed.toolUseId) notifByToolUseId.set(parsed.toolUseId, parsed)
        if (parsed.taskId) notifByTaskId.set(parsed.taskId, parsed)
      }
    }
  }

  const items: ChatItem[] = []
  let turnId = ''
  let turnTokensByMsg = new Map<string, SessionTokens>()

  const collectTurnTokens = (): SessionTokens | undefined => {
    const list = [...turnTokensByMsg.values()]
    return list.length ? (sumTokens(list) ?? undefined) : undefined
  }

  for (let recordIndex = 0; recordIndex < records.length; recordIndex++) {
    const entry = records[recordIndex]!
    const uuid = typeof entry.uuid === 'string' && entry.uuid ? entry.uuid : `idx-${recordIndex}`
    const createdAt = parseTimestamp(entry.timestamp, thread.updatedAt)

    if (entry.type === 'system') {
      const subtype = typeof entry.subtype === 'string' ? entry.subtype : ''
      if (subtype === 'stop_hook_summary' || subtype === 'init') continue

      if (subtype === 'turn_duration') {
        const activeTurnId = turnId || `turn-${uuid}`
        const turnTokens = collectTurnTokens()
        const durationMs = typeof entry.durationMs === 'number' && entry.durationMs >= 0 ? entry.durationMs : undefined
        items.push({
          id: `native:turn-end:${uuid}`,
          nativeItemId: `turn-end:${uuid}`,
          nativeType: 'turnEnd',
          sessionId: thread.id,
          runId: activeTurnId,
          turnId: activeTurnId,
          kind: 'notice',
          presentation: 'turn-end',
          title: t('本轮完成'),
          text: '',
          state: 'done',
          createdAt,
          turn: {
            status: 'completed',
            endedAt: createdAt,
            ...(durationMs !== undefined ? { durationMs } : {}),
            ...(turnTokens ? { tokens: turnTokens, tokenScope: 'main' } : {}),
          },
        })
        turnId = ''
        turnTokensByMsg = new Map()
        continue
      }

      if (subtype === 'compact_boundary') {
        const meta = record(entry.compactMetadata)
        const entries: { label: string; value: string }[] = []
        if (typeof meta.trigger === 'string') entries.push({ label: t('触发方式'), value: meta.trigger === 'auto' ? t('自动压缩') : meta.trigger === 'manual' ? t('手动压缩') : meta.trigger })
        if (typeof meta.preTokens === 'number') entries.push({ label: t('压缩前'), value: `${formatTokenShort(meta.preTokens)} tok` })
        if (typeof meta.postTokens === 'number') entries.push({ label: t('压缩后'), value: `${formatTokenShort(meta.postTokens)} tok` })
        if (typeof meta.durationMs === 'number' && meta.durationMs >= 0) entries.push({ label: t('耗时'), value: `${Math.ceil(meta.durationMs / 1000)}s` })
        items.push({
          id: `native:${uuid}`,
          nativeItemId: uuid,
          nativeType: 'contextCompaction',
          sessionId: thread.id,
          runId: turnId,
          ...(turnId ? { turnId } : {}),
          kind: 'notice',
          title: t('上下文已整理'),
          text: '',
          state: 'done',
          createdAt,
          details: { type: 'context', ...(entries.length ? { entries } : {}) },
        })
        continue
      }

      if (subtype === 'away_summary') {
        const text = typeof entry.content === 'string' ? entry.content.trim() : textOf(entry.content)
        if (!text) continue
        items.push({
          id: `native:${uuid}`,
          nativeItemId: uuid,
          nativeType: 'awaySummary',
          sessionId: thread.id,
          runId: turnId,
          ...(turnId ? { turnId } : {}),
          kind: 'notice',
          presentation: 'context',
          title: t('阶段摘要'),
          text,
          state: 'done',
          createdAt,
        })
        continue
      }

      if (subtype === 'api_error') {
        const err = record(entry.error)
        const text = (typeof entry.content === 'string' && entry.content)
          || (typeof err.message === 'string' && err.message)
          || textOf(entry.message?.content)
          || t('API 请求失败')
        items.push({
          id: `native:${uuid}`,
          nativeItemId: uuid,
          nativeType: 'apiError',
          sessionId: thread.id,
          runId: turnId,
          ...(turnId ? { turnId } : {}),
          kind: 'notice',
          title: t('API 请求错误'),
          text,
          state: 'error',
          createdAt,
        })
        continue
      }

      const contentText = (typeof entry.content === 'string' ? entry.content.trim() : '') || textOf(entry.message?.content)
      if (!contentText) continue
      items.push({
        id: `native:${uuid}`,
        nativeItemId: uuid,
        nativeType: subtype || 'system',
        sessionId: thread.id,
        runId: turnId,
        ...(turnId ? { turnId } : {}),
        kind: 'notice',
        ...(subtype === 'local_command' ? { presentation: 'context' as const } : {}),
        title: subtype === 'local_command' ? t('本地命令') : t('系统记录'),
        text: contentText,
        state: 'done',
        createdAt,
      })
      continue
    }

    if (entry.type === 'user') {
      const rawContent = entry.message?.content
      if (typeof rawContent === 'string') {
        const notif = parseTaskNotification(rawContent)
        if (notif) {
          turnId = `turn-${uuid}`
          turnTokensByMsg = new Map()
          const summary = (notif.taskId ? subByAgentId.get(notif.taskId) : undefined)
            ?? (notif.toolUseId ? subByToolUseId.get(notif.toolUseId) : undefined)
          const agent = buildClaudeSubagentAgent({
            ...(notif.toolUseId ? { toolUseId: notif.toolUseId } : {}),
            notification: notif,
            ...(summary ? { summary } : {}),
            createdAt,
          })
          items.push(buildClaudeSubagentChatItem({
            id: `native:${uuid}`,
            nativeItemId: uuid,
            sessionId: thread.id,
            turnId,
            createdAt,
            agent,
            kindLabel: 'completion',
          }))
          continue
        }

        if (entry.isCompactSummary) {
          const text = rawContent.trim()
          if (!text) continue
          items.push({
            id: `native:${uuid}`,
            nativeItemId: uuid,
            nativeType: 'contextCompactionSummary',
            sessionId: thread.id,
            runId: turnId,
            ...(turnId ? { turnId } : {}),
            kind: 'notice',
            presentation: 'context',
            title: t('压缩后的会话摘要'),
            text,
            state: 'done',
            createdAt,
          })
          continue
        }

        const localCmd = parseLocalCommandText(rawContent)
        if (localCmd) {
          if (localCmd.empty) continue
          items.push({
            id: `native:${uuid}`,
            nativeItemId: uuid,
            nativeType: 'localCommand',
            sessionId: thread.id,
            runId: turnId,
            ...(turnId ? { turnId } : {}),
            kind: 'notice',
            presentation: 'context',
            title: localCmd.title,
            text: localCmd.body,
            state: 'done',
            createdAt,
          })
          continue
        }

        if (entry.isMeta) {
          const text = rawContent.trim()
          if (!text) continue
          items.push({
            id: `native:${uuid}`,
            nativeItemId: uuid,
            nativeType: 'metaContext',
            sessionId: thread.id,
            runId: turnId,
            ...(turnId ? { turnId } : {}),
            kind: 'notice',
            presentation: 'context',
            title: t('环境上下文'),
            text,
            state: 'done',
            createdAt,
          })
          continue
        }

        turnId = `turn-${uuid}`
        turnTokensByMsg = new Map()
        items.push({
          id: `native:${uuid}:0`,
          nativeItemId: `${uuid}:0`,
          nativeType: 'userMessage',
          sessionId: thread.id,
          runId: turnId,
          turnId,
          kind: 'user',
          title: '',
          text: rawContent,
          state: 'done',
          createdAt,
        })
        continue
      }

      if (Array.isArray(rawContent)) {
        const nonResultBlocks = rawContent.filter(raw => record(raw).type !== 'tool_result')
        if (!nonResultBlocks.length) continue

        if (entry.isCompactSummary || entry.isMeta) {
          const text = textOf(nonResultBlocks).trim()
          if (!text) continue
          items.push({
            id: `native:${uuid}`,
            nativeItemId: uuid,
            nativeType: entry.isCompactSummary ? 'contextCompactionSummary' : 'metaContext',
            sessionId: thread.id,
            runId: turnId,
            ...(turnId ? { turnId } : {}),
            kind: 'notice',
            presentation: 'context',
            title: entry.isCompactSummary ? t('压缩后的会话摘要') : t('环境上下文'),
            text,
            state: 'done',
            createdAt,
          })
          continue
        }

        const textParts: string[] = []
        let imageCount = 0
        for (const raw of nonResultBlocks) {
          const block = record(raw)
          if (block.type === 'text' && typeof block.text === 'string') {
            const localCmd = parseLocalCommandText(block.text)
            if (localCmd) {
              if (!localCmd.empty) textParts.push(`${localCmd.title}\n${localCmd.body}`)
            } else if (block.text.trim()) {
              textParts.push(block.text)
            }
          } else if (block.type === 'image') {
            imageCount++
          }
        }
        const rawText = textParts.join('\n').trim()
        const images = claudeImagesFromBlocks(nonResultBlocks, claudeImagePlaceholders(rawText))
        const combined = rawText || (images.length ? '' : imageCount ? t('[{0} 张图片]', { 0: imageCount }) : '')
        if (!combined && !images.length) continue
        turnId = `turn-${uuid}`
        turnTokensByMsg = new Map()
        items.push({
          id: `native:${uuid}:0`,
          nativeItemId: `${uuid}:0`,
          nativeType: 'userMessage',
          sessionId: thread.id,
          runId: turnId,
          turnId,
          kind: 'user',
          title: '',
          text: combined,
          state: 'done',
          createdAt,
          ...(images.length ? { images } : {}),
        })
      }
      continue
    }

    if (entry.type === 'assistant') {
      const msg = entry.message
      if (msg?.usage) {
        const parsedUsage = claudeTokens(msg.usage)
        if (parsedUsage) {
          const msgKey = typeof msg.id === 'string' && msg.id ? msg.id : uuid
          turnTokensByMsg.set(msgKey, parsedUsage)
        }
      }
      const blocks = Array.isArray(msg?.content) ? msg.content : typeof msg?.content === 'string' ? [{ type: 'text', text: msg.content }] : []
      for (let index = 0; index < blocks.length; index++) {
        const block = record(blocks[index])
        const activeTurnId = turnId || `turn-${uuid}`

        if (block.type === 'thinking') {
          const text = typeof block.thinking === 'string' ? block.thinking.trim() : ''
          if (!text) continue
          items.push({
            id: `native:${uuid}:${index}`,
            nativeItemId: `${uuid}:${index}`,
            nativeType: 'reasoning',
            sessionId: thread.id,
            runId: activeTurnId,
            turnId: activeTurnId,
            kind: 'thinking',
            title: t('思考过程'),
            text,
            state: 'done',
            createdAt,
          })
          continue
        }

        if (block.type === 'text') {
          const text = typeof block.text === 'string' ? block.text : ''
          if (!text.trim()) continue
          items.push({
            id: `native:${uuid}:${index}`,
            nativeItemId: `${uuid}:${index}`,
            nativeType: 'agentMessage',
            sessionId: thread.id,
            runId: activeTurnId,
            turnId: activeTurnId,
            kind: 'assistant',
            title: '',
            text,
            state: 'done',
            createdAt,
          })
          continue
        }

        if (block.type === 'tool_use') {
          const name = String(block.name ?? t('工具调用'))
          const toolUseId = typeof block.id === 'string' && block.id ? block.id : `${uuid}:${index}`
          const paired = resultsByToolId.get(toolUseId)
          const durationMs = paired && paired.timestamp >= createdAt ? paired.timestamp - createdAt : undefined
          const resultText = paired ? extractResultText(paired.content, paired.toolUseResult) : undefined

          if (name === 'Agent' || name === 'Task') {
            const extra = record(paired?.toolUseResult)
            const agentId = typeof extra.agentId === 'string' && extra.agentId ? extra.agentId : undefined
            const notif = notifByToolUseId.get(toolUseId) ?? (agentId ? notifByTaskId.get(agentId) : undefined)
            const summary = (agentId ? subByAgentId.get(agentId) : undefined) ?? subByToolUseId.get(toolUseId)
            const agent = buildClaudeSubagentAgent({
              toolUseId,
              rawInput: block.input,
              ...(resultText !== undefined ? { resultText } : {}),
              ...(paired ? { isError: paired.isError, toolUseResult: paired.toolUseResult } : {}),
              ...(notif ? { notification: notif } : {}),
              ...(summary ? { summary } : {}),
              createdAt,
            })
            items.push(buildClaudeSubagentChatItem({
              id: `native:${uuid}:${index}`,
              nativeItemId: toolUseId,
              sessionId: thread.id,
              turnId: activeTurnId,
              createdAt,
              agent,
              ...(paired?.isError ? { isError: true } : {}),
              kindLabel: 'spawn',
            }))
            continue
          }

          if (name === 'TodoWrite' && Array.isArray(record(block.input).todos)) {
            const plan = todoPlanItem({
              id: `native:${uuid}:${index}`,
              nativeItemId: toolUseId,
              sessionId: thread.id,
              turnId: activeTurnId,
              createdAt,
              todos: record(block.input).todos as unknown[],
              state: paired?.isError ? 'error' : 'done',
            })
            if (plan) {
              items.push(plan)
              continue
            }
          }

          const presented = claudeToolPresentation(name, block.input, {
            id: toolUseId,
            phase: 'complete',
            ...(resultText !== undefined ? { resultText } : {}),
            ...(paired ? { isError: paired.isError, toolUseResult: paired.toolUseResult } : {}),
            ...(durationMs !== undefined ? { durationMs } : {}),
            ...(options.deferLargeOutput ? { deferLargeOutput: true } : {}),
          })
          const toolImages = Array.isArray(paired?.content) ? claudeImagesFromBlocks(paired.content) : []
          items.push({
            id: `native:${uuid}:${index}`,
            nativeItemId: toolUseId,
            ...(presented.nativeType ? { nativeType: presented.nativeType } : { nativeType: 'toolCall' }),
            sessionId: thread.id,
            runId: activeTurnId,
            turnId: activeTurnId,
            kind: 'tool',
            title: presented.title,
            text: presented.text,
            state: presented.state,
            createdAt,
            ...(paired ? { timing: { startedAt: createdAt, completedAt: paired.timestamp, ...(durationMs !== undefined ? { durationMs } : {}) } } : {}),
            ...(toolImages.length ? { images: toolImages } : {}),
            tool: presented.tool,
          })
          continue
        }
      }
    }
  }

  return items
}
