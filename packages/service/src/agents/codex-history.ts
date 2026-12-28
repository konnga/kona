import { t } from '@kona/shared/i18n'
import { readCodexRolloutActivity } from './codex-rollout-state'
import { codexImagePath, readCodexImage } from './codex-images'
import { readCodexRolloutUsage } from './codex-rollout-usage'
import { realpath } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess, record } from './json-process'
import type { ChatItem } from '@kona/shared/protocol'
import type { NativeHistoryPage, NativeThread, NativeThreadPage, NativeTurnActivity } from '@kona/shared/native-history'
import { codexHistoryItem } from './codex-presentation'
import { conversationTrail } from '@kona/shared/conversation-trail'
import { readCodexCurrentWork } from './codex-current-work'
import { readCodexGoal } from './codex-goal'
import { homedir } from 'node:os'

const threadSchema = z.object({ id: z.string().min(1), cwd: z.string().min(1), path: z.string().nullable().optional(), name: z.string().nullable().optional(), preview: z.string(), createdAt: z.number().finite(), updatedAt: z.number().finite(), status: z.object({ type: z.string() }), ephemeral: z.boolean().optional(), model: z.string().nullable().optional(), reasoningEffort: z.string().nullable().optional() })
const cursorSchema = z.string().max(10000).nullable()
const turnCursorPrefix = 'kona:codex:turns:'
const itemSchema = z.object({ type: z.string(), id: z.string() }).passthrough()
const turnStartMs = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value * 1000 : 0
function threadOf(raw: unknown): NativeThread {
  const value = threadSchema.parse(raw)
  return { id: value.id, agentId: 'codex', title: (value.name || value.preview || t('未命名会话')).slice(0, 200), cwd: value.cwd, createdAt: value.createdAt * 1000, updatedAt: value.updatedAt * 1000, active: value.status.type === 'active', linkedSessionId: null, model: value.model ?? null, reasoningEffort: value.reasoningEffort ?? null }
}

/** Reads the vendor-owned transcript. It never resumes, starts or prompts a thread. */
export class CodexHistory {
  readonly process: JsonProcess
  private readyPromise: Promise<void> | null = null
  private fault: Error | undefined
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
  private async readThread(id: string): Promise<{ thread: NativeThread; rolloutPath: unknown }> {
    await this.ready()
    const raw = await this.process.request('thread/read', { threadId: id, includeTurns: false })
    const thread = threadOf(raw.thread)
    if (thread.id !== id || !await this.matchesCwd(thread.cwd)) throw new Error(t('原生会话不属于所选项目，无法关联。'))
    const rolloutPath = record(raw.thread).path
    const activity = await readCodexRolloutActivity(rolloutPath, id, this.cwd, undefined, this.env, true).catch(() => null)
    return { thread: activity ? { ...thread, activity, active: activity.state === 'running' } : thread, rolloutPath }
  }
  async thread(id: string): Promise<NativeThread> {
    return (await this.readThread(id)).thread
  }
  async metrics(id: string) {
    await this.ready()
    const raw = await this.process.request('thread/read', { threadId: id, includeTurns: false })
    const source = threadOf(raw.thread)
    if (source.id !== id || !await this.matchesCwd(source.cwd)) throw new Error(t('原生会话不属于所选项目，无法读取统计。'))
    return readCodexRolloutUsage(record(raw.thread).path, id, this.cwd, this.env)
  }
  async read(id: string, cursor?: string, observeRollout?: (path: string) => void): Promise<NativeHistoryPage> {
    const { thread, rolloutPath } = await this.readThread(id)
    // thread.activity exists only after the rollout path, project and native ID
    // have been verified by readCodexRolloutActivity.
    if (!cursor && thread.activity && typeof rolloutPath === 'string') observeRollout?.(rolloutPath)
    const goalRead = cursor ? undefined : readCodexGoal(this.process, id)
    const { items, nextCursor, pageTurns } = await this.readItems(thread, cursor)
    const pageTurnIds = new Set(items.map(item => item.turnId!))
    const summaries = pageTurns && (cursor || !nextCursor) ? [] : await this.turns(id, new Set(pageTurnIds))
    const turns = pageTurns ?? summaries.filter((turn, index) => index === 0 || pageTurnIds.has(turn.id))
    const turnStarts = new Map(turns.map(turn => [turn.id, turnStartMs(turn.startedAt)]))
    for (const item of items) {
      if (item.kind === 'user' && !item.createdAt && item.turnId) item.createdAt = turnStarts.get(item.turnId) ?? 0
    }
    const latestTurn = !cursor ? [...turns].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))[0] : undefined
    const newest = !cursor ? latestTurn?.id ?? items.at(-1)?.turnId : undefined
    const observedAt = Date.now()
    const turnActivity = codexTurnActivity(latestTurn, observedAt)
    const activity = turnActivity?.endedAt !== undefined ? turnActivity : newest
      ? await readCodexRolloutActivity(rolloutPath, id, this.cwd, newest, this.env).catch(() => null) ?? turnActivity : undefined
    const currentThread = activity ? { ...thread, activity, active: activity.state === 'running' } : thread
    if (!cursor && nextCursor && summaries.length) {
      // Reuse turns/list summaries, including earlier turns outside the current item page.
      currentThread.promptTrail = summaries.slice().reverse().flatMap(turn => {
        if (!Array.isArray(turn.items)) return []
        const messages = turn.items.filter(item => item && typeof item.id === 'string' && (item.type === 'userMessage' || item.type === 'agentMessage'))
        return conversationTrail(messages.map(item => codexHistoryItem(id, turn.id, item, turnStartMs(turn.startedAt))))
      })
    }
    const currentWork = newest ? await readCodexCurrentWork(JSON.stringify([this.command, this.cwd, this.env?.CODEX_HOME || process.env.CODEX_HOME || homedir(), id, newest]),
      id, newest, items, (method, params) => this.process.request(method, params, 'rpc', 3000), activity?.state === 'running') : undefined
    if (goalRead) {
      const goal = await goalRead
      if (goal === undefined) currentThread.goalUnavailable = true
      else currentThread.goal = goal
    }
    return { thread: currentThread, items: withCodexTurnEnds(items, turns, !cursor), nextCursor,
      ...(!cursor ? { activity: activity ?? null, currentWork: currentWork ?? null } : {}) }
  }
  private async readItems(thread: NativeThread, cursor?: string) {
    if (!cursor?.startsWith(turnCursorPrefix)) {
      let raw
      try {
        raw = await this.process.request('thread/items/list', { threadId: thread.id, limit: 50, sortDirection: 'desc', ...(cursor ? { cursor } : {}) })
      } catch (cause) {
        if (cursor || !(cause instanceof Error) || !/-32601|method not found|unknown method/i.test(cause.message)) throw cause
      }
      if (raw) {
        const parsed = z.object({ data: z.array(z.object({ turnId: z.string(), item: itemSchema, startedAtMs: z.number().nullable().optional(), completedAtMs: z.number().nullable().optional(), outputDeferred: z.boolean().optional() })).max(100), nextCursor: cursorSchema }).parse(raw)
        const items = parsed.data.map(entry => {
          const item = codexHistoryItem(thread.id, entry.turnId, { ...entry.item,
            startedAtMs: entry.startedAtMs ?? entry.item.startedAtMs,
            completedAtMs: entry.completedAtMs ?? entry.item.completedAtMs,
          }, entry.startedAtMs ?? (entry.item.type === 'userMessage' ? 0 : thread.updatedAt))
          if (entry.outputDeferred) {
            item.tool ??= { phase: 'complete' }
            item.tool.outputDeferred = true
          }
          return item
        }).reverse()
        return { items, nextCursor: parsed.nextCursor }
      }
    }
    // JSONL-backed Codex threads can expose turn pages without the item paging RPC.
    const before = cursor?.slice(turnCursorPrefix.length)
    const raw = await this.process.request('thread/turns/list', { threadId: thread.id, itemsView: 'full', sortDirection: 'desc', limit: 4, ...(before ? { cursor: before } : {}) })
    const page = z.object({ data: z.array(z.object({ id: z.string(), startedAt: z.number().nullable().optional(), items: z.array(itemSchema) }).passthrough()).max(4), nextCursor: cursorSchema }).parse(raw)
    const items = page.data.slice().reverse().flatMap(turn => {
      const startedAt = turnStartMs(turn.startedAt)
      return turn.items.map(item => codexHistoryItem(thread.id, turn.id, item, startedAt || (item.type === 'userMessage' ? 0 : thread.updatedAt)))
    })
    return { items, pageTurns: page.data, nextCursor: page.nextCursor ? turnCursorPrefix + page.nextCursor : null }
  }
  private async turns(id: string, wanted: Set<string>): Promise<Record<string, any>[]> {
    const turns = new Map<string, Record<string, any>>()
    let cursor: string | undefined
    for (let count = 0; count < 5 && (wanted.size || count === 0); count++) {
      let response
      try { response = await this.process.request('thread/turns/list', { threadId: id, limit: 100, sortDirection: 'desc', itemsView: 'summary', ...(cursor ? { cursor } : {}) }, 'rpc', 3000) }
      catch (error) {
        if (error instanceof Error && /-32601|method not found|unknown method|unexpected method|unsupported method|请求超时：thread\/turns\/list/i.test(error.message)) return []
        throw error
      }
      if (!Array.isArray(response.data)) throw new Error(t('Codex 轮次接口返回了不兼容的数据。'))
      for (const raw of response.data) {
        const turn = record(raw)
        if (typeof turn.id !== 'string' || !turn.id || turns.has(turn.id)) continue
        wanted.delete(turn.id)
        turns.set(turn.id, turn)
      }
      if (typeof response.nextCursor !== 'string' || response.nextCursor === cursor) break
      cursor = response.nextCursor
    }
    return [...turns.values()]
  }
  async item(id: string, turnId: string, itemId: string): Promise<ChatItem> {
    const thread = await this.thread(id)
    const response = await this.process.request('thread/items/read', { threadId: id, turnId, itemIds: [itemId] })
    const entries = Array.isArray(response.data) ? response.data : []
    const entry = entries.find(value => record(value).turnId === turnId && record(record(value).item).id === itemId)
    if (!entry) throw new Error(t('原生条目已不存在，请刷新会话。'))
    return codexHistoryItem(id, turnId, record(entry).item, record(entry).startedAtMs ?? thread.updatedAt)
  }
  /** Text of one history item, re-read so the renderer never supplies message content. */
  async text(id: string, itemId: string): Promise<string | null> {
    const match = /^native:([^:]+):(.+)$/.exec(itemId)
    return match ? (await this.item(id, match[1]!, match[2]!)).text : null
  }
  private async imageItem(id: string, turnId: string, itemId: string) {
    await this.thread(id)
    const response = await this.process.request('thread/items/read', { threadId: id, turnId, itemIds: [itemId] })
    const entries = Array.isArray(response.data) ? response.data : []
    const entry = entries.find(value => record(value).turnId === turnId && record(record(value).item).id === itemId)
    if (!entry) throw new Error(t('原生图片记录已不存在，请刷新会话。'))
    return record(entry).item
  }
  async image(id: string, turnId: string, itemId: string, index: number) {
    return readCodexImage(await this.imageItem(id, turnId, itemId), index)
  }
  async imagePath(id: string, turnId: string, itemId: string, index: number, revision: string) {
    return codexImagePath(await this.imageItem(id, turnId, itemId), index, revision)
  }
  private async matchesCwd(path: string): Promise<boolean> { try { return await realpath(path) === await realpath(this.cwd) } catch { return false } }
  async close(): Promise<void> { this.process.kill(); await this.process.closed }
  error(error: unknown): Error {
    if (this.fault) return this.fault
    if (error instanceof z.ZodError) return new Error(t('Codex 历史接口返回了不兼容的数据，请检查 CLI 版本。'))
    return error instanceof Error ? error : new Error(t('读取 Codex 历史失败。'))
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
      title: status === 'completed' ? t('本轮完成') : status === 'failed' ? t('运行失败') : t('已停止'),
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
