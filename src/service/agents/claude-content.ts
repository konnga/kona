import { randomUUID } from 'node:crypto'
import { record, textOf, type Frame } from './json-process'
import type { DriverItem } from './driver'

interface Block { key: string; type: string; kind: 'assistant' | 'thinking' | 'tool'; title: string; text: string; final: boolean; stopped: boolean }
interface Message { blocks: Map<number, Block>; next: number }

/** Claude sends one assistant envelope per completed content block, often with
 * the same message.id. Reconcile by stream index, not the envelope's local index. */
export class ClaudeContent {
  private streams = new Map<string, string>()
  private messages = new Map<string, Message>()
  private seen = new Set<string>()
  sawText = false
  constructor(private emit: (item: DriverItem) => void) {}
  private scope(frame: Frame): string { return String(frame.parent_tool_use_id ?? 'main') }
  private message(id: string): Message {
    let state = this.messages.get(id)
    if (!state) { state = { blocks: new Map(), next: 0 }; this.messages.set(id, state) }
    return state
  }
  private block(id: string, index: number, value: Frame): Block | null {
    const kind = value.type === 'tool_use' ? 'tool' : value.type === 'thinking' ? 'thinking' : value.type === 'text' ? 'assistant' : null
    if (!kind) return null
    return { key: kind === 'tool' ? `tool:${String(value.id)}` : `${id}:${index}`, type: String(value.type), kind, title: kind === 'tool' ? String(value.name ?? '工具') : '', text: kind === 'tool' ? '' : textOf(value.text ?? value.thinking), final: false, stopped: false }
  }
  private publish(block: Block, complete: boolean): void {
    if (block.kind === 'assistant' && block.text) this.sawText = true
    this.emit({ key: block.key, kind: block.kind, title: block.title, text: block.text, state: complete && block.kind !== 'tool' ? 'done' : 'running', ...(block.kind === 'tool' ? { tool: { id: block.key.slice(5), phase: 'complete' as const, input: block.text, status: 'running' as const } } : {}) })
  }
  stream(frame: Frame): void {
    const event = record(frame.event), scope = this.scope(frame)
    if (event.type === 'message_start') {
      const id = `${scope}:${String(record(event.message).id ?? randomUUID())}`
      this.streams.set(scope, id); this.message(id); return
    }
    const id = this.streams.get(scope)
    if (!id || !Number.isSafeInteger(event.index) || event.index < 0) return
    const message = this.message(id), index = Number(event.index)
    if (event.type === 'content_block_start') {
      const block = this.block(id, index, record(event.content_block))
      if (block) { message.blocks.set(index, block); message.next = Math.max(message.next, index + 1); if (block.text || block.kind === 'tool') this.publish(block, false) }
    } else if (event.type === 'content_block_delta') {
      const block = message.blocks.get(index), delta = record(event.delta)
      if (block && !block.final) { block.text += textOf(delta.text ?? delta.thinking ?? delta.partial_json); this.publish(block, false) }
    } else if (event.type === 'content_block_stop') {
      const block = message.blocks.get(index)
      if (block) { block.stopped = true; this.publish(block, true) }
    }
  }
  assistant(frame: Frame): void {
    if (typeof frame.uuid === 'string') {
      const uuid = `${this.scope(frame)}:${frame.uuid}`
      if (this.seen.has(uuid)) return
      this.seen.add(uuid)
    }
    const value = record(frame.message), scope = this.scope(frame)
    const id = value.id ? `${scope}:${String(value.id)}` : this.streams.get(scope) ?? `${scope}:${randomUUID()}`
    const message = this.message(id), content: Frame[] = Array.isArray(value.content) ? value.content.map(record) : []
    for (const [localIndex, raw] of content.entries()) {
      if (!['text', 'thinking', 'tool_use'].includes(raw.type)) continue
      let index: number | undefined
      if (content.length > 1) index = localIndex
      else {
        // The next not-yet-finalized stream block supplies the global index,
        // including identical text blocks and interleaved subagent messages.
        const candidates = [...message.blocks].filter(([, block]) => !block.final && block.type === raw.type && (raw.type !== 'tool_use' || block.key === `tool:${raw.id}`))
        index = candidates.find(([, block]) => block.stopped)?.[0] ?? candidates[0]?.[0]
        if (index === undefined && value.stop_reason != null) index = [...message.blocks].find(([, block]) => block.type === raw.type && (raw.type === 'tool_use' ? block.key === `tool:${raw.id}` : block.text === textOf(raw.text ?? raw.thinking)))?.[0]
      }
      index ??= message.next++
      const block = this.block(id, index, raw)
      if (!block) continue
      if (block.kind === 'tool') block.text = JSON.stringify(raw.input ?? {}, null, 2)
      block.final = true; block.stopped = true
      message.blocks.set(index, block); message.next = Math.max(message.next, index + 1)
      this.publish(block, true)
    }
  }
}

export function claudeRetryDetail(frame: Frame): string {
  const parts = [Number.isSafeInteger(frame.attempt) ? `第 ${frame.attempt} 次重试` : '模型请求正在重试']
  if (Number.isInteger(frame.error_status) && frame.error_status >= 100 && frame.error_status <= 599) parts.push(`HTTP ${frame.error_status}`)
  else if (frame.error_status === null) parts.push('未收到 HTTP 响应')
  if (Number.isFinite(frame.retry_delay_ms) && frame.retry_delay_ms >= 0 && frame.retry_delay_ms < 3600000) parts.push(`约 ${Math.ceil(frame.retry_delay_ms / 1000)} 秒后重试`)
  return parts.join('；') + '。可停止本次运行。'
}
