import { readCodexRolloutUsage } from './codex-rollout-usage'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess, record, textOf } from './json-process'
import type { ChatItem } from '../../shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage } from '../../shared/native-history'
import { codexToolDetails, toolItemState } from './tool-presentation'

const threadSchema = z.object({ id: z.string().min(1), cwd: z.string().min(1), name: z.string().nullable().optional(), preview: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite(), status: z.object({ type: z.string() }), ephemeral: z.boolean().optional() })
const cursorSchema = z.string().max(10000).nullable()
function threadOf(raw: unknown): NativeThread {
  const value = threadSchema.parse(raw)
  return { id: value.id, agentId: 'codex', title: (value.name || value.preview || '未命名会话').slice(0, 200), cwd: value.cwd, createdAt: value.createdAt * 1000, updatedAt: value.updatedAt * 1000, active: value.status.type === 'active', linkedSessionId: null }
}

/** Reads the vendor-owned transcript. It never resumes, starts or prompts a thread. */
export class CodexHistory {
  readonly process: JsonProcess
  private readyPromise: Promise<void> | null = null
  private fault: Error | undefined
  constructor(command: string, private cwd: string, private env?: NodeJS.ProcessEnv) {
    this.process = new JsonProcess(command, ['app-server'], cwd, env)
    this.process.on('fault', error => { this.fault = error; this.process.kill() })
    this.process.on('frame', frame => {
      if (frame.id !== undefined && frame.method) {
        try { this.process.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Kona history reader does not execute agent requests' } }) }
        catch { this.process.kill() }
      }
    })
  }
  private ready(): Promise<void> {
    this.readyPromise ??= (async () => {
      await this.process.request('initialize', { clientInfo: { name: 'kona-history', title: 'Kona', version: '0.1.0' }, capabilities: { experimentalApi: true } })
      this.process.send({ jsonrpc: '2.0', method: 'initialized', params: {} })
    })()
    return this.readyPromise
  }
  async list(cursor?: string, search?: string): Promise<NativeThreadPage> {
    await this.ready()
    const raw = await this.process.request('thread/list', { cwd: await realpath(this.cwd), limit: 30, sortKey: 'updated_at', sortDirection: 'desc', modelProviders: [], sourceKinds: ['cli', 'vscode', 'exec', 'appServer'], ...(cursor ? { cursor } : {}), ...(search?.trim() ? { searchTerm: search.trim() } : {}) })
    const parsed = z.object({ data: z.array(threadSchema).max(100), nextCursor: cursorSchema }).parse(raw)
    const threads: NativeThread[] = []
    for (const value of parsed.data) {
      // Do not trust a misbehaving or older server to honor the project filter.
      if (!value.ephemeral && await this.matchesCwd(value.cwd)) threads.push(threadOf(value))
    }
    return { threads, nextCursor: parsed.nextCursor }
  }
  async thread(id: string): Promise<NativeThread> {
    await this.ready()
    const raw = await this.process.request('thread/read', { threadId: id, includeTurns: false })
    const thread = threadOf(raw.thread)
    if (thread.id !== id || !await this.matchesCwd(thread.cwd)) throw new Error('原生会话不属于所选项目，无法关联。')
    return thread
  }
  async metrics(id: string) {
    await this.ready()
    const raw = await this.process.request('thread/read', { threadId: id, includeTurns: false })
    const source = threadOf(raw.thread)
    if (source.id !== id || !await this.matchesCwd(source.cwd)) throw new Error('原生会话不属于所选项目，无法读取统计。')
    return readCodexRolloutUsage(record(raw.thread).path, id, this.cwd, this.env)
  }
  async read(id: string, cursor?: string): Promise<NativeHistoryPage> {
    const thread = await this.thread(id)
    const raw = await this.process.request('thread/items/list', { threadId: id, limit: 50, sortDirection: 'desc', ...(cursor ? { cursor } : {}) })
    const parsed = z.object({ data: z.array(z.object({ turnId: z.string(), item: z.object({ type: z.string(), id: z.string() }).passthrough(), startedAtMs: z.number().nullable().optional() })).max(100), nextCursor: cursorSchema }).parse(raw)
    const items = parsed.data.map(entry => codexHistoryItem(id, entry.turnId, entry.item, entry.startedAtMs ?? thread.updatedAt)).reverse()
    return { thread, items, nextCursor: parsed.nextCursor }
  }
  private async matchesCwd(path: string): Promise<boolean> { try { return await realpath(path) === await realpath(this.cwd) } catch { return false } }
  async close(): Promise<void> { this.process.kill(); await this.process.closed }
  error(error: unknown): Error {
    if (this.fault) return this.fault
    if (error instanceof z.ZodError) return new Error('Codex 历史接口返回了不兼容的数据，请检查 CLI 版本。')
    return error instanceof Error ? error : new Error('读取 Codex 历史失败。')
  }
}

export function codexHistoryItem(threadId: string, turnId: string, raw: unknown, createdAt: number): ChatItem {
  const item = record(raw)
  const result: ChatItem = { id: `native:${turnId}:${item.id}`, nativeItemId: String(item.id), turnId, sessionId: threadId, runId: turnId, kind: 'notice', title: String(item.type), text: '', state: 'done', createdAt }
  switch (item.type) {
    case 'userMessage': result.kind = 'user'; result.title = ''; result.text = (Array.isArray(item.content) ? item.content : []).map(block => {
      const value = record(block)
      return value.type === 'text' ? String(value.text ?? '') : ['localImage', 'localAudio', 'skill', 'mention'].includes(value.type) ? `[${value.type}] ${value.name ?? value.path ?? ''}` : `[${value.type ?? '内容'}]`
    }).join('\n'); break
    case 'agentMessage': result.kind = 'assistant'; result.title = ''; result.text = String(item.text ?? ''); break
    case 'reasoning': result.kind = 'thinking'; result.title = '思考过程'; result.text = [...(Array.isArray(item.summary) ? item.summary : []), ...(Array.isArray(item.content) ? item.content : [])].filter(value => typeof value === 'string').join('\n'); break
    case 'commandExecution': result.kind = 'tool'; result.title = String(item.command ?? '执行命令'); result.text = String(item.aggregatedOutput ?? ''); result.tool = { phase: 'complete', id: String(item.id), input: result.title, output: result.text }; if (typeof item.exitCode === 'number' && item.exitCode !== 0) result.state = 'error'; break
    case 'fileChange': result.kind = 'tool'; result.title = '文件改动'; result.text = JSON.stringify(item.changes ?? [], null, 2); break
    case 'mcpToolCall': result.kind = 'tool'; result.title = `${item.server ?? ''} / ${item.tool ?? '工具'}`; result.text = textOf(record(item.result).content) || JSON.stringify(item.error ?? item.arguments ?? {}, null, 2); result.tool = { phase: 'complete', id: String(item.id), input: JSON.stringify(item.arguments ?? {}, null, 2), ...(item.result !== undefined || item.error !== undefined ? { output: textOf(record(item.result).content) || JSON.stringify(item.error ?? item.result, null, 2) } : {}) }; break
    case 'dynamicToolCall': result.kind = 'tool'; result.title = String(item.tool ?? '工具调用'); result.text = textOf(item.contentItems) || JSON.stringify(item.arguments ?? {}, null, 2); result.tool = { phase: 'complete', id: String(item.id), input: JSON.stringify(item.arguments ?? {}, null, 2), ...(item.contentItems !== undefined ? { output: textOf(item.contentItems) } : {}) }; break
    case 'plan': result.title = '计划'; result.text = String(item.text ?? ''); break
    case 'contextCompaction': result.title = '上下文已整理'; break
    case 'hookPrompt': result.title = '环境上下文'; result.presentation = 'context'; result.text = textOf(item.content) || (typeof item.text === 'string' ? item.text : '此条由原生 Agent 的钩子提供，当前接口未读取正文。'); break
    default: result.text = '原生历史包含此类型的事件，Kona 暂未提供专用展示。'
  }
  if (['failed', 'declined', 'error'].includes(item.status)) result.state = 'error'
  else if (item.status === 'inProgress') result.state = 'running'
  if (result.kind === 'tool') { result.tool = codexToolDetails(item); result.state = toolItemState(result.tool, result.state) }
  return result
}
