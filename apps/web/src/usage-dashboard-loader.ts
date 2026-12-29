import type { UsageDashboard, UsageQuery } from '@kona/shared/usage-dashboard'

const FRESH_MS = 60000, MAX_VIEWS = 12
type ReadDashboard = (query: UsageQuery, refresh?: boolean) => Promise<UsageDashboard>

/** Window-local numeric views survive navigation; collection never gates cached reads. */
export class UsageDashboardLoader {
  private views = new Map<string, { data: UsageDashboard; at: number }>()
  private reads = new Map<string, Promise<UsageDashboard>>()
  private collecting: Promise<void> | null = null
  private refreshedAt = -Infinity
  private generation = 0
  private context = ''
  constructor(private request: ReadDashboard, private now = Date.now) {}
  private key(query: UsageQuery) {
    const day = query.date || new Intl.DateTimeFormat('en-CA', { timeZone: query.timeZone }).format(this.now())
    return JSON.stringify([query.days, query.timeZone, day, query.startDate || '', query.endDate || '', query.agent || '', [...query.agents ?? []].sort(), query.project || '', query.scope || 'all', query.model || '', query.session || '', query.hour ?? null])
  }
  private save(key: string, data: UsageDashboard) {
    this.views.delete(key); this.views.set(key, { data, at: this.now() })
    while (this.views.size > MAX_VIEWS) this.views.delete(this.views.keys().next().value!)
  }
  peek(query: UsageQuery) { return this.views.get(this.key(query))?.data }
  get shouldRefresh() { return !!this.collecting || this.now() - this.refreshedAt >= FRESH_MS }
  invalidate() { this.generation++; this.views.clear(); this.reads.clear() }
  setContext(value: string) {
    if (value !== this.context) { this.context = value; this.invalidate() }
  }
  read(query: UsageQuery): Promise<UsageDashboard> {
    const key = this.key(query), cached = this.views.get(key)
    if (cached && this.now() - cached.at < FRESH_MS) return Promise.resolve(cached.data)
    const pending = this.reads.get(key)
    if (pending) return pending
    const generation = this.generation
    const read = this.request(query, false).then(data => { if (generation === this.generation) this.save(key, data); return data }).finally(() => { if (this.reads.get(key) === read) this.reads.delete(key) })
    this.reads.set(key, read)
    return read
  }
  refresh(query: UsageQuery): Promise<void> {
    if (this.collecting) return this.collecting
    const key = this.key(query)
    this.refreshedAt = this.now()
    this.collecting = this.request(query, true).then(data => {
      this.invalidate(); this.save(key, data)
    }).finally(() => { this.collecting = null })
    return this.collecting
  }
}

export const usageDashboardLoader = new UsageDashboardLoader((query, refresh) => window.desktop!.usageDashboard(query, refresh))
