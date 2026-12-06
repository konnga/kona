import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { JsonProcess, record, textOf } from './json-process'
import { DSH_HISTORY_PLUGIN } from './dsh-history-plugin'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import type { ChatItem } from '../../shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '../../shared/native-history'

const infoSchema = z.object({ id: z.string().min(1), cwd: z.string(), title: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite() })
const thread = (value: unknown): NativeThread => ({ ...infoSchema.parse(value), agentId: 'dsh', active: false, linkedSessionId: null })
export class DshHistory implements NativeHistoryReader {
  private process: JsonProcess | undefined
  private initializing: Promise<JsonProcess> | null = null
  private directory: string | undefined
  private closing = false
  constructor(private command: string, private cwd: string, private env?: NodeJS.ProcessEnv) {}
  private ready(): Promise<JsonProcess> {
    if (this.closing) return Promise.reject(new Error('历史读取已关闭。'))
    this.initializing ??= (async () => {
      this.directory = await mkdtemp(join(tmpdir(), 'kona-dsh-history-'))
      const plugin = join(this.directory, 'history.mjs'), patch = join(this.directory, 'read.yml')
      await writeFile(plugin, DSH_HISTORY_PLUGIN, { mode: 0o600 })
      await writeFile(patch, JSON.stringify([{ id: 'acp', disabled: true }, { insert: [{ id: 'kona-native-history', name: plugin }] }]), { mode: 0o600 })
      if (this.closing) throw new Error('历史读取已关闭。')
      this.process = new JsonProcess(this.command, ['--profile', 'acp', '--patch', patch], this.cwd, this.env)
      this.process.on('fault', () => this.process?.kill())
      return this.process
    })()
    return this.initializing
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const offset = listOffset(cursor), process = await this.ready()
    const result = z.object({ sessions: z.array(infoSchema).max(30), more: z.boolean() }).parse(await process.request('list', { offset, ...(search?.trim() ? { search: search.trim() } : {}) }))
    return { threads: result.sessions.map(thread), nextCursor: result.more ? String(offset + 30) : null }
  }
  async thread(id: string): Promise<NativeThread> {
    const result = thread((await (await this.ready()).request('info', { nativeId: id })).info)
    if (result.id !== id) throw new Error('DeepSeek Harness 返回了不同的原生会话。')
    return result
  }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const result = await (await this.ready()).request('messages', { nativeId: id }), source = thread(result.info)
    if (source.id !== id) throw new Error('DeepSeek Harness 返回了不同的原生会话。')
    const events = z.array(z.object({ seq: z.number().int().nonnegative(), time: z.number().finite(), type: z.string() }).passthrough()).max(20000).parse(result.events)
    return historyPage(source, events.flatMap(event => dshHistoryItems(source, event)), cursor)
  }
  async close(): Promise<void> { this.closing = true; try { await this.initializing } catch {} this.process?.kill(); await this.process?.closed; if (this.directory) await rm(this.directory, { recursive: true, force: true }) }
  error(error: unknown): Error { return error instanceof z.ZodError ? new Error('DeepSeek Harness 原生历史格式不兼容。') : error instanceof Error ? error : new Error('DeepSeek Harness 原生历史读取失败。') }
}

export function dshHistoryItems(source: NativeThread, raw: unknown): ChatItem[] {
  const event = record(raw), key = `native:event:${event.seq}`
  const base = { sessionId: source.id, runId: '', createdAt: Number(event.time), state: 'done' as const }
  if (event.type === 'turn/end') return [{ ...base, id: key, kind: 'notice', title: event.reason === 'aborted' ? '已停止' : '原生任务未完成', text: String(event.text || event.reason || ''), state: event.reason === 'error' ? 'error' : 'done' }]
  if (event.type === 'tool/result') return [{ ...base, id: key, kind: 'tool', title: '工具结果', text: textOf(event.content), state: event.isError ? 'error' : 'done' }]
  if (!['user/message', 'assistant/message'].includes(event.type)) return []
  return (Array.isArray(event.content) ? event.content : []).map((raw, index) => {
    const block = record(raw), human = event.type === 'user/message' && ['user', 'user-rpc'].includes(event.source)
    const item: ChatItem = { ...base, id: `${key}:${index}`, kind: human ? 'user' : event.type === 'assistant/message' ? 'assistant' : 'notice', title: human || event.type === 'assistant/message' ? '' : '原生上下文', text: '' }
    if (block.type === 'text') item.text = String(block.text ?? '')
    else if (block.type === 'reasoning') { item.kind = 'thinking'; item.text = String(block.text ?? '') }
    else if (block.type === 'tool-call') { item.kind = 'tool'; item.title = String(block.name ?? '工具调用'); item.text = String(block.arguments ?? '') }
    else { item.kind = 'notice'; item.title = String(block.type ?? '原生内容'); item.text = '此内容请在 DeepSeek Harness 原生会话中查看。' }
    if (event.interrupted) item.title ||= '已中断的回复'
    return item
  })
}
