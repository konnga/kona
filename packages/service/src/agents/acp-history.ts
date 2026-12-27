import { t } from '@kona/shared/i18n'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess, record, textOf } from './json-process'
import { historyPage, type NativeHistoryReader } from './native-history'
import type { AgentId, ChatItem } from '@kona/shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '@kona/shared/native-history'
import { acpToolDetails, printed } from './tool-presentation'

const sessionSchema = z.object({ sessionId: z.string().min(1), cwd: z.string(), title: z.string().nullable().optional(), updatedAt: z.string().nullable().optional() })
const listSchema = z.object({ sessions: z.array(sessionSchema).max(10000), nextCursor: z.string().max(10000).nullable().optional() })
export class AcpHistory implements NativeHistoryReader {
  readonly process: JsonProcess
  private initialized: Promise<void> | null = null
  private fault: Error | undefined
  private loadingId = ''
  private replay = new AcpReplay('')
  constructor(command: string, private cwd: string, env?: NodeJS.ProcessEnv, private options: { agentId?: AgentId; args?: string[] } = {}) {
    this.process = new JsonProcess(command, options.args ?? ['acp'], cwd, env)
    this.process.on('fault', error => { this.fault = error; this.process.kill() })
    this.process.on('frame', frame => {
      try {
        if (frame.id !== undefined && frame.method) {
          this.process.send({ jsonrpc: '2.0', id: frame.id, ...(frame.method === 'session/request_permission' ? { result: { outcome: { outcome: 'cancelled' } } } : { error: { code: -32601, message: 'History reader cannot execute tools' } }) }); return
        }
        if (frame.method === 'session/update' && this.loadingId && frame.params?.sessionId === this.loadingId) this.replay.accept(frame.params.update)
      } catch (error) { this.fault = error instanceof Error ? error : new Error(t('ACP 历史格式无效')); this.process.kill() }
    })
  }
  private ready(): Promise<void> {
    this.initialized ??= (async () => {
      const init = await this.process.request('initialize', { protocolVersion: 1, clientInfo: { name: 'kona-history', version: '0.1.0' }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
      if (init.protocolVersion !== 1 || init.agentCapabilities?.loadSession !== true || !init.agentCapabilities?.sessionCapabilities?.list) throw new Error(t('此 Agent 未声明 ACP v1 会话列表和历史加载能力。'))
    })()
    return this.initialized
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    await this.ready()
    const root = await realpath(this.cwd)
    const raw = await this.process.request('session/list', { cwd: root, ...(cursor ? { cursor } : {}) })
    const result = listSchema.parse(raw), threads: NativeThread[] = []
    for (const session of result.sessions) {
      if (!await this.matches(session.cwd, root)) continue
      const updatedAt = session.updatedAt ? Date.parse(session.updatedAt) : 0
      const thread: NativeThread = { id: session.sessionId, agentId: this.options.agentId ?? 'antigravity', title: (session.title || t('未命名会话')).slice(0, 200), cwd: session.cwd, createdAt: Number.isFinite(updatedAt) ? updatedAt : 0, updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0, active: false, linkedSessionId: null }
      if (!search || thread.title.toLowerCase().includes(search.trim().toLowerCase())) threads.push(thread)
    }
    return { threads, nextCursor: result.nextCursor ?? null }
  }
  private async matches(path: string, root: string): Promise<boolean> {
    if (path === this.cwd || path === root) return true
    try { return await realpath(path) === root } catch { return false }
  }
  async thread(id: string): Promise<NativeThread> {
    let cursor: string | undefined
    const seen = new Set<string>()
    for (let index = 0; index < 20; index++) {
      const page = await this.list(cursor)
      const found = page.threads.find(thread => thread.id === id)
      if (found) return found
      if (!page.nextCursor) throw new Error(t('原生会话不存在或不属于所选目录。'))
      if (seen.has(page.nextCursor)) throw new Error(t('Agent 返回了重复的会话分页位置。'))
      seen.add(page.nextCursor); cursor = page.nextCursor
    }
    throw new Error(t('原生会话列表超过当前检索上限，请在 Agent 中查找该会话。'))
  }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const thread = await this.thread(id)
    this.loadingId = id; this.replay = new AcpReplay(id)
    try {
      const result = await this.process.request('session/load', { sessionId: id, cwd: thread.cwd, mcpServers: [] })
      if (result.sessionId && result.sessionId !== id) throw new Error(t('Agent 返回了不同的会话，已停止读取。'))
      if (this.fault) throw this.fault
      return historyPage(thread, this.replay.items(thread.updatedAt), cursor)
    } finally { this.loadingId = '' }
  }
  async close(): Promise<void> { this.loadingId = ''; this.process.kill(); await this.process.closed }
  error(error: unknown): Error {
    if (this.fault) return this.fault
    if (error instanceof z.ZodError) return new Error(t('ACP 原生历史接口格式不兼容。'))
    return error instanceof Error ? error : new Error(t('读取 ACP 原生历史失败。'))
  }
}

export class AcpReplay {
  private values = new Map<string, ChatItem>()
  private group = ''
  private count = 0
  private bytes = 0
  constructor(private id: string) {}
  accept(raw: unknown): void {
    const update = record(raw), type = String(update.sessionUpdate ?? '')
    this.bytes += Buffer.byteLength(JSON.stringify(raw) ?? '')
    if (this.bytes > 8 * 1024 * 1024 || this.values.size > 20000) throw new Error(t('ACP 历史重放超过当前读取上限，请在原 Agent 中查看。'))
    const base = { sessionId: this.id, runId: '', createdAt: 0, state: 'done' as const }
    if (['user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk'].includes(type)) {
      const kind = type === 'user_message_chunk' ? 'user' : type === 'agent_thought_chunk' ? 'thinking' : 'assistant'
      const group = `${kind}:${update.messageId ?? ''}`
      if (this.group !== group) { this.group = group; this.count++ }
      const key = update.messageId ? `${kind}:${update.messageId}` : `chunk:${this.count}`, previous = this.values.get(key)
      const content = record(update.content), chunk = content.type === 'text' ? String(content.text ?? '') : `[${content.type ?? t('非文本内容')}]`
      this.values.set(key, { ...base, id: `native:${key}`, kind, title: '', text: (previous?.text ?? '') + chunk })
    } else if (type === 'tool_call' || type === 'tool_call_update') {
      this.group = ''
      if (typeof update.toolCallId !== 'string') throw new Error(t('ACP 工具历史缺少标识。'))
      const key = `tool:${update.toolCallId}`, previous = this.values.get(key)
      const contents = Array.isArray(update.content) ? update.content.map((value: unknown) => record(value).content ?? value) : []
      const text = update.rawOutput !== undefined ? printed(update.rawOutput) : update.rawInput !== undefined ? printed(update.rawInput) : textOf(contents) || previous?.text || ''
      const tool = acpToolDetails(update, previous?.tool)
      this.values.set(key, { ...base, id: `native:${key}`, kind: 'tool', title: String(update.title ?? previous?.title ?? t('工具调用')), text, tool, state: update.status === undefined ? previous?.state ?? 'pending' : ['failed', 'cancelled'].includes(update.status) ? 'error' : update.status === 'completed' ? 'done' : 'pending' })
    }
  }
  items(createdAt: number): ChatItem[] { return [...this.values.values()].map(item => ({ ...item, createdAt })) }
}
