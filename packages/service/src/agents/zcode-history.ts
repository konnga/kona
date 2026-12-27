import { t } from '@kona/shared/i18n'
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { JsonProcess, record } from './json-process'
import { zcodeBuiltinContextWindow, zcodeLaunchSpec } from './zcode'
import { historyPage, historyTurns, listOffset, type NativeHistoryReader } from './native-history'
import { conversationProgress } from '@kona/shared/conversation-progress'
import { context, count, sumTokens, tokens } from '../session-usage'
import type { ChatItem } from '@kona/shared/protocol'
import type { NativeCurrentWork, NativeHistoryPage, NativeThread, NativeThreadPage, NativeTurnActivity } from '@kona/shared/native-history'
import type { SessionTokens, SessionUsageUpdate } from '@kona/shared/session-metrics'

const summarySchema = z.object({ sessionId: z.string().min(1), title: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite(), status: z.string(), sessionKind: z.string(), workspace: z.object({ workspacePath: z.string() }) })
const listSchema = z.object({ sessions: z.array(summarySchema).max(1001) })
const toThread = (value: z.infer<typeof summarySchema>): NativeThread => ({ id: value.sessionId, agentId: 'zcode', title: (value.title || t('未命名会话')).slice(0, 200), cwd: value.workspace.workspacePath, createdAt: value.createdAt, updatedAt: value.updatedAt, active: value.status === 'running', linkedSessionId: null })
const stamp = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
const TOOL_CATEGORIES: Record<string, NonNullable<ChatItem['tool']>['category']> = { Bash: 'command', Terminal: 'command', Read: 'file', Write: 'file', Edit: 'file', Glob: 'search', Grep: 'search', WebFetch: 'web', WebSearch: 'web' }

/** Session database files ZCode appends to while a turn runs. Used only as a change signal; content still comes from app-server. */
export function zcodeSessionDatabase(env: NodeJS.ProcessEnv = process.env): string[] {
  const root = env.ZCODE_HOME?.startsWith('~/') ? join(homedir(), env.ZCODE_HOME.slice(2)) : env.ZCODE_HOME ? resolve(env.ZCODE_HOME) : join(homedir(), '.zcode')
  const file = env.ZCODE_SESSION_DB_PATH || join(root, 'cli/db/db.sqlite')
  return [file, `${file}-wal`]
}

/** The latest turn as the vendor records it now: an open message or a running part means work is still in progress. */
export function zcodeTurnActivity(thread: NativeThread, items: ChatItem[], observedAt: number, open = false): NativeTurnActivity | null {
  const last = items.at(-1), turnId = last?.turnId || last?.runId
  if (!turnId) return null
  const current = items.filter(item => (item.turnId || item.runId) === turnId), start = items.indexOf(current[0]!)
  const startedAt = current.find(item => item.kind === 'user')?.createdAt ?? current[0]?.createdAt
  if (!startedAt) return null
  const completedTurns = items.slice(0, start).filter(item => item.kind === 'user').length
  const updatedAt = Math.max(startedAt, ...current.map(item => item.timing?.completedAt ?? item.timing?.startedAt ?? item.createdAt))
  if (thread.active || open || current.some(item => item.state === 'running')) {
    // A cold app-server reports idle for sessions another process runs, so open work is the evidence. As with Codex,
    // a vendor that stopped writing two minutes ago may have crashed and is no longer shown as active work.
    return { turnId, state: observedAt - updatedAt > 120000 ? 'unconfirmed' : 'running', startedAt, updatedAt, observedAt, completedTurns }
  }
  const endedAt = last!.timing?.completedAt
  if (last!.state === 'error') return { turnId, state: 'failed', startedAt, endedAt: endedAt ?? updatedAt, updatedAt, observedAt, completedTurns }
  return endedAt !== undefined
    ? { turnId, state: 'completed', startedAt, endedAt, updatedAt: endedAt, observedAt, completedTurns }
    : { turnId, state: 'unconfirmed', startedAt, updatedAt, observedAt, completedTurns }
}

/** Display facts for the running turn. Reasoning text and tool state stay bounded; outputs stay in the transcript. */
export function zcodeCurrentWork(items: ChatItem[], turnId: string, observedAt: number, outputTokens: number): NativeCurrentWork {
  const current = items.filter(item => item.turnId === turnId), user = current.map(item => item.kind).lastIndexOf('user')
  const visible = user >= 0 ? current.slice(user + 1) : current, outputs = visible.filter(item => item.kind === 'assistant' && item.text.trim())
  const progress = conversationProgress(visible, turnId), first = outputs[0], latest = outputs.at(-1)
  return { turnId, observedAt, coverage: 'complete', questions: [], ...(first ? { outputContextStartId: first.id } : {}),
    ...(latest ? { latestOutput: latest } : {}), ...(progress ? { latestActivity: progress } : {}), ...(outputTokens > 0 ? { outputTokens } : {}) }
}

/** Cold native reads only. Do not use session/read, which requires a live app. */
export class ZcodeHistory implements NativeHistoryReader {
  readonly process: JsonProcess
  private fault: Error | undefined
  private env: NodeJS.ProcessEnv = {}
  constructor(private command: string, private cwd: string, env?: NodeJS.ProcessEnv) {
    this.env = { ...process.env, ...env }
    const spec = zcodeLaunchSpec(command, ['app-server', '--stdio'], env)
    this.process = new JsonProcess(spec.command, spec.args, cwd, spec.env)
    this.process.on('fault', error => { this.fault = error; this.process.kill() })
    this.process.on('frame', frame => {
      if (frame.id === undefined || !frame.method) return
      try { this.process.send({ id: frame.id, error: { code: -32601, message: 'Kona native history reader does not execute tools or load sessions' } }) } catch { this.process.kill() }
    })
  }
  private async matches(path: string): Promise<boolean> { try { return await realpath(path) === await realpath(this.cwd) } catch { return false } }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const offset = listOffset(cursor), cwd = await realpath(this.cwd)
    const result = listSchema.parse(await this.process.request('session/list', { workspace: { workspaceKey: cwd, workspacePath: cwd }, limit: 1001 }, 'zcode'))
    if (result.sessions.length > 1000) throw new Error(t('ZCode 项目会话超过当前 1000 条检索上限，请先在原客户端整理。'))
    const all: NativeThread[] = []
    for (const value of result.sessions) {
      if (value.sessionKind === 'subagent_child' || !await this.matches(value.workspace.workspacePath)) continue
      const thread = toThread(value)
      if (!search || thread.title.toLowerCase().includes(search.trim().toLowerCase())) all.push(thread)
    }
    all.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    return { threads: all.slice(offset, offset + 30), nextCursor: offset + 30 < all.length ? String(offset + 30) : null }
  }
  async thread(id: string): Promise<NativeThread> {
    const result = listSchema.parse(await this.process.request('session/list', { sessionIds: [id] }, 'zcode'))
    const found = result.sessions.find(session => session.sessionId === id && session.sessionKind !== 'subagent_child')
    if (!found || !await this.matches(found.workspace.workspacePath)) throw new Error(t('ZCode 会话不存在或不属于所选项目。'))
    return toThread(found)
  }
  private async allMessages(id: string): Promise<{ thread: NativeThread; messages: Array<Record<string, unknown>> }> {
    const thread = await this.thread(id), messages: Array<Record<string, unknown>> = [], ids = new Set<string>()
    let after: string | undefined, bytes = 0
    for (;;) {
      const result = await this.process.request('session/messages', { sessionId: id, direction: 'forward', limit: 100, ...(after ? { afterMessageId: after } : {}) }, 'zcode')
      const page = z.object({ messages: z.array(z.object({ info: z.object({ messageId: z.string().min(1), sessionId: z.string(), role: z.string() }).passthrough(), parts: z.array(z.record(z.string(), z.unknown())) })).max(100) }).parse(result)
      bytes += Buffer.byteLength(JSON.stringify(page))
      if (bytes > 8 * 1024 * 1024 || messages.length + page.messages.length > 2000) throw new Error(t('ZCode 历史超过当前读取上限，请在原客户端查看。'))
      for (const message of page.messages) {
        if (message.info.sessionId !== id || ids.has(message.info.messageId)) throw new Error(t('ZCode 历史返回了不匹配或重复的消息。'))
        ids.add(message.info.messageId); messages.push(message)
      }
      if (page.messages.length < 100) break
      after = page.messages.at(-1)!.info.messageId
    }
    return { thread, messages }
  }
  async read(id: string, cursor?: string, observe?: (paths: string | readonly string[]) => void): Promise<NativeHistoryPage> {
    const { thread, messages } = await this.allMessages(id)
    const items = historyTurns(messages.flatMap(message => zcodeHistoryItems(thread, message)))
    const page = historyPage(thread, items, cursor)
    if (cursor) return page
    const observedAt = Date.now(), tail = record(messages.at(-1)?.info)
    const activity = zcodeTurnActivity(thread, items, observedAt, tail.role === 'assistant' && record(tail.time).completed === undefined)
    const turnIndex = activity ? messages.findIndex(message => record(message.info).messageId === activity.turnId.split(':')[1]) : -1
    const outputTokens = turnIndex < 0 ? 0 : messages.slice(turnIndex).reduce((total, message) =>
      total + (record(message.info).role === 'assistant' ? count(record(record(message.info).tokens).output) ?? 0 : 0), 0)
    const currentWork = activity ? zcodeCurrentWork(items, activity.turnId, observedAt, outputTokens) : null
    // Watching the database wakes the selected transcript; polling remains the fallback.
    observe?.(zcodeSessionDatabase(this.env))
    return { ...page, thread: activity ? { ...page.thread, activity, active: activity.state === 'running' } : page.thread, activity, currentWork }
  }
  /** Text of one history item, re-read so the renderer never supplies message content. */
  async text(id: string, itemId: string): Promise<string | null> {
    const match = /^native:([^:]+):(.+)$/.exec(itemId)
    if (!match) return null
    const { messages } = await this.allMessages(id)
    const message = messages.find(value => record(value.info).messageId === match[1])
    if (!message || !Array.isArray(message.parts)) return null
    const part = message.parts.map(record).find((value, index) => String(value.partId ?? index) === match[2])
    return part?.type === 'text' ? String(part.text ?? '') : null
  }
  async metrics(id: string): Promise<{ usage: SessionUsageUpdate; observedAt: number } | null> {
    const { thread, messages } = await this.allMessages(id)
    return zcodeSessionMetrics(messages, modelId => zcodeBuiltinContextWindow(this.command, modelId), thread.updatedAt)
  }
  async close(): Promise<void> { this.process.kill(); await this.process.closed }
  error(error: unknown): Error { return this.fault ?? (error instanceof z.ZodError ? new Error(t('ZCode 原生历史协议不兼容。')) : error instanceof Error ? error : new Error(t('ZCode 历史读取失败。'))) }
}

export function zcodeSessionMetrics(
  messages: readonly Record<string, unknown>[],
  contextLimitForModel?: (modelId: string) => number | null,
  fallbackObservedAt = 0,
): { usage: SessionUsageUpdate; observedAt: number } | null {
  const entries: SessionTokens[] = []
  let lastInput: number | null = null
  let lastModelId = ''
  let observedAt = fallbackObservedAt
  for (const raw of messages) {
    const info = record(record(raw).info)
    if (info.role !== 'assistant') continue
    const rawTokens = record(info.tokens)
    const inp = count(rawTokens.input)
    const out = count(rawTokens.output)
    if (inp === null || out === null) continue
    const cache = record(rawTokens.cache)
    const cacheRead = count(cache.read) ?? 0
    const cacheWrite = count(cache.write) ?? 0
    const reasoning = count(rawTokens.reasoning) ?? 0
    const rawTotal = count(rawTokens.total)
    const disjoint = cacheRead + cacheWrite > inp
    const allInput = disjoint ? inp + cacheRead + cacheWrite : inp
    const effectiveOut = reasoning > 0 && rawTotal !== null && allInput + out + reasoning === rawTotal
      ? out + reasoning
      : out
    const parsed = tokens(inp, effectiveOut, cacheRead, cacheWrite, disjoint)
    if (!parsed) continue
    if (parsed.total > 0) entries.push(parsed)
    if (parsed.input > 0) {
      lastInput = parsed.input
      const model = record(info.model)
      const modelId = typeof model.modelId === 'string'
        ? model.modelId
        : typeof info.modelID === 'string'
          ? info.modelID
          : typeof info.modelId === 'string'
            ? info.modelId
            : ''
      if (modelId.trim()) lastModelId = modelId.trim()
    }
    const time = record(info.time)
    const completed = typeof time.completed === 'number' && Number.isFinite(time.completed) ? time.completed : 0
    const created = typeof time.created === 'number' && Number.isFinite(time.created) ? time.created : 0
    observedAt = Math.max(observedAt, completed || created)
  }
  const cumulative = sumTokens(entries)
  const limit = lastModelId ? contextLimitForModel?.(lastModelId) ?? null : null
  const currentContext = lastInput !== null ? context(lastInput, limit, 'last-input') : null
  if (!cumulative && !currentContext) return null
  return {
    usage: {
      ...(cumulative ? { tokens: cumulative, scope: 'session' as const } : {}),
      ...(currentContext ? { context: currentContext } : {}),
    },
    observedAt: observedAt || Date.now(),
  }
}

export function zcodeHistoryItems(source: NativeThread, value: unknown): ChatItem[] {
  const message = record(value), info = record(message.info), semantics = record(info.semantics)
  if (semantics.uiVisibility && semantics.uiVisibility !== 'visible') return []
  const result: ChatItem[] = [], base = { sessionId: source.id, runId: '', createdAt: Number(record(info.time).created ?? source.updatedAt), state: 'done' as const }
  // The vendor leaves an in-progress message or part without a completion time.
  const open = info.role === 'assistant' && record(info.time).completed === undefined
  for (const [index, raw] of (Array.isArray(message.parts) ? message.parts : []).entries()) {
    const part = record(raw)
    if (part.sessionId && part.sessionId !== source.id) throw new Error(t('ZCode 历史内容不属于当前会话。'))
    const item: ChatItem = { ...base, id: `native:${info.messageId}:${part.partId ?? index}`, kind: info.role === 'user' ? 'user' : 'assistant', title: '', text: '' }
    // app-server reports tool timing as state.startedAt/completedAt; the stored JSON keeps it under state.time.
    const state = record(part.state), time = record(part.type === 'tool' ? state.time : part.time)
    const startedAt = stamp(part.type === 'tool' ? state.startedAt ?? time.start : time.start), completedAt = stamp(part.type === 'tool' ? state.completedAt ?? time.end : time.end)
    const running = open && (part.type === 'tool' ? state.status === 'running' : startedAt !== undefined && completedAt === undefined)
    if (startedAt !== undefined) item.timing = { startedAt, ...(completedAt !== undefined && completedAt >= startedAt ? { completedAt, durationMs: completedAt - startedAt } : {}) }
    if (part.type === 'text') { item.text = String(part.text ?? ''); if (running) item.state = 'running' }
    else if (part.type === 'reasoning') { item.kind = 'thinking'; item.text = String(part.text ?? ''); if (running) item.state = 'running' }
    else if (part.type === 'tool') {
      item.kind = 'tool'; item.title = String(part.tool ?? t('工具调用')); item.text = typeof state.output === 'string' ? state.output : JSON.stringify(state.error ?? state.input ?? {}, null, 2)
      item.state = state.status === 'error' ? 'error' : running ? 'running' : 'done'
      item.tool = { phase: 'complete', category: /^mcp__/i.test(item.title) ? 'mcp' : TOOL_CATEGORIES[item.title] ?? 'function', ...(running ? { status: 'running' as const } : {}), ...(state.input !== undefined ? { input: JSON.stringify(state.input, null, 2) } : {}), ...(state.output !== undefined || state.error !== undefined ? { output: typeof state.output === 'string' ? state.output : JSON.stringify(state.error ?? state.output, null, 2) } : {}) }
    } else if (part.type === 'file') { item.kind = 'notice'; item.title = String(part.filename ?? t('原生附件')); item.text = String(part.mime ?? t('文件')) }
    else continue
    result.push(item)
  }
  if (info.error) result.push({ ...base, id: `native:${info.messageId}:error`, kind: 'notice', title: t('原生运行错误'), text: String(record(record(info.error).data).message ?? record(info.error).message ?? record(info.error).name ?? t('Agent 请求失败')), state: 'error' })
  return result
}
