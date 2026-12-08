import { readCodexRolloutActivity } from './codex-rollout-state'
import { readCodexImage } from './codex-images'
import { readCodexRolloutUsage } from './codex-rollout-usage'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess, record } from './json-process'
import type { ChatItem } from '../../shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage, NativeTurnActivity } from '../../shared/native-history'
import { codexHistoryItem } from './codex-presentation'
import { readCodexCurrentWork } from './codex-current-work'
import { homedir } from 'node:os'

const threadSchema = z.object({ id: z.string().min(1), cwd: z.string().min(1), path: z.string().nullable().optional(), name: z.string().nullable().optional(), preview: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite(), status: z.object({ type: z.string() }), ephemeral: z.boolean().optional() })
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
  private rolloutPath: unknown
  constructor(private command: string, private cwd: string, private env?: NodeJS.ProcessEnv) {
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
      if (!value.ephemeral && await this.matchesCwd(value.cwd)) {
        const thread = threadOf(value)
        const activity = await readCodexRolloutActivity(value.path, value.id, this.cwd, undefined, this.env, true).catch(() => null)
        threads.push({ ...thread, ...(activity ? { activity, active: activity.state === 'running' } : {}) })
      }
    }
    return { threads, nextCursor: parsed.nextCursor }
  }
  async thread(id: string): Promise<NativeThread> {
    await this.ready()
    const raw = await this.process.request('thread/read', { threadId: id, includeTurns: false })
    const thread = threadOf(raw.thread)
    if (thread.id !== id || !await this.matchesCwd(thread.cwd)) throw new Error('原生会话不属于所选项目，无法关联。')
    this.rolloutPath = record(raw.thread).path
    const activity = await readCodexRolloutActivity(this.rolloutPath, id, this.cwd, undefined, this.env, true).catch(() => null)
    return activity ? { ...thread, activity, active: activity.state === 'running' } : thread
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
    const parsed = z.object({ data: z.array(z.object({ turnId: z.string(), item: z.object({ type: z.string(), id: z.string() }).passthrough(), startedAtMs: z.number().nullable().optional(), completedAtMs: z.number().nullable().optional(), outputDeferred: z.boolean().optional() })).max(100), nextCursor: cursorSchema }).parse(raw)
    const items = parsed.data.map(entry => {
      const item = codexHistoryItem(id, entry.turnId, { ...entry.item,
        startedAtMs: entry.startedAtMs ?? entry.item.startedAtMs,
        completedAtMs: entry.completedAtMs ?? entry.item.completedAtMs,
      }, entry.startedAtMs ?? thread.updatedAt)
      if (entry.outputDeferred) {
        item.tool ??= { phase: 'complete' }
        item.tool.outputDeferred = true
      }
      return item
    }).reverse()
    const turns = await this.turns(id, new Set(parsed.data.map(entry => entry.turnId)))
    const latestTurn = !cursor ? [...turns].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))[0] : undefined
    const newest = !cursor ? latestTurn?.id ?? parsed.data[0]?.turnId : undefined
    const observedAt = Date.now()
    const turnActivity = codexTurnActivity(latestTurn, observedAt)
    const activity = turnActivity?.endedAt !== undefined ? turnActivity : newest
      ? await readCodexRolloutActivity(this.rolloutPath, id, this.cwd, newest, this.env).catch(() => null) ?? turnActivity : undefined
    const currentThread = activity ? { ...thread, activity, active: activity.state === 'running' } : thread
    const currentWork = newest ? await readCodexCurrentWork(JSON.stringify([this.command, this.cwd, this.env?.CODEX_HOME || process.env.CODEX_HOME || homedir(), id, newest]),
      id, newest, items, (method, params) => this.process.request(method, params, 'rpc', 3000), activity?.state === 'running') : undefined
    return { thread: currentThread, items: withCodexTurnEnds(items, turns, !cursor), nextCursor: parsed.nextCursor,
      ...(!cursor ? { activity: activity ?? null, currentWork: currentWork ?? null } : {}) }
  }
  private async turns(id: string, wanted: Set<string>): Promise<Record<string, any>[]> {
    const turns: Record<string, any>[] = []
    let cursor: string | undefined
    for (let count = 0; count < 5 && (wanted.size || count === 0); count++) {
      let response
      try { response = await this.process.request('thread/turns/list', { threadId: id, limit: 100, sortDirection: 'desc', itemsView: 'summary', ...(cursor ? { cursor } : {}) }, 'rpc', 3000) }
      catch (error) {
        if (error instanceof Error && /-32601|method not found|unknown method|unexpected method|unsupported method|请求超时：thread\/turns\/list/i.test(error.message)) return []
        throw error
      }
      if (!Array.isArray(response.data)) throw new Error('Codex 轮次接口返回了不兼容的数据。')
      for (const raw of response.data) {
        const turn = record(raw)
        const needed = wanted.delete(String(turn.id))
        // A just-started turn may not have saved an item yet. Keep the newest turn independently.
        if (needed || count === 0 && raw === response.data[0]) turns.push(turn)
      }
      if (typeof response.nextCursor !== 'string' || response.nextCursor === cursor) break
      cursor = response.nextCursor
    }
    return turns
  }
  async item(id: string, turnId: string, itemId: string): Promise<ChatItem> {
    const thread = await this.thread(id)
    const response = await this.process.request('thread/items/read', { threadId: id, turnId, itemIds: [itemId] })
    const entries = Array.isArray(response.data) ? response.data : []
    const entry = entries.find(value => record(value).turnId === turnId && record(record(value).item).id === itemId)
    if (!entry) throw new Error('原生条目已不存在，请刷新会话。')
    return codexHistoryItem(id, turnId, record(entry).item, record(entry).startedAtMs ?? thread.updatedAt)
  }
  async image(id: string, turnId: string, itemId: string, index: number) {
    await this.thread(id)
    const response = await this.process.request('thread/items/read', { threadId: id, turnId, itemIds: [itemId] })
    const entries = Array.isArray(response.data) ? response.data : []
    const entry = entries.find(value => record(value).turnId === turnId && record(record(value).item).id === itemId)
    if (!entry) throw new Error('原生图片记录已不存在，请刷新会话。')
    return readCodexImage(record(entry).item, index)
  }
  private async matchesCwd(path: string): Promise<boolean> { try { return await realpath(path) === await realpath(this.cwd) } catch { return false } }
  async close(): Promise<void> { this.process.kill(); await this.process.closed }
  error(error: unknown): Error {
    if (this.fault) return this.fault
    if (error instanceof z.ZodError) return new Error('Codex 历史接口返回了不兼容的数据，请检查 CLI 版本。')
    return error instanceof Error ? error : new Error('读取 Codex 历史失败。')
  }
}

export { codexHistoryItem } from './codex-presentation'

/** Terminal metadata must have an actual end time; independent app-servers report live external turns as interrupted. */
export function withCodexTurnEnds(items: ChatItem[], turns: Record<string, any>[], latestPage: boolean): ChatItem[] {
  const endings = new Map<string, ChatItem>()
  for (const turn of turns) {
    if (typeof turn.completedAt !== 'number' || !['completed', 'failed', 'interrupted'].includes(turn.status)) continue
    const loaded = items.filter(item => item.turnId === turn.id)
    const final = (Array.isArray(turn.items) ? turn.items : []).find(item => item.type === 'agentMessage' && item.phase === 'final_answer')
    const finalItem = final ? loaded.find(item => item.nativeItemId === final.id) : undefined
    const last = finalItem ? loaded.at(-1) : !final && latestPage ? loaded.at(-1) : undefined
    if (!last) continue
    const status = turn.status === 'completed' ? 'completed' : turn.status === 'failed' ? 'failed' : 'cancelled'
    endings.set(last.id, { id: `native:turn-end:${turn.id}`, nativeItemId: `turn-end:${turn.id}`, nativeType: 'turnEnd',
      sessionId: last.sessionId, runId: turn.id, turnId: turn.id, kind: 'notice', presentation: 'turn-end',
      title: status === 'completed' ? '本轮完成' : status === 'failed' ? '运行失败' : '已停止',
      text: typeof record(turn.error).message === 'string' ? record(turn.error).message : '',
      state: status === 'failed' ? 'error' : 'done', createdAt: turn.completedAt * 1000,
      turn: { status, partial: !loaded.some(item => item.kind === 'user'), endedAt: turn.completedAt * 1000,
        ...(typeof turn.durationMs === 'number' && turn.durationMs >= 0 ? { durationMs: turn.durationMs } : {}) } })
  }
  return items.flatMap(item => endings.has(item.id) ? [item, endings.get(item.id)!] : [item])
}

/** Incomplete cold-read metadata means unconfirmed, not proof of a live process. */
export function codexTurnActivity(turn: Record<string, any> | undefined, observedAt: number): NativeTurnActivity | null {
  if (!turn || typeof turn.id !== 'string' || !Number.isFinite(turn.startedAt) || turn.startedAt <= 0) return null
  const startedAt = turn.startedAt * 1000
  const endedAt = Number.isFinite(turn.completedAt) && turn.completedAt >= turn.startedAt ? turn.completedAt * 1000 : undefined
  if (endedAt !== undefined && ['completed', 'failed', 'interrupted'].includes(turn.status)) {
    return { turnId: turn.id, state: turn.status === 'completed' ? 'completed' : turn.status === 'failed' ? 'failed' : 'cancelled',
      startedAt, endedAt, updatedAt: endedAt, observedAt }
  }
  return { turnId: turn.id, state: 'unconfirmed', startedAt, updatedAt: startedAt, observedAt }
}
