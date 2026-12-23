import { t, intlLocale } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import { record, textOf, type Frame } from './json-process'
import type { DriverItem } from './driver'
import type { ConversationAgent } from '@kona/shared/conversation-details'
import { buildClaudeSubagentAgent, claudeToolPresentation } from './claude-presentation'

interface Block { key: string; type: string; kind: 'assistant' | 'thinking' | 'tool'; title: string; text: string; final: boolean; stopped: boolean; rawInput?: unknown }
interface Message { blocks: Map<number, Block>; next: number }
interface TrackedTool { name: string; rawInput?: unknown; startedAt: number; agent?: ConversationAgent }

/** Claude sends one assistant envelope per completed content block, often with
 * the same message.id. Reconcile by stream index, not the envelope's local index. */
export class ClaudeContent {
  private streams = new Map<string, string>()
  private messages = new Map<string, Message>()
  private seen = new Set<string>()
  private tools = new Map<string, TrackedTool>()
  private taskToTool = new Map<string, string>()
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
    return {
      key: kind === 'tool' ? `tool:${String(value.id)}` : `${id}:${index}`,
      type: String(value.type),
      kind,
      title: kind === 'tool' ? String(value.name ?? t('工具')) : kind === 'thinking' ? t('思考过程') : '',
      text: kind === 'tool' ? '' : textOf(value.text ?? value.thinking),
      final: false,
      stopped: false,
      ...(kind === 'tool' && value.input !== undefined ? { rawInput: value.input } : {}),
    }
  }
  private parsePartialToolInput(partial: string): Record<string, unknown> | undefined {
    const keys = ['file_path', 'path', 'notebook_path', 'command', 'description', 'pattern', 'url', 'query', 'skill', 'subagent_type', 'prompt', 'content']
    const out: Record<string, unknown> = {}
    let found = false
    for (const key of keys) {
      const match = partial.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)(?:"|$)`))
      if (!match) continue
      const raw = match[1]!
      try {
        out[key] = JSON.parse(`"${raw.replace(/\\$/, '')}"`)
      } catch {
        out[key] = raw.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"')
      }
      found = true
    }
    return found ? out : undefined
  }
  private parseToolInput(block: Block): unknown {
    if (block.rawInput !== undefined) return block.rawInput
    if (!block.text.trim()) return undefined
    try { return JSON.parse(block.text) } catch { return this.parsePartialToolInput(block.text) }
  }
  private emitSubagent(toolId: string, agent: ConversationAgent, isError = false): void {
    const prefix = agent.agentType || t('子代理')
    const title = agent.description ? `${prefix} · ${agent.description}` : prefix
    this.emit({
      key: `tool:${toolId}`,
      nativeItemId: toolId,
      nativeType: 'subAgent',
      kind: 'notice',
      title,
      text: '',
      state: isError || agent.status === 'errored' ? 'error' : agent.status === 'running' ? 'running' : 'done',
      details: { type: 'collaboration', agents: [agent] },
    })
  }
  private publish(block: Block, complete: boolean): void {
    if (block.kind === 'assistant' && block.text) this.sawText = true
    if (block.kind !== 'tool') {
      this.emit({ key: block.key, kind: block.kind, title: block.title, text: block.text, state: complete ? 'done' : 'running' })
      return
    }
    const toolId = block.key.slice(5)
    const parsed = this.parseToolInput(block)
    const existing = this.tools.get(toolId)
    const tracked: TrackedTool = {
      name: block.title || existing?.name || t('工具'),
      ...(parsed !== undefined ? { rawInput: parsed } : existing?.rawInput !== undefined ? { rawInput: existing.rawInput } : {}),
      startedAt: existing?.startedAt ?? Date.now(),
      ...(existing?.agent ? { agent: existing.agent } : {}),
    }
    this.tools.set(toolId, tracked)

    if (tracked.name === 'Agent' || tracked.name === 'Task') {
      const agent = buildClaudeSubagentAgent({
        toolUseId: toolId,
        rawInput: tracked.rawInput,
        createdAt: tracked.startedAt,
      })
      tracked.agent = { ...agent, ...(tracked.agent ? { id: tracked.agent.id, status: tracked.agent.status, toolUses: tracked.agent.toolUses, tokens: tracked.agent.tokens, durationMs: tracked.agent.durationMs, lastActivity: tracked.agent.lastActivity } : {}) }
      this.emitSubagent(toolId, tracked.agent)
      return
    }

    if (tracked.name === 'TodoWrite' && Array.isArray(record(tracked.rawInput).todos)) {
      const steps = (record(tracked.rawInput).todos as unknown[]).flatMap(raw => {
        const todo = record(raw)
        const text = typeof todo.content === 'string' ? todo.content.trim() : ''
        return text ? [{ text, ...(typeof todo.status === 'string' ? { status: todo.status } : {}) }] : []
      })
      if (steps.length) {
        const completed = steps.filter(step => step.status === 'completed').length
        this.emit({
          key: block.key,
          nativeItemId: toolId,
          nativeType: 'plan',
          kind: 'notice',
          title: t('任务清单 · {0}/{1}', { 0: completed, 1: steps.length }),
          text: '',
          state: 'running',
          details: { type: 'plan', steps },
        })
        return
      }
    }

    const presented = claudeToolPresentation(tracked.name, tracked.rawInput, { id: toolId, phase: 'complete' })
    this.emit({
      key: block.key,
      nativeItemId: toolId,
      ...(presented.nativeType ? { nativeType: presented.nativeType } : { nativeType: 'toolCall' }),
      kind: 'tool',
      title: presented.title,
      text: block.text || presented.text,
      state: 'running',
      tool: { ...presented.tool, input: presented.tool.input ?? block.text, status: 'running' },
    })
  }
  toolResult(toolUseId: string, content: unknown, isError: boolean, toolUseResult?: unknown): void {
    const tracked = this.tools.get(toolUseId)
    const output = textOf(content)
    const durationMs = tracked ? Math.max(0, Date.now() - tracked.startedAt) : undefined
    const name = tracked?.name || t('工具调用')

    if (name === 'Agent' || name === 'Task') {
      const extra = record(toolUseResult)
      const agent = buildClaudeSubagentAgent({
        toolUseId,
        rawInput: tracked?.rawInput,
        resultText: output,
        isError,
        toolUseResult,
        ...(tracked ? { createdAt: tracked.startedAt } : {}),
      })
      if (typeof extra.agentId === 'string' && extra.agentId) this.taskToTool.set(extra.agentId, toolUseId)
      if (tracked) tracked.agent = agent
      this.emitSubagent(toolUseId, agent, isError)
      return
    }

    if (name === 'TodoWrite' && Array.isArray(record(tracked?.rawInput).todos)) {
      const steps = (record(tracked?.rawInput).todos as unknown[]).flatMap(raw => {
        const todo = record(raw)
        const text = typeof todo.content === 'string' ? todo.content.trim() : ''
        return text ? [{ text, ...(typeof todo.status === 'string' ? { status: todo.status } : {}) }] : []
      })
      if (steps.length) {
        const completed = steps.filter(step => step.status === 'completed').length
        this.emit({
          key: `tool:${toolUseId}`,
          nativeItemId: toolUseId,
          nativeType: 'plan',
          kind: 'notice',
          title: t('任务清单 · {0}/{1}', { 0: completed, 1: steps.length }),
          text: '',
          state: isError ? 'error' : 'done',
          details: { type: 'plan', steps },
        })
        return
      }
    }

    const presented = claudeToolPresentation(name, tracked?.rawInput, {
      id: toolUseId,
      phase: 'complete',
      resultText: output,
      isError,
      toolUseResult,
      ...(durationMs !== undefined ? { durationMs } : {}),
    })
    this.emit({
      key: `tool:${toolUseId}`,
      nativeItemId: toolUseId,
      ...(presented.nativeType ? { nativeType: presented.nativeType } : { nativeType: 'toolCall' }),
      kind: 'tool',
      title: presented.title,
      text: presented.text,
      state: presented.state,
      tool: presented.tool,
    })
  }
  system(frame: Frame): void {
    const subtype = typeof frame.subtype === 'string' ? frame.subtype : ''
    if (subtype === 'compact_boundary') {
      const meta = record(frame.compact_metadata)
      const entries: { label: string; value: string }[] = []
      if (typeof meta.trigger === 'string') entries.push({ label: t('触发方式'), value: meta.trigger === 'auto' ? t('自动压缩') : t('手动压缩') })
      if (typeof meta.pre_tokens === 'number') entries.push({ label: t('压缩前'), value: `${meta.pre_tokens.toLocaleString(intlLocale())} tok` })
      this.emit({
        key: `compact:${String(frame.uuid ?? randomUUID())}`,
        nativeType: 'contextCompaction',
        kind: 'notice',
        title: t('上下文已整理'),
        text: '',
        state: 'done',
        details: { type: 'context', ...(entries.length ? { entries } : {}) },
      })
      return
    }
    if (subtype === 'task_started' || subtype === 'task_progress' || subtype === 'task_notification') {
      const taskId = typeof frame.task_id === 'string' ? frame.task_id : ''
      const toolUseId = (typeof frame.tool_use_id === 'string' && frame.tool_use_id ? frame.tool_use_id : undefined)
        ?? (taskId ? this.taskToTool.get(taskId) : undefined)
        ?? taskId
      if (!toolUseId) return
      if (taskId) this.taskToTool.set(taskId, toolUseId)
      const tracked = this.tools.get(toolUseId) ?? { name: 'Agent', startedAt: Date.now() }
      this.tools.set(toolUseId, tracked)
      const usage = record(frame.usage)
      const prev = tracked.agent ?? { id: taskId || toolUseId, status: 'running' }
      const nextStatus = subtype === 'task_notification'
        ? (frame.status === 'failed' ? 'errored' : frame.status === 'stopped' ? 'interrupted' : 'completed')
        : 'running'
      const next: ConversationAgent = {
        ...prev,
        id: taskId || prev.id,
        status: nextStatus,
        ...(typeof frame.description === 'string' && frame.description ? { description: frame.description } : {}),
        ...(typeof frame.task_type === 'string' && frame.task_type && !prev.agentType ? { agentType: frame.task_type } : {}),
        ...(typeof frame.last_tool_name === 'string' && frame.last_tool_name ? { lastActivity: frame.last_tool_name } : {}),
        ...(typeof usage.total_tokens === 'number' ? { tokens: usage.total_tokens } : {}),
        ...(typeof usage.tool_uses === 'number' ? { toolUses: usage.tool_uses } : {}),
        ...(typeof usage.duration_ms === 'number' ? { durationMs: usage.duration_ms } : {}),
        ...(subtype === 'task_notification' && typeof frame.summary === 'string' && frame.summary ? { message: frame.summary } : {}),
      }
      if (nextStatus !== 'running') delete next.lastActivity
      tracked.agent = next
      this.emitSubagent(toolUseId, next, nextStatus === 'errored')
    }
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
      if (block.kind === 'tool') { block.rawInput = raw.input ?? {}; block.text = JSON.stringify(raw.input ?? {}, null, 2) }
      block.final = true; block.stopped = true
      message.blocks.set(index, block); message.next = Math.max(message.next, index + 1)
      this.publish(block, true)
    }
  }
}

export function claudeRetryDetail(frame: Frame): string {
  const parts = [Number.isSafeInteger(frame.attempt) ? t('第 {0} 次重试', { 0: frame.attempt }) : t('模型请求正在重试')]
  if (Number.isInteger(frame.error_status) && frame.error_status >= 100 && frame.error_status <= 599) parts.push(`HTTP ${frame.error_status}`)
  else if (frame.error_status === null) parts.push(t('未收到 HTTP 响应'))
  if (Number.isFinite(frame.retry_delay_ms) && frame.retry_delay_ms >= 0 && frame.retry_delay_ms < 3600000) parts.push(t('约 {0} 秒后重试', { 0: Math.ceil(frame.retry_delay_ms / 1000) }))
  return parts.join('；') + t('。可停止本次运行。')
}
