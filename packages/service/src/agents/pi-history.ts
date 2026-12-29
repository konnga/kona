import { t } from '@kona/shared/i18n'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { JsonProcess, record, textOf } from './json-process'
import { nodeExecPath } from '../node-exec'
import { piSdkEntry } from './pi-sdk'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import type { ChatItem } from '@kona/shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '@kona/shared/native-history'

const infoSchema = z.object({ id: z.string().min(1), sessionId: z.string(), cwd: z.string(), title: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite() })
const thread = (value: unknown): NativeThread => ({ ...infoSchema.parse(value), agentId: 'pi', active: false, linkedSessionId: null })
export class PiHistory implements NativeHistoryReader {
  private process: JsonProcess | undefined
  private initializing: Promise<JsonProcess> | null = null
  private closing = false
  constructor(private command: string, private cwd: string, private env?: NodeJS.ProcessEnv) {}
  private ready(): Promise<JsonProcess> {
    if (this.closing) return Promise.reject(new Error(t('历史读取已关闭。')))
    this.initializing ??= (async () => {
      const sdk = await piSdkEntry(this.command)
      if (this.closing) throw new Error(t('历史读取已关闭。'))
      const source = import.meta.url.endsWith('.ts')
      const path = fileURLToPath(new URL(source ? './pi-history-worker.ts' : './pi-history-worker.js', import.meta.url))
      this.process = new JsonProcess(nodeExecPath(), ['--max-old-space-size=256', ...(source ? ['--import', import.meta.resolve('tsx')] : []), path], this.cwd, { ...this.env, KONA_PI_HISTORY_SDK: sdk, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) })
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
  async thread(id: string): Promise<NativeThread> { return thread((await (await this.ready()).request('info', { nativeId: id })).info) }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const result = await (await this.ready()).request('messages', { nativeId: id })
    const source = thread(result.info)
    const entries = z.array(z.object({ sourceIndex: z.number().int().nonnegative(), type: z.string() }).passthrough()).max(20000).parse(result.entries)
    return historyPage(source, entries.flatMap(entry => piHistoryItems(source, entry)), cursor)
  }
  async close(): Promise<void> { this.closing = true; try { await this.initializing } catch {} this.process?.kill(); await this.process?.closed }
  error(error: unknown): Error { return error instanceof z.ZodError ? new Error(t('Pi 原生历史格式不兼容。')) : error instanceof Error ? error : new Error(t('Pi 原生历史读取失败。')) }
}

export function piHistoryItems(source: NativeThread, raw: unknown): ChatItem[] {
  const entry = record(raw), message = record(entry.message)
  const time = Date.parse(String(entry.timestamp ?? '')), base = { sessionId: source.id, runId: '', createdAt: Number.isFinite(time) ? time : source.updatedAt, state: 'done' as const }
  const key = `native:entry:${entry.sourceIndex}`
  if (entry.type !== 'message') {
    if (entry.type === 'compaction' || entry.type === 'branch_summary') return [{ ...base, id: key, kind: 'notice', title: entry.type === 'compaction' ? t('上下文整理') : t('分支摘要'), text: String(entry.summary ?? '') }]
    return []
  }
  if (message.role === 'system') return []
  if (message.role === 'toolResult') return [{ ...base, id: key, kind: 'tool', title: String(message.toolName ?? t('工具结果')), text: textOf(message.content), state: message.isError ? 'error' : 'done', tool: { phase: 'result', ...(typeof message.toolCallId === 'string' && message.toolCallId ? { id: message.toolCallId } : {}) } }]
  const blocks = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : Array.isArray(message.content) ? message.content : []
  return blocks.map((raw, index) => {
    const block = record(raw), item: ChatItem = { ...base, id: `${key}:${index}`, kind: message.role === 'user' ? 'user' : message.role === 'assistant' ? 'assistant' : 'notice', title: '', text: '' }
    if (block.type === 'text') item.text = String(block.text ?? '')
    else if (block.type === 'thinking') { item.kind = 'thinking'; item.text = String(block.thinking ?? '') }
    else if (block.type === 'toolCall') { item.kind = 'tool'; item.title = String(block.name ?? t('工具调用')); item.text = JSON.stringify(block.arguments ?? {}, null, 2); item.state = 'pending'; item.tool = { phase: 'call', ...(typeof block.id === 'string' && block.id ? { id: block.id } : {}) } }
    else { item.kind = 'notice'; item.title = String(block.type ?? t('原生内容')); item.text = t('此类型的原生内容暂未提供专用展示。') }
    return item
  })
}
