import { fileURLToPath } from 'node:url'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess, record, textOf } from './json-process'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import type { ChatItem } from '../../shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '../../shared/native-history'

const infoSchema = z.object({ sessionId: z.uuid(), summary: z.string(), cwd: z.string().optional(), lastModified: z.number().finite(), createdAt: z.number().finite().optional(), archived: z.boolean().optional() })
function toThread(info: z.infer<typeof infoSchema>): NativeThread {
  if (!info.cwd) throw new Error('Claude 未记录会话目录，无法安全关联。')
  return { id: info.sessionId, agentId: 'claude', title: (info.summary || '未命名会话').slice(0, 200), cwd: info.cwd, createdAt: info.createdAt ?? info.lastModified, updatedAt: info.lastModified, active: false, linkedSessionId: null }
}

export class ClaudeHistory implements NativeHistoryReader {
  readonly process: JsonProcess
  private fault: Error | undefined
  constructor(private cwd: string, env?: NodeJS.ProcessEnv) {
    const source = import.meta.url.endsWith('.ts')
    const worker = fileURLToPath(new URL(source ? './claude-history-worker.ts' : './claude-history-worker.js', import.meta.url))
    this.process = new JsonProcess(process.execPath, ['--max-old-space-size=256', ...(source ? ['--import', import.meta.resolve('tsx')] : []), worker], cwd, { ...env, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) })
    this.process.on('fault', error => { this.fault = error; this.process.kill() })
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const offset = listOffset(cursor)
    const raw = await this.process.request('list', { offset })
    const result = z.object({ sessions: z.array(infoSchema).max(30), more: z.boolean() }).parse(raw)
    const threads: NativeThread[] = []
    for (const info of result.sessions) {
      if (!info.cwd || info.archived || !await this.matches(info.cwd)) continue
      const thread = toThread(info)
      if (!search || thread.title.toLowerCase().includes(search.trim().toLowerCase())) threads.push(thread)
    }
    return { threads, nextCursor: result.more ? String(offset + 30) : null }
  }
  private async matches(path: string): Promise<boolean> { try { return await realpath(path) === await realpath(this.cwd) } catch { return false } }
  async thread(id: string): Promise<NativeThread> {
    const info = infoSchema.parse((await this.process.request('info', { sessionId: id })).info)
    if (info.sessionId !== id || !info.cwd || !await this.matches(info.cwd)) throw new Error('原生会话不属于所选目录。')
    return toThread(info)
  }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const raw = await this.process.request('messages', { sessionId: id })
    const info = infoSchema.parse(raw.info)
    if (info.sessionId !== id || !info.cwd || !await this.matches(info.cwd)) throw new Error('原生会话不属于所选目录。')
    const thread = toThread(info)
    const messages = z.array(z.object({ type: z.enum(['user', 'assistant', 'system']), uuid: z.string(), session_id: z.string(), message: z.unknown().optional(), timestamp: z.string().optional() })).max(20000).parse(raw.messages)
    if (messages.some(message => message.session_id !== id)) throw new Error('Claude 历史包含不匹配的会话标识。')
    return historyPage(thread, messages.flatMap(message => claudeHistoryItems(thread, message)), cursor)
  }
  async close(): Promise<void> { this.process.kill(); await this.process.closed }
  error(error: unknown): Error {
    if (this.fault) return this.fault
    if (error instanceof z.ZodError) return new Error('Claude 原生历史格式不兼容。')
    return error instanceof Error ? error : new Error('读取 Claude 历史失败。')
  }
}

export function claudeHistoryItems(thread: NativeThread, input: { type: 'user' | 'assistant' | 'system'; uuid: string; message?: unknown; timestamp?: string | undefined }): ChatItem[] {
  const message = record(input.message), content = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : Array.isArray(message.content) ? message.content : []
  const parsedTime = typeof input.timestamp === 'string' ? Date.parse(input.timestamp) : NaN
  const base = { sessionId: thread.id, runId: '', createdAt: Number.isFinite(parsedTime) ? parsedTime : thread.updatedAt, state: 'done' as const }
  if (input.type === 'system') {
    const text = textOf(message.content) || String(message.subtype ?? '')
    return text ? [{ ...base, id: `native:${input.uuid}`, kind: 'notice', title: '原生系统记录', text }] : []
  }
  const role = input.type
  return content.map((raw, index) => {
    const block = record(raw), item: ChatItem = { ...base, id: `native:${input.uuid}:${index}`, kind: role, title: '', text: '' }
    if (block.type === 'text') item.text = String(block.text ?? '')
    else if (block.type === 'thinking') { item.kind = 'thinking'; item.text = String(block.thinking ?? '') }
    else if (block.type === 'tool_use') { item.kind = 'tool'; item.title = String(block.name ?? '工具调用'); item.text = JSON.stringify(block.input ?? {}, null, 2); item.state = 'pending'; item.tool = { phase: 'call', ...(typeof block.id === 'string' && block.id ? { id: block.id } : {}) } }
    else if (block.type === 'tool_result') { item.kind = 'tool'; item.title = '工具结果'; item.text = textOf(block.content); item.state = block.is_error ? 'error' : 'done'; item.tool = { phase: 'result', ...(typeof block.tool_use_id === 'string' && block.tool_use_id ? { id: block.tool_use_id } : {}) } }
    else { item.kind = 'notice'; item.title = String(block.type ?? '原生内容'); item.text = '此类型的原生内容暂未提供专用展示。' }
    return item
  })
}
