import type { RuntimeBridge, SessionDetail } from '../../shared/protocol'
import type { ChatItem } from '../../shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'
import { runtimeUpdateRequired } from '../../shared/runtime'

export interface NativeTranscriptState {
  sessionId: string
  source: 'native' | 'runtime'
  items: ChatItem[]
  cursor: string | null
  loading: boolean
  error: string
  hasSnapshot: boolean
  waitingForRuntime: boolean
  runtimePrefix: ChatItem[]
}
export interface NativeTranscriptView {
  sessionId: string; nativeId: string; agentId: string; updatedAt: number; items: ChatItem[]; cursor: string | null; cursors: string[]
}
const activeStates = new Set(['starting', 'running', 'awaiting', 'stopping'])
function incompleteRun(detail: SessionDetail | null): boolean {
  const last = detail?.items.at(-1)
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
  private deferredRead: { more: boolean; switchSource: boolean; automatic: boolean } | null = null
  constructor(readonly state: NativeTranscriptState, private reader: Reader) {}
  available(): boolean { return !!this.detail?.session.nativeId && NATIVE_HISTORY_AGENTS.includes(this.detail.session.agentId) }
  running(): boolean { return !!this.detail && activeStates.has(this.detail.session.state) }
  captureView(): NativeTranscriptView | null {
    const session = this.detail?.session
    if (!session?.nativeId || this.state.source !== 'native' || !this.state.hasSnapshot || this.state.loading || this.running()) return null
    return { sessionId: session.id, nativeId: session.nativeId, agentId: session.agentId, updatedAt: session.updatedAt, items: [...this.state.items], cursor: this.state.cursor, cursors: [...this.cursors] }
  }
  restoreView(view: NativeTranscriptView | null): boolean {
    const session = this.detail?.session
    if (!view || !session || session.id !== view.sessionId || session.nativeId !== view.nativeId || session.agentId !== view.agentId || session.updatedAt !== view.updatedAt || this.running() || incompleteRun(this.detail)) return false
    this.generation++; this.request = null; this.deferredRead = null; this.cursors = new Set(view.cursors); this.runtimeChosen = false; this.preferNative = true; this.retainedRun = ''
    Object.assign(this.state, { source: 'native', items: [...view.items], runtimePrefix: [], cursor: view.cursor, loading: false, error: '', waitingForRuntime: false, hasSnapshot: true })
    return true
  }
  async select(detail: SessionDetail | null): Promise<void> {
    this.generation++; this.request = null; this.deferredRead = null; this.cursors.clear(); this.runtimeChosen = false; this.detail = detail; this.retainedRun = ''
    this.wasRunning = this.running()
    this.preferNative = !!detail?.session.nativeLinked || detail?.session.historyMode === 'native'
    Object.assign(this.state, { sessionId: detail?.session.id ?? '', source: this.preferNative && this.available() && !this.running() && !incompleteRun(detail) ? 'native' : 'runtime', items: [], runtimePrefix: [], cursor: null, loading: false, error: '', waitingForRuntime: false, hasSnapshot: false })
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
      else if (previousRun && nextRun && previousRun !== nextRun && previousRun !== this.retainedRun) { this.state.runtimePrefix = [...new Map([...this.state.runtimePrefix, ...previous!.items].map(item => [item.id, item])).values()]; this.retainedRun = previousRun }
    }
    this.detail = detail; this.wasRunning = this.running()
    if (this.wasRunning) {
      this.deferredRead = null; this.state.waitingForRuntime = false
      if (this.state.source !== 'runtime' || this.state.loading) { this.generation++; this.request = null; this.state.loading = false }
      this.state.source = 'runtime'
    } else if (previousRunning && this.preferNative && this.available() && !this.runtimeChosen) {
      // A failed/cancelled run can have locally recorded output the vendor never
      // persisted. Keep that visible; offer the native view without hiding it.
      if (incompleteRun(detail)) return
      void this.load(false, true, true)
    }
  }
  showRuntime(): void {
    this.generation++; this.request = null; this.deferredRead = null; this.state.loading = false; this.runtimeChosen = true; this.state.source = 'runtime'; this.state.error = ''; this.state.waitingForRuntime = false
  }
  runAccepted(sessionId: string): void {
    if (sessionId !== this.state.sessionId) return
    if (this.detail?.session.historyMode === 'native' && this.state.source === 'native' && this.state.hasSnapshot) { this.state.runtimePrefix = [...this.state.items]; this.retainedRun = this.detail.items.find(item => item.kind === 'user')?.runId ?? '' }
    this.generation++; this.request = null; this.deferredRead = null; this.state.waitingForRuntime = false; this.state.loading = false; this.state.error = ''; this.state.source = 'runtime'; this.wasRunning = true
  }
  async showNative(): Promise<void> {
    if (!this.available() || this.running()) return
    this.runtimeChosen = false; this.preferNative = true; await this.load(false, true)
  }
  refresh(): Promise<void> { return this.load(false) }
  earlier(): Promise<void> { return this.load(true) }
  runtimeReady(): void { const pending = this.deferredRead; if (this.state.waitingForRuntime && !this.runtimeChosen && pending) void this.load(pending.more, pending.switchSource, pending.automatic) }
  private load(more: boolean, switchSource = false, automatic = false): Promise<void> {
    if (this.disposed || !this.detail || !this.available() || this.running() || this.state.source !== 'native' && !switchSource) return Promise.resolve()
    if (this.request) return this.request
    const session = this.detail.session, generation = this.generation, cursor = more ? this.state.cursor : null
    if (more && !cursor) return Promise.resolve()
    this.state.loading = true; this.state.error = ''; this.state.waitingForRuntime = false; this.deferredRead = null
    const job = Promise.resolve().then(async () => {
      try {
        if (cursor && this.cursors.has(cursor)) throw new Error('原生历史分页位置重复，请刷新历史。')
        const page = await this.reader.nativeHistory({ projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId!, ...(cursor ? { cursor } : {}) })
        if (this.disposed || generation !== this.generation) return
        if (page.thread.id !== session.nativeId || page.thread.agentId !== session.agentId) throw new Error('Agent 返回了不同会话的历史，已停止显示。')
        if (switchSource && this.state.source === 'runtime') {
          const current = this.detail?.items ?? []
          if (automatic && !nativeHistoryCoversRuntime(current, page.items)) return
          if (!page.items.length && current.some(item => ['assistant', 'user', 'tool'].includes(item.kind))) throw new Error('原生历史暂未返回记录，已保留当前输出，请稍后重试。')
        }
        if (!more) this.cursors.clear()
        if (cursor) this.cursors.add(cursor)
        this.state.items = [...new Map([...page.items, ...(more ? this.state.items : [])].map(item => [item.id, item])).values()]
        this.state.cursor = page.nextCursor; this.state.hasSnapshot = true
        if (switchSource) { this.state.source = 'native'; this.state.runtimePrefix = []; this.retainedRun = '' }
      } catch (error) {
        if (!this.disposed && generation === this.generation) {
          if (runtimeUpdateRequired(error)) { this.deferredRead = { more, switchSource, automatic }; this.state.waitingForRuntime = true }
          else this.state.error = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '读取原生历史失败。'
        }
      } finally {
        if (generation === this.generation) { this.state.loading = false; this.request = null }
      }
    })
    this.request = job
    return job
  }
  dispose(): void { this.disposed = true; this.generation++; this.request = null }
}

export function emptyNativeTranscript(): NativeTranscriptState { return { sessionId: '', source: 'runtime', items: [], runtimePrefix: [], cursor: null, loading: false, error: '', waitingForRuntime: false, hasSnapshot: false } }
