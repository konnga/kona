import { t } from './i18n'
import type { NativeCurrentWork, NativeTurnActivity, NativeThread } from '@kona/shared/native-history'
import type { RuntimeBridge, SessionDetail } from '@kona/shared/protocol'
import type { ChatItem } from '@kona/shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '@kona/shared/native-history'
import { runtimeUpdateRequired } from '@kona/shared/runtime'

export interface NativeTranscriptState {
  sessionId: string
  thread?: NativeThread | null
  source: 'native' | 'runtime'
  items: ChatItem[]
  cursor: string | null
  loading: boolean
  error: string
  hasSnapshot: boolean
  waitingForRuntime: boolean
  runtimePrefix: ChatItem[]
  nativeActive: boolean
  activity: NativeTurnActivity | null
  currentWork: NativeCurrentWork | null
}
export interface NativeTranscriptView {
  thread?: NativeThread | null
  sessionId: string; nativeId: string; agentId: string; updatedAt: number; items: ChatItem[]; cursor: string | null; cursors: string[]
}
const activeStates = new Set(['starting', 'running', 'awaiting', 'stopping'])
const livePollAgents = new Set(['codex', 'claude', 'zcode'])
// Every ZCode read starts an app-server process (about 0.6 s), so its reads are spaced out and its idle poll is slower.
const readSpacing = new Map<string, { changed: number; idle: number }>([['zcode', { changed: 2000, idle: 10000 }]])
function incompleteRun(detail: SessionDetail | null): boolean {
  const last = detail?.items.at(-1)
  if (last?.turn?.codexResumeBlock) return false
  return detail?.session.state === 'error' || last?.title === '已停止' || last?.title === '运行失败' || last?.title === '运行已中断'
}
type Reader = Pick<RuntimeBridge, 'nativeHistory'>

/** No text-based deduplication: an automatic handover needs matching native identities and content. */
export function nativeHistoryCoversRuntime(runtime: readonly ChatItem[], native: readonly ChatItem[]): boolean {
  const comparable = runtime.filter(item => ['assistant', 'tool', 'thinking'].includes(item.kind))
  if (!comparable.length || comparable.some(item => !item.turnId || !item.nativeItemId || item.state !== 'done')) return false
  const entries = new Map(native.map(item => [JSON.stringify([item.turnId || item.runId, item.nativeItemId]), item]))
  return comparable.every(item => {
    const saved = entries.get(JSON.stringify([item.turnId, item.nativeItemId]))
    return saved?.kind === item.kind && saved.state === item.state && saved.text === item.text
      && (item.tool?.input === undefined || item.tool.input === saved.tool?.input)
      && (item.tool?.output === undefined || item.tool.output === saved.tool?.output)
  })
}

/** One selected chat. Native history lives only in this in-memory view. */
export class NativeTranscript {
  private detail: SessionDetail | null = null
  private generation = 0
  private request: Promise<void> | null = null
  private cursors = new Set<string>()
  private wasRunning = false
  private runtimeChosen = false
  private preferNative = false
  private disposed = false
  private retainedRun = ''
  private watching = false
  private historyChanged = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private lastRead = 0
  private deferredRead: { more: boolean; switchSource: boolean; automatic: boolean } | null = null
  constructor(readonly state: NativeTranscriptState, private reader: Reader) {}
  available(): boolean { return !!this.detail?.session.nativeId && NATIVE_HISTORY_AGENTS.includes(this.detail.session.agentId) }
  running(): boolean { return !!this.detail && activeStates.has(this.detail.session.state) }
  captureView(): NativeTranscriptView | null {
    const session = this.detail?.session
    if (!session?.nativeId || this.state.source !== 'native' || !this.state.hasSnapshot || this.state.loading || this.running()) return null
    return { thread: this.state.thread ?? null, sessionId: session.id, nativeId: session.nativeId, agentId: session.agentId, updatedAt: session.updatedAt, items: [...this.state.items], cursor: this.state.cursor, cursors: [...this.cursors] }
  }
  restoreView(view: NativeTranscriptView | null): boolean {
    const session = this.detail?.session
    if (!view || !session || session.id !== view.sessionId || session.nativeId !== view.nativeId || session.agentId !== view.agentId || session.updatedAt !== view.updatedAt || this.running() || incompleteRun(this.detail)) return false
    this.generation++; this.request = null; this.deferredRead = null; this.cursors = new Set(view.cursors); this.runtimeChosen = false; this.preferNative = true; this.retainedRun = ''
    Object.assign(this.state, { source: 'native', items: [...view.items], runtimePrefix: [], thread: view.thread ?? null, activity: null, nativeActive: false, currentWork: null, cursor: view.cursor, loading: false, error: '', waitingForRuntime: false, hasSnapshot: true })
    this.schedulePoll()
    return true
  }
  async select(detail: SessionDetail | null): Promise<void> {
    this.cancelPoll()
    this.historyChanged = false
    this.generation++; this.request = null; this.deferredRead = null; this.cursors.clear(); this.runtimeChosen = false; this.detail = detail; this.retainedRun = ''
    this.wasRunning = this.running()
    this.preferNative = !!detail?.session.nativeLinked || detail?.session.historyMode === 'native'
    Object.assign(this.state, { sessionId: detail?.session.id ?? '', source: this.preferNative && this.available() && !this.running() && !incompleteRun(detail) ? 'native' : 'runtime', items: [], runtimePrefix: [], thread: null, activity: null, nativeActive: false, currentWork: null, cursor: null, loading: false, error: '', waitingForRuntime: false, hasSnapshot: false })
    if (this.state.source === 'native') await this.refresh()
  }
  update(detail: SessionDetail): void {
    if (detail.session.id !== this.state.sessionId) return
    const previousRunning = this.wasRunning
    const previous = this.detail
    if (detail.session.historyMode === 'native' && activeStates.has(detail.session.state)) {
      const previousRun = previous?.items.find(item => item.kind === 'user')?.runId
      const nextRun = detail.items.find(item => item.kind === 'user')?.runId
      if (this.state.source === 'native' && this.state.hasSnapshot) { this.state.runtimePrefix = [...this.state.items]; this.retainedRun = previousRun ?? '' }
      else if (previousRun && nextRun && previousRun !== nextRun && previousRun !== this.retainedRun && !previous?.items.at(-1)?.turn?.codexResumeBlock) { this.state.runtimePrefix = [...new Map([...this.state.runtimePrefix, ...previous!.items].map(item => [item.id, item])).values()]; this.retainedRun = previousRun }
    }
    this.detail = detail; this.wasRunning = this.running()
    if (this.wasRunning) {
      this.cancelPoll()
      this.deferredRead = null; this.state.waitingForRuntime = false
      if (this.state.source !== 'runtime' || this.state.loading) { this.generation++; this.request = null; this.state.loading = false }
      this.state.source = 'runtime'; this.state.activity = null; this.state.nativeActive = false; this.state.currentWork = null
    } else if (previousRunning && this.preferNative && this.available() && !this.runtimeChosen) {
      // A failed/cancelled run can have locally recorded output the vendor never
      // persisted. Keep that visible; offer the native view without hiding it.
      if (incompleteRun(detail)) return
      void this.load(false, true, !detail.items.at(-1)?.turn?.codexResumeBlock)
    }
  }
  showRuntime(): void {
    this.cancelPoll()
    this.generation++; this.request = null; this.deferredRead = null; this.state.loading = false; this.runtimeChosen = true; this.state.source = 'runtime'; this.state.activity = null; this.state.nativeActive = false; this.state.currentWork = null; this.state.error = ''; this.state.waitingForRuntime = false
  }
  runAccepted(sessionId: string): void {
    if (sessionId !== this.state.sessionId) return
    this.cancelPoll()
    if (this.detail?.session.historyMode === 'native' && this.state.source === 'native' && this.state.hasSnapshot) { this.state.runtimePrefix = [...this.state.items]; this.retainedRun = this.detail.items.find(item => item.kind === 'user')?.runId ?? '' }
    this.generation++; this.request = null; this.deferredRead = null; this.state.waitingForRuntime = false; this.state.loading = false; this.state.error = ''; this.state.source = 'runtime'; this.state.activity = null; this.state.nativeActive = false; this.state.currentWork = null; this.wasRunning = true
  }
  async showNative(): Promise<void> {
    if (!this.available() || this.running()) return
    this.runtimeChosen = false; this.preferNative = true; await this.load(false, true)
  }
  refresh(): Promise<void> { return this.load(false) }
  async earlier(): Promise<void> {
    const generation = this.generation, cursor = this.state.cursor
    if (this.request) {
      // A live refresh may be in flight when the user jumps to a previous page.
      await this.request
      if (generation !== this.generation || cursor !== this.state.cursor || this.state.error || this.state.waitingForRuntime) return
    }
    await this.load(true)
  }
  runtimeReady(): void { const pending = this.deferredRead; if (this.state.waitingForRuntime && !this.runtimeChosen && pending) void this.load(pending.more, pending.switchSource, pending.automatic) }
  setWatching(value: boolean): void {
    if (this.watching === value) return
    this.watching = value
    this.cancelPoll()
    if (value && this.state.hasSnapshot) this.catchUp()
    else this.schedulePoll()
  }
  catchUp(): void {
    if (this.watching && !this.disposed && !this.state.waitingForRuntime) void this.poll()
  }
  rolloutChanged(sessionId: string | undefined): void {
    if (!this.watching || this.disposed || this.state.sessionId !== sessionId || this.state.source !== 'native' || this.running()) return
    if (this.historyChanged) return
    this.historyChanged = true
    if (!this.request) this.schedulePoll()
  }
  private cancelPoll(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined }
  private schedulePoll(): void {
    this.cancelPoll()
    if (!this.watching || this.disposed || this.request || this.running() || this.state.source !== 'native'
      || !this.detail || !livePollAgents.has(this.detail.session.agentId) || !this.available() || this.state.waitingForRuntime) return
    const spacing = readSpacing.get(this.detail.session.agentId) ?? { changed: 120, idle: 2000 }
    const delay = this.state.error ? 10000 : this.historyChanged ? Math.max(120, spacing.changed - (Date.now() - this.lastRead)) : spacing.idle
    this.timer = setTimeout(() => { this.timer = undefined; void this.poll() }, delay)
  }
  poll(): Promise<void> {
    if (this.state.source !== 'native' || !this.detail || !livePollAgents.has(this.detail.session.agentId)) return Promise.resolve()
    return this.load(false, false, false, true)
  }
  private load(more: boolean, switchSource = false, automatic = false, latest = false): Promise<void> {
    if (this.disposed || !this.detail || !this.available() || this.running() || this.state.source !== 'native' && !switchSource) return Promise.resolve()
    if (this.request) return this.request
    const session = this.detail.session, generation = this.generation, cursor = more ? this.state.cursor : null
    if (more && !cursor) return Promise.resolve()
    if (!more) this.historyChanged = false
    this.cancelPoll()
    if (!latest) this.state.loading = true
    this.state.error = ''; this.state.waitingForRuntime = false; this.deferredRead = null
    const job = Promise.resolve().then(async () => {
      if (this.disposed || generation !== this.generation) return
      try {
        if (cursor && this.cursors.has(cursor)) throw new Error(t('原生历史分页位置重复，请刷新历史。'))
        let page = await this.reader.nativeHistory({ projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId!, sessionId: session.id, ...(cursor ? { cursor } : {}) })
        if (this.disposed || generation !== this.generation) return
        if (page.thread.id !== session.nativeId || page.thread.agentId !== session.agentId) throw new Error(t('Agent 返回了不同会话的历史，已停止显示。'))
        if (switchSource && this.state.source === 'runtime') {
          const current = this.detail?.items ?? []
          if (automatic && !nativeHistoryCoversRuntime(current, page.items)) return
          if (!page.items.length && current.some(item => ['assistant', 'user', 'tool'].includes(item.kind))) throw new Error(t('原生历史暂未返回记录，已保留当前输出，请稍后重试。'))
        }
        const activity = page.activity ?? null
        const nativeActive = page.thread.active
        const currentWork = page.currentWork ?? null
        const thread = page.thread
        if (thread.goalUnavailable && this.state.thread?.id === thread.id && this.state.thread.goal) {
          thread.goal = this.state.thread.goal
        }
        if (latest && this.state.hasSnapshot) {
          const previous = this.state.items, last = previous.at(-1)?.id
          if (!page.items.length && previous.length) throw new Error(t('原生历史暂未返回记录，已保留当前内容。'))
          let incoming = page.items, cursor = page.nextCursor
          const visited = new Set<string>()
          // Bridge pages until the previous tail is reached; never silently skip intervening replies.
          for (let count = 0; last && !incoming.some(item => item.id === last) && cursor && count < 10; count++) {
            if (visited.has(cursor)) throw new Error(t('原生历史分页位置重复，请刷新历史。'))
            visited.add(cursor)
            page = await this.reader.nativeHistory({ projectId: session.projectId, agentId: session.agentId,
              nativeId: session.nativeId!, sessionId: session.id, cursor })
            if (this.disposed || generation !== this.generation) return
            if (page.thread.id !== session.nativeId || page.thread.agentId !== session.agentId) throw new Error(t('Agent 返回了不同会话的历史。'))
            incoming = [...page.items, ...incoming]
            cursor = page.nextCursor
          }
          const overlap = incoming.find(item => previous.some(old => old.id === item.id))
          if (!overlap && cursor && previous.length) throw new Error(t('新增历史较多，请刷新历史以继续同步。'))
          const prefix = overlap ? previous.slice(0, previous.findIndex(item => item.id === overlap.id)) : []
          const next = [...new Map([...prefix, ...incoming].map(item => [item.id, item])).values()]
          if (JSON.stringify(next) !== JSON.stringify(previous)) this.state.items = next
          if (!prefix.length) { this.state.cursor = cursor; this.cursors.clear() }
        } else {
          if (!more) this.cursors.clear()
          if (cursor) this.cursors.add(cursor)
          this.state.items = [...new Map([...page.items, ...(more ? this.state.items : [])].map(item => [item.id, item])).values()]
          this.state.cursor = page.nextCursor
        }
        this.state.hasSnapshot = true
        if (!more) { this.state.thread = thread; this.state.activity = activity; this.state.nativeActive = nativeActive; this.state.currentWork = currentWork }
        if (switchSource) { this.state.source = 'native'; this.state.runtimePrefix = []; this.retainedRun = '' }
        // Show the latest page and goal first. When tools fill a page, recover the
        // preceding commentary in native order, including the tools between replies.
        const contextStart = currentWork?.outputContextStartId
        if (!more && contextStart && activity && ['running', 'unconfirmed'].includes(activity.state)) {
          for (let count = 0; count < 2; count++) {
            const older = this.state.cursor
            if (!older || this.state.items[0]?.turnId !== activity.turnId || this.state.items.some(item => item.id === contextStart)) break
            if (this.cursors.has(older)) throw new Error(t('原生历史分页位置重复，请刷新历史。'))
            const preceding = await this.reader.nativeHistory({ projectId: session.projectId, agentId: session.agentId,
              nativeId: session.nativeId!, sessionId: session.id, cursor: older })
            if (this.disposed || generation !== this.generation) return
            if (preceding.thread.id !== thread.id || preceding.thread.agentId !== thread.agentId) throw new Error(t('Agent 返回了不同会话的历史。'))
            this.cursors.add(older)
            this.state.items = [...new Map([...preceding.items, ...this.state.items].map(item => [item.id, item])).values()]
            this.state.cursor = preceding.nextCursor
          }
        }
      } catch (error) {
        if (!this.disposed && generation === this.generation) {
          if (this.state.activity?.state === 'running') this.state.activity = { ...this.state.activity, state: 'unconfirmed' }
          if (this.state.currentWork) this.state.currentWork = { ...this.state.currentWork, coverage: 'unavailable' }
          if (runtimeUpdateRequired(error)) { this.deferredRead = { more, switchSource, automatic }; this.state.waitingForRuntime = true }
          else this.state.error = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('读取原生历史失败。')
        }
      } finally {
        if (generation === this.generation) { this.lastRead = Date.now(); this.state.loading = false; this.request = null; this.schedulePoll() }
      }
    })
    this.request = job
    return job
  }
  dispose(): void { this.cancelPoll(); this.disposed = true; this.generation++; this.request = null }
}

export function emptyNativeTranscript(): NativeTranscriptState { return { sessionId: '', source: 'runtime', items: [], runtimePrefix: [], thread: null, activity: null, nativeActive: false, currentWork: null, cursor: null, loading: false, error: '', waitingForRuntime: false, hasSnapshot: false } }
