import { t } from '@kona/shared/i18n'
import { outputSample, tokens } from '../session-usage'
import type { OutputSample, SessionTokens } from '@kona/shared/session-metrics'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { JsonProcess, record, textOf } from './json-process'
import { DSH_HISTORY_PLUGIN } from './dsh-history-plugin'
import { historyPage, listOffset, type NativeHistoryReader } from './native-history'
import type { ChatItem } from '@kona/shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '@kona/shared/native-history'

const infoSchema = z.object({ id: z.string().min(1), cwd: z.string(), title: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite() })
const thread = (value: unknown): NativeThread => ({ ...infoSchema.parse(value), agentId: 'dsh', active: false, linkedSessionId: null })
export class DshHistory implements NativeHistoryReader {
  private process: JsonProcess | undefined
  private initializing: Promise<JsonProcess> | null = null
  private directory: string | undefined
  private closing = false
  constructor(private command: string, private cwd: string, private env?: NodeJS.ProcessEnv) {}
  private ready(): Promise<JsonProcess> {
    if (this.closing) return Promise.reject(new Error(t('历史读取已关闭。')))
    this.initializing ??= (async () => {
      this.directory = await mkdtemp(join(tmpdir(), 'kona-dsh-history-'))
      const plugin = join(this.directory, 'history.mjs'), patch = join(this.directory, 'read.yml')
      await writeFile(plugin, DSH_HISTORY_PLUGIN, { mode: 0o600 })
      await writeFile(patch, JSON.stringify([{ id: 'acp', disabled: true }, { insert: [{ id: 'kona-native-history', name: plugin }] }]), { mode: 0o600 })
      if (this.closing) throw new Error(t('历史读取已关闭。'))
      this.process = new JsonProcess(this.command, ['--profile', 'acp', '--patch', patch], this.cwd, this.env)
      this.process.on('fault', () => this.process?.kill())
      return this.process
    })()
    return this.initializing
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    const offset = listOffset(cursor), process = await this.ready()
    const result = z.object({ sessions: z.array(infoSchema).max(30), more: z.boolean(), nextOffset: z.number().int().nonnegative().optional() }).parse(await process.request('list', { offset, ...(search?.trim() ? { search: search.trim() } : {}) }))
    return { threads: result.sessions.map(thread), nextCursor: result.more ? String(result.nextOffset ?? offset + 30) : null }
  }
  async thread(id: string): Promise<NativeThread> {
    const result = thread((await (await this.ready()).request('info', { nativeId: id })).info)
    if (result.id !== id) throw new Error(t('DeepSeek Harness 返回了不同的原生会话。'))
    return result
  }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const result = await (await this.ready()).request('messages', { nativeId: id }), source = thread(result.info)
    if (source.id !== id) throw new Error(t('DeepSeek Harness 返回了不同的原生会话。'))
    const events = z.array(z.object({ seq: z.number().int().nonnegative(), time: z.number().finite(), type: z.string() }).passthrough()).max(20000).parse(result.events)
    return historyPage(source, events.flatMap(event => dshHistoryItems(source, event)), cursor)
  }
  async turnMetrics(id: string): Promise<{ turns: number; last: { id: string; endedAt: number; durationMs: number; decode?: OutputSample; tokens: SessionTokens | null } | null }> {
    const result = await (await this.ready()).request('turn-metrics', { nativeId: id }, 'rpc', 5000), source = thread(result.info)
    if (source.id !== id) throw new Error(t('DeepSeek Harness 返回了不同的原生会话。'))
    const value = z.object({ turns: z.number().int().nonnegative(), last: z.object({ id: z.string().min(1), endedAt: z.number().finite(), durationMs: z.number().finite().nonnegative(), decode: z.unknown().optional(), tokens: z.unknown().optional() }).nullable() }).parse(result)
    const raw = record(value.last?.tokens)
    const decode = nativeDecode(value.last?.decode)
    return { turns: value.turns, last: value.last ? { id: value.last.id, endedAt: value.last.endedAt, durationMs: value.last.durationMs, ...(decode ? { decode } : {}), tokens: tokens(raw.input, raw.output, raw.cacheRead, raw.cacheWrite, false, raw.total) } : null }
  }
  async metrics(id: string): Promise<{ tokens: SessionTokens; decode?: OutputSample } | null> {
    const result = await (await this.ready()).request('metrics', { nativeId: id }), source = thread(result.info)
    if (source.id !== id) throw new Error(t('DeepSeek Harness 返回了不同的原生会话。'))
    const rows = z.array(z.record(z.string(), z.number())).max(20000).parse(result.usage)
    if (!rows.length) return null
    let input = 0, output = 0, read = 0, write = 0
    for (const value of rows) {
      const usage = tokens(value.inputTokens, value.outputTokens, value.cacheReadTokens, value.cacheWriteTokens, true, value.totalTokens)
      if (!usage) throw new Error(t('DeepSeek Harness token 统计格式不兼容。'))
      input += usage.input; output += usage.output; read += usage.cacheRead ?? 0; write += usage.cacheWrite ?? 0
    }
    const total = tokens(input, output, read, write), decode = nativeDecode(result.decode)
    return total ? { tokens: total, ...(decode ? { decode } : {}) } : null
  }
  async close(): Promise<void> { this.closing = true; try { await this.initializing } catch {} this.process?.kill(); await this.process?.closed; if (this.directory) await rm(this.directory, { recursive: true, force: true }) }
  error(error: unknown): Error { return error instanceof z.ZodError ? new Error(t('DeepSeek Harness 原生历史格式不兼容。')) : error instanceof Error ? error : new Error(t('DeepSeek Harness 原生历史读取失败。')) }
}

export function dshHistoryItems(source: NativeThread, raw: unknown): ChatItem[] {
  const event = record(raw), key = `native:event:${event.seq}`
  const base = { sessionId: source.id, runId: '', ...(typeof event.turnId === 'string' ? { turnId: event.turnId } : {}), createdAt: Number(event.time), state: 'done' as const }
  if (event.type === 'turn/end') return [{ ...base, id: key, kind: 'notice', presentation: 'turn-end', ...(event.turnId && ['completed', 'error', 'aborted', 'interrupted'].includes(event.reason) ? { turn: { status: event.reason === 'completed' ? 'completed' as const : event.reason === 'error' ? 'failed' as const : event.reason === 'interrupted' ? 'unknown' as const : 'cancelled' as const, ...(Number.isFinite(event.durationMs) ? { durationMs: Number(event.durationMs) } : {}), endedAt: Number(event.endedAt ?? event.time), ...nativeTurnUsage(event.tokens, event.decode), ...(event.fileChangesUnavailable ? { fileChangesUnavailable: true } : {}) } } : {}), title: event.reason === 'completed' ? t('本轮完成') : event.reason === 'aborted' ? t('已停止') : event.reason === 'interrupted' ? t('原生历史尚未记录轮次结束') : event.reason === 'error' ? t('本轮失败') : t('原生任务未完成'), text: String(event.text || (event.reason === 'completed' ? '' : event.reason) || ''), state: event.reason === 'error' ? 'error' : 'done' }]
  if (event.type === 'tool/result') {
    const unknown = ['TOOL_OUTCOME_UNKNOWN', 'TOOL_NOT_STARTED'].includes(event.errorCode)
    return [{ ...base, id: key, kind: 'tool', title: t('工具结果'), text: textOf(event.content), state: unknown ? 'pending' : event.isError ? 'error' : 'done', tool: { phase: 'result', ...(unknown ? { status: 'unknown' as const } : {}), ...(typeof event.callId === 'string' && event.callId ? { id: event.callId } : {}) } }]
  }
  if (!['user/message', 'assistant/message'].includes(event.type)) return []
  return (Array.isArray(event.content) ? event.content : []).map((raw, index) => {
    const block = record(raw), human = event.type === 'user/message' && ['user', 'user-rpc'].includes(event.source)
    const item: ChatItem = { ...base, id: `${key}:${index}`, kind: human ? 'user' : event.type === 'assistant/message' ? 'assistant' : 'notice', title: human || event.type === 'assistant/message' ? '' : t('原生上下文'), text: '' }
    if (block.type === 'text') { item.text = String(block.text ?? ''); if (!human && event.type === 'user/message') item.presentation = 'context' }
    else if (block.type === 'reasoning') { item.kind = 'thinking'; item.text = String(block.text ?? '') }
    else if (block.type === 'tool-call') { item.kind = 'tool'; item.title = String(block.name ?? t('工具调用')); item.text = typeof block.arguments === 'string' ? block.arguments : JSON.stringify(block.arguments ?? {}, null, 2); item.state = 'pending'; item.tool = { phase: 'call', ...(typeof block.id === 'string' && block.id ? { id: block.id } : {}) } }
    else { item.kind = 'notice'; item.presentation = 'unsupported'; item.title = String(block.type ?? t('原生内容')); item.text = t('此类型的原生内容尚未读取，请在 DeepSeek Harness 中查看。') }
    if (event.interrupted) item.title ||= t('已中断的回复')
    return item
  })
}

function nativeDecode(raw: unknown) {
  const value = record(raw)
  return outputSample(value.output, value.durationMs)
}
function nativeTurnUsage(raw: unknown, sample: unknown) {
  const decode = nativeDecode(sample)
  const value = record(raw), usage = tokens(value.input, value.output, value.cacheRead, value.cacheWrite, false, value.total)
  return { ...(decode ? { decode } : {}), ...(usage ? { tokens: usage, tokenScope: 'main' as const } : {}) }
}
