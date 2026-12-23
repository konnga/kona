import { t } from '@kona/shared/i18n'
import { USAGE_POLL_MS, visibleAgentUsage, usageRequestFailure, type AgentUsage, type AgentUsageReadMode, type AgentUsageSubscription, type AgentUsageTarget, type AgentUsageUpdate } from '@kona/shared/agent-usage'

export interface UsageWindow {
  active(): boolean
  send(update: AgentUsageUpdate): void
}
interface Pending { mode: AgentUsageReadMode; follow?: AgentUsageReadMode }
interface Viewer { window: UsageWindow; subscription: AgentUsageSubscription | null; generation: number; samples: Map<string, AgentUsage>; pending: Map<string, Pending>; startup?: ReturnType<typeof setTimeout> }
export class AgentUsageMonitor {
  private viewers = new Map<number, Viewer>()
  private interval: ReturnType<typeof setInterval>
  private expiry: ReturnType<typeof setTimeout> | undefined
  constructor(private read: (target: AgentUsageTarget, mode: AgentUsageReadMode) => Promise<AgentUsage>, private available: () => boolean) {
    this.interval = setInterval(() => { for (const viewer of this.viewers.values()) if (viewer.window.active()) this.run(viewer, 'poll') }, USAGE_POLL_MS)
    this.interval.unref?.()
  }
  attach(id: number, window: UsageWindow) { this.detach(id); this.viewers.set(id, { window, subscription: null, generation: 0, samples: new Map(), pending: new Map() }) }
  watch(id: number, subscription: AgentUsageSubscription) {
    const viewer = this.viewers.get(id)
    if (!viewer) throw new Error(t('窗口已关闭。'))
    viewer.generation++; viewer.subscription = subscription; viewer.samples.clear(); viewer.pending.clear()
    if (viewer.startup) clearTimeout(viewer.startup)
    this.run(viewer, 'cached')
    viewer.startup = setTimeout(() => { delete viewer.startup; this.activate(id) }, 1000)
    viewer.startup.unref?.()
    this.scheduleExpiry()
  }
  unwatch(id: number, subscriptionId?: string) {
    const viewer = this.viewers.get(id)
    if (!viewer || subscriptionId !== undefined && viewer.subscription?.id !== subscriptionId) return
    viewer.generation++; viewer.subscription = null; viewer.pending.clear(); viewer.samples.clear()
    if (viewer.startup) clearTimeout(viewer.startup)
    delete viewer.startup; this.scheduleExpiry()
  }
  activate(id: number) { const viewer = this.viewers.get(id); if (viewer?.window.active()) this.run(viewer, 'activation') }
  reconnect() { for (const viewer of this.viewers.values()) { viewer.generation++; viewer.samples.clear(); viewer.pending.clear(); if (this.available()) this.run(viewer, viewer.window.active() ? 'activation' : 'cached') }; this.scheduleExpiry() }
  async request(id: number, target: AgentUsageTarget, force: boolean) {
    const viewer = this.viewers.get(id)
    const subscribed = viewer?.subscription?.targets.some(value => value.agentId === target.agentId && value.sessionId === target.sessionId)
    if (viewer && subscribed) return this.update(viewer, target, force ? 'manual' : 'activation', true)
    return this.read(target, force ? 'manual' : 'activation')
  }
  detach(id: number) { this.unwatch(id); this.viewers.delete(id) }
  close() { clearInterval(this.interval); if (this.expiry) clearTimeout(this.expiry); for (const id of this.viewers.keys()) this.detach(id) }
  private run(viewer: Viewer, mode: AgentUsageReadMode) {
    if (!this.available() || !viewer.subscription) return
    for (const target of viewer.subscription.targets) void this.update(viewer, target, mode)
  }
  private async update(viewer: Viewer, target: AgentUsageTarget, mode: AgentUsageReadMode, requested = false): Promise<AgentUsage | undefined> {
    const subscriptionId = viewer.subscription!.id, generation = viewer.generation
    const key = JSON.stringify([target.agentId, target.sessionId ?? ''])
    const pending = viewer.pending.get(key)
    if (pending && !requested) { if (pending.mode === 'cached' && mode !== 'cached') pending.follow = mode; return }
    const job: Pending = { mode }; viewer.pending.set(key, job)
    const current = () => viewer.subscription?.id === subscriptionId && viewer.generation === generation && viewer.pending.get(key) === job && this.available()
    const previous = viewer.samples.get(key)
    if (mode !== 'cached') viewer.window.send({ subscriptionId, agentId: target.agentId, loading: true, ...(previous ? { usage: visibleAgentUsage(previous) } : {}) })
    try {
      const usage = await this.read(target, mode)
      if (current()) {
        viewer.samples.set(key, usage)
        viewer.window.send({ subscriptionId, agentId: target.agentId, loading: false, usage: visibleAgentUsage(usage) })
      }
      return usage
    } catch (error) {
      if (current()) viewer.window.send({ subscriptionId, agentId: target.agentId, loading: false, usage: usageRequestFailure(target.agentId, '', error) })
      if (requested) throw error
    } finally {
      const follow = current() ? job.follow : undefined
      if (viewer.pending.get(key) === job) viewer.pending.delete(key)
      if (follow && viewer.window.active()) void this.update(viewer, target, follow)
      this.scheduleExpiry()
    }
  }
  // Expiry updates presentation even while a window is hidden. It never reads a provider.
  private scheduleExpiry() {
    if (this.expiry) clearTimeout(this.expiry)
    this.expiry = undefined
    const now = Date.now(), times: number[] = []
    for (const viewer of this.viewers.values()) for (const sample of viewer.samples.values()) {
      if (!sample.windows.length && !sample.balance) continue
      if (sample.expiresAt !== undefined && sample.expiresAt > now) times.push(sample.expiresAt)
      for (const window of sample.windows) if (window.resetsAt !== null && window.resetsAt > now) times.push(window.resetsAt)
    }
    if (!times.length) return
    this.expiry = setTimeout(() => {
      this.expiry = undefined
      for (const viewer of this.viewers.values()) {
        if (!viewer.subscription || !this.available()) continue
        for (const [key, sample] of viewer.samples) {
          const usage = visibleAgentUsage(sample)
          if (usage !== sample) { viewer.samples.set(key, usage); viewer.window.send({ subscriptionId: viewer.subscription.id, agentId: sample.agentId, usage, loading: viewer.pending.has(key) }) }
        }
      }
      this.scheduleExpiry()
    }, Math.min(Math.max(1, Math.min(...times) - now), 2147483647))
    this.expiry.unref?.()
  }
}
