import { t } from './i18n'
import type { WorkBuddyBridge, WorkBuddyMessage, WorkBuddyMessagePage } from '../../shared/workbuddy'

export interface WorkBuddyFeedState {
  messages: WorkBuddyMessage[]; nextOffset: number | null; loading: boolean; error: string
  truncated: boolean; lastUpdatedAt: number | null
}
export const emptyWorkBuddyFeed = (): WorkBuddyFeedState => ({ messages: [], nextOffset: null, loading: false, error: '', truncated: false, lastUpdatedAt: null })
type Scheduler = { set(action: () => void, delay: number): unknown; clear(handle: unknown): void }
const schedule: Scheduler = { set: (action, delay) => setTimeout(action, delay), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) }

/** A bounded view of the account's shared inbox, never a task-completion signal. */
export class WorkBuddyFeed {
  private active = false
  private generation = 0
  private timer: unknown = null
  private pending: Promise<void> | null = null
  private failures = 0
  private polls = 0
  constructor(readonly state: WorkBuddyFeedState, private api: Pick<WorkBuddyBridge, 'workbuddyMessages'>, private scheduler: Scheduler = schedule) {}
  setActive(value: boolean): void {
    if (this.active === value) return
    this.active = value; this.generation++; this.clearTimer()
    if (value) { if (!this.pending) void this.read('latest'); }
    else this.state.loading = false
  }
  reset(): void {
    this.setActive(false); this.generation++; this.failures = 0; this.polls = 0
    Object.assign(this.state, emptyWorkBuddyFeed())
  }
  refresh(): Promise<void> { this.clearTimer(); return this.read('latest') }
  earlier(): Promise<void> { this.clearTimer(); return this.read('earlier') }
  whenIdle(): Promise<void> { return this.pending ?? Promise.resolve() }
  private clearTimer(): void { if (this.timer !== null) this.scheduler.clear(this.timer); this.timer = null }
  private next(): void {
    if (!this.active || this.pending || this.timer !== null) return
    const delay = Math.min(60000, 5000 * 2 ** Math.min(this.failures, 4))
    this.timer = this.scheduler.set(() => { this.timer = null; void this.read(++this.polls % 6 === 0 ? 'latest' : 'incremental') }, delay)
  }
  private read(mode: 'latest' | 'earlier' | 'incremental'): Promise<void> {
    if (!this.active) return Promise.resolve()
    if (this.pending) return this.pending
    if (mode === 'earlier' && this.state.nextOffset === null) { this.next(); return Promise.resolve() }
    const generation = this.generation, latest = this.state.messages.at(-1)?.id
    const input = mode === 'earlier' ? { offset: this.state.nextOffset! } : mode === 'incremental' && latest ? { afterId: latest } : { offset: 0 }
    this.state.loading = true
    this.pending = Promise.resolve().then(async () => {
      try {
        const page = await this.api.workbuddyMessages(input)
        if (!this.active || generation !== this.generation) return
        this.merge(page, mode)
        this.state.error = ''; this.failures = 0; this.state.lastUpdatedAt = Date.now()
      } catch (error) {
        if (!this.active || generation !== this.generation) return
        this.failures++
        this.state.error = error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('消息读取失败。')
      } finally {
        if (generation === this.generation) this.state.loading = false
        this.pending = null
        // If hidden then reopened during a request, fetch a fresh first page.
        if (this.active && generation !== this.generation) void this.read('latest')
        else this.next()
      }
    })
    return this.pending
  }
  private merge(page: WorkBuddyMessagePage, mode: 'latest' | 'earlier' | 'incremental'): void {
    const previousIds = new Set(this.state.messages.map(message => message.id))
    const merged = [...new Map([...this.state.messages, ...page.messages].map(message => [message.id, message])).values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    if (mode === 'earlier') {
      const newMessages = page.messages.some(message => !previousIds.has(message.id))
      // Offsets shift as new inbox messages arrive; repeated pages must not loop forever.
      if (page.nextOffset !== null && !newMessages) throw new Error(t('历史分页没有返回更早消息，请刷新后重试。'))
      this.state.nextOffset = page.nextOffset
    } else if (!this.state.messages.length) this.state.nextOffset = page.nextOffset
    else if (this.state.nextOffset !== null) this.state.nextOffset += page.messages.filter(message => !previousIds.has(message.id)).length
    let bytes = merged.reduce((total, message) => total + message.text.length * 2, 0), start = 0
    while (start < merged.length && (merged.length - start > 1000 || bytes > 8 * 1024 * 1024)) { bytes -= merged[start]!.text.length * 2; start++ }
    if (start) { this.state.truncated = true; this.state.nextOffset = null }
    this.state.messages = merged.slice(start)
  }
}
