import type { RuntimeBridge, SessionDetail } from '../../shared/protocol'
import type { ChatItem } from '../../shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '../../shared/native-history'

export interface NativeTranscriptState {
  sessionId: string
  source: 'native' | 'runtime'
  items: ChatItem[]
  cursor: string | null
  loading: boolean
  error: string
  hasSnapshot: boolean
}
const activeStates = new Set(['starting', 'running', 'awaiting', 'stopping'])
function incompleteRun(detail: SessionDetail | null): boolean {
  const last = detail?.items.at(-1)
  return detail?.session.state === 'error' || last?.title === '已停止' || last?.title === '运行失败' || last?.title === '运行已中断'
}
type Reader = Pick<RuntimeBridge, 'nativeHistory'>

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
  constructor(readonly state: NativeTranscriptState, private reader: Reader) {}
  available(): boolean { return !!this.detail?.session.nativeId && NATIVE_HISTORY_AGENTS.includes(this.detail.session.agentId) }
  running(): boolean { return !!this.detail && activeStates.has(this.detail.session.state) }
  async select(detail: SessionDetail | null): Promise<void> {
    this.generation++; this.request = null; this.cursors.clear(); this.runtimeChosen = false; this.detail = detail
    this.wasRunning = this.running()
    this.preferNative = !!detail?.session.nativeLinked || detail?.session.historyMode === 'native'
    Object.assign(this.state, { sessionId: detail?.session.id ?? '', source: this.preferNative && this.available() && !this.running() && !incompleteRun(detail) ? 'native' : 'runtime', items: [], cursor: null, loading: false, error: '', hasSnapshot: false })
    if (this.state.source === 'native') await this.refresh()
  }
  update(detail: SessionDetail): void {
    if (detail.session.id !== this.state.sessionId) return
    const previousRunning = this.wasRunning
    this.detail = detail; this.wasRunning = this.running()
    if (this.wasRunning) {
      if (this.state.source !== 'runtime' || this.state.loading) { this.generation++; this.request = null; this.state.loading = false }
      this.state.source = 'runtime'
    } else if (previousRunning && this.preferNative && this.available() && !this.runtimeChosen) {
      // A failed/cancelled run can have locally recorded output the vendor never
      // persisted. Keep that visible; offer the native view without hiding it.
      if (incompleteRun(detail)) return
      this.state.source = 'native'; void this.refresh()
    }
  }
  showRuntime(): void {
    this.generation++; this.request = null; this.state.loading = false; this.runtimeChosen = true; this.state.source = 'runtime'; this.state.error = ''
  }
  runAccepted(sessionId: string): void {
    if (sessionId !== this.state.sessionId) return
    this.generation++; this.request = null; this.state.loading = false; this.state.error = ''; this.state.source = 'runtime'; this.wasRunning = true
  }
  async showNative(): Promise<void> {
    if (!this.available() || this.running()) return
    this.runtimeChosen = false; this.preferNative = true; this.state.source = 'native'; await this.refresh()
  }
  refresh(): Promise<void> { return this.load(false) }
  earlier(): Promise<void> { return this.load(true) }
  private load(more: boolean): Promise<void> {
    if (this.disposed || !this.detail || !this.available() || this.running() || this.state.source !== 'native') return Promise.resolve()
    if (this.request) return this.request
    const session = this.detail.session, generation = this.generation, cursor = more ? this.state.cursor : null
    if (more && !cursor) return Promise.resolve()
    this.state.loading = true; this.state.error = ''
    const job = Promise.resolve().then(async () => {
      try {
        if (cursor && this.cursors.has(cursor)) throw new Error('原生历史分页位置重复，请刷新历史。')
        const page = await this.reader.nativeHistory({ projectId: session.projectId, agentId: session.agentId, nativeId: session.nativeId!, ...(cursor ? { cursor } : {}) })
        if (this.disposed || generation !== this.generation) return
        if (page.thread.id !== session.nativeId || page.thread.agentId !== session.agentId) throw new Error('Agent 返回了不同会话的历史，已停止显示。')
        if (!more) this.cursors.clear()
        if (cursor) this.cursors.add(cursor)
        this.state.items = [...new Map([...page.items, ...(more ? this.state.items : [])].map(item => [item.id, item])).values()]
        this.state.cursor = page.nextCursor; this.state.hasSnapshot = true
      } catch (error) {
        if (!this.disposed && generation === this.generation) this.state.error = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '读取原生历史失败。'
      } finally {
        if (generation === this.generation) { this.state.loading = false; this.request = null }
      }
    })
    this.request = job
    return job
  }
  dispose(): void { this.disposed = true; this.generation++; this.request = null }
}

export function emptyNativeTranscript(): NativeTranscriptState { return { sessionId: '', source: 'runtime', items: [], cursor: null, loading: false, error: '', hasSnapshot: false } }
