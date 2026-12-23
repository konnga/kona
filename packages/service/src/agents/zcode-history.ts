import { t } from '@kona/shared/i18n'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess, record } from './json-process'
import { zcodeBuiltinContextWindow, zcodeLaunchSpec } from './zcode'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import { context, count, sumTokens, tokens } from '../session-usage'
import type { ChatItem } from '@kona/shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '@kona/shared/native-history'
import type { SessionTokens, SessionUsageUpdate } from '@kona/shared/session-metrics'

const summarySchema = z.object({ sessionId: z.string().min(1), title: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite(), status: z.string(), sessionKind: z.string(), workspace: z.object({ workspacePath: z.string() }) })
const listSchema = z.object({ sessions: z.array(summarySchema).max(1001) })
const toThread = (value: z.infer<typeof summarySchema>): NativeThread => ({ id: value.sessionId, agentId: 'zcode', title: (value.title || t('未命名会话')).slice(0, 200), cwd: value.workspace.workspacePath, createdAt: value.createdAt, updatedAt: value.updatedAt, active: value.status === 'running', linkedSessionId: null })

/** Cold native reads only. Do not use session/read, which requires a live app. */
export class ZcodeHistory implements NativeHistoryReader {
  readonly process: JsonProcess
  private fault: Error | undefined
  constructor(private command: string, private cwd: string, env?: NodeJS.ProcessEnv) {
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
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const { thread, messages } = await this.allMessages(id)
    return historyPage(thread, messages.flatMap(message => zcodeHistoryItems(thread, message)), cursor)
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
  for (const [index, raw] of (Array.isArray(message.parts) ? message.parts : []).entries()) {
    const part = record(raw)
    if (part.sessionId && part.sessionId !== source.id) throw new Error(t('ZCode 历史内容不属于当前会话。'))
    const item: ChatItem = { ...base, id: `native:${info.messageId}:${part.partId ?? index}`, kind: info.role === 'user' ? 'user' : 'assistant', title: '', text: '' }
    if (part.type === 'text') item.text = String(part.text ?? '')
    else if (part.type === 'reasoning') { item.kind = 'thinking'; item.text = String(part.text ?? '') }
    else if (part.type === 'tool') {
      const state = record(part.state)
      item.kind = 'tool'; item.title = String(part.tool ?? t('工具调用')); item.text = typeof state.output === 'string' ? state.output : JSON.stringify(state.error ?? state.input ?? {}, null, 2); item.state = state.status === 'error' ? 'error' : 'done'
      item.tool = { phase: 'complete', ...(state.input !== undefined ? { input: JSON.stringify(state.input, null, 2) } : {}), ...(state.output !== undefined || state.error !== undefined ? { output: typeof state.output === 'string' ? state.output : JSON.stringify(state.error ?? state.output, null, 2) } : {}) }
    } else if (part.type === 'file') { item.kind = 'notice'; item.title = String(part.filename ?? t('原生附件')); item.text = String(part.mime ?? t('文件')) }
    else continue
    result.push(item)
  }
  if (info.error) result.push({ ...base, id: `native:${info.messageId}:error`, kind: 'notice', title: t('原生运行错误'), text: String(record(record(info.error).data).message ?? record(info.error).message ?? record(info.error).name ?? t('Agent 请求失败')), state: 'error' })
  return result
}
