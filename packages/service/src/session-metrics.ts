import { t } from '@kona/shared/i18n'
import type { OutputProgress, SessionMetrics, SessionUsage, SessionUsageUpdate } from '@kona/shared/session-metrics'
import type { Store } from './store'
import type { AgentProfiles } from './agent-profiles'
import type { NativeHistoryService } from './native-history-service'
import type { CodexHistory } from './agents/codex-history'
import type { ClaudeHistory } from './agents/claude-history'
import type { DshHistory } from './agents/dsh-history'
import type { WorkbuddyHistory } from './agents/workbuddy-history'
import type { ZcodeHistory } from './agents/zcode-history'
import { emptySessionUsage, mergeUsage } from './session-usage'

interface MetricsHost {
  store: Pick<Store, 'session' | 'sessionRuns' | 'sessionTiming' | 'setting' | 'setSetting'>
  profiles: Pick<AgentProfiles, 'bound'>
  history: Pick<NativeHistoryService, 'use'>
  running(id: string): boolean
  live?(id: string): OutputProgress | undefined
}
interface NativeUsageRead { at: number; revision: string; error: string | null; pending?: Promise<void> }

/** Session usage persistence and native backfill have one owner, independent of run execution. */
export class SessionMetricsService {
  private reads = new Map<string, NativeUsageRead>()
  private stopped = false
  constructor(private host: MetricsHost) {}
  usage(id: string): SessionUsage {
    const session = this.host.store.session(id)
    try {
      const saved = JSON.parse(this.host.store.setting(`session.${id}.usage`) ?? 'null')
      if (!saved || saved.nativeId !== session.nativeId) return emptySessionUsage()
      return mergeUsage(emptySessionUsage(), saved, typeof saved.updatedAt === 'number' ? saved.updatedAt : Date.now())
    } catch { return emptySessionUsage() }
  }
  record(id: string, update: SessionUsageUpdate, observedAt = Date.now()): void {
    const previous = this.usage(id), next = mergeUsage(previous, update, observedAt)
    if (next === previous) return
    this.host.store.setSetting(`session.${id}.usage`, JSON.stringify({ ...next, nativeId: this.host.store.session(id).nativeId }))
  }
  async read(id: string, refresh = false): Promise<SessionMetrics> {
    if (this.stopped) throw new Error(t('后台正在退出'))
    const session = this.host.store.session(id)
    let usageError: string | null = null
    const running = this.host.running(id)
    // DSH sends context updates at model settlement. Refresh on new activity only.
    const liveDsh = running && session.agentId === 'dsh'
    const timing = running ? this.host.store.sessionTiming(id) : null
    const observed = liveDsh ? this.usage(id).updatedAt : null
    const liveUpdate = observed != null && timing?.activeStartedAt != null && observed >= timing.activeStartedAt
    if (['dsh', 'codex', 'claude', 'workbuddy', 'workbuddy-ai', 'zcode'].includes(session.agentId) && session.nativeId && (!running || liveUpdate)) {
      const latest = timing ? timing.latest : this.host.store.sessionRuns(id)[0]
      const savedSelectionRaw = this.host.store.setting(`session.${id}.codex-model`)
      let selectedContextLimit: number | null = null
      try {
        const parsed = savedSelectionRaw ? JSON.parse(savedSelectionRaw) as { contextWindow?: string | null } : null
        const n = parsed?.contextWindow ? Number(parsed.contextWindow) : 0
        if (Number.isSafeInteger(n) && n > 0) selectedContextLimit = n
      } catch {}
      const revision = `${session.nativeId}:${latest?.id ?? ''}:${latest?.endedAt ?? ''}:${selectedContextLimit ?? ''}:${observed ?? ''}`
      let entry = this.reads.get(id)
      const age = entry ? Date.now() - entry.at : Infinity
      const expired = !liveDsh && age > (entry?.error ? 15000 : 60000)
      if (!entry?.pending && (!liveDsh || age >= 2000) && (refresh || expired || entry?.revision !== revision)) {
        if (this.reads.size >= 100) {
          for (const [key, value] of this.reads) {
            if (!value.pending) { this.reads.delete(key); break }
          }
        }
        entry = { at: Date.now(), revision, error: null }
        const current = entry
        current.pending = this.host.history.use({ projectId: session.projectId, agentId: session.agentId,
          cwd: session.cwd, profileId: this.host.profiles.bound(id), priority: false,
        }, async reader => {
          const snapshot = session.agentId === 'codex'
            ? await (reader as CodexHistory).metrics(session.nativeId!)
            : session.agentId === 'claude'
              ? await (reader as ClaudeHistory).metrics(session.nativeId!)
              : session.agentId === 'workbuddy' || session.agentId === 'workbuddy-ai'
                ? await (reader as WorkbuddyHistory).metrics(session.nativeId!, selectedContextLimit)
                : session.agentId === 'zcode'
                  ? await (reader as ZcodeHistory).metrics(session.nativeId!)
                  : null
          const dsh = session.agentId === 'dsh' ? await (reader as DshHistory).metrics(session.nativeId!) : null
          const latestNow = this.host.store.sessionRuns(id)[0]
          if (this.stopped || this.host.running(id) !== running || latestNow?.id !== latest?.id || latestNow?.endedAt !== latest?.endedAt
            || this.host.store.session(id).nativeId !== session.nativeId) return
          if (snapshot) {
            const existing = this.usage(id)
            const snapshotContext = snapshot.usage.context
            const preservedContext = snapshotContext
              && snapshotContext.limit === null
              && existing.context?.limit != null
              && snapshotContext.used === existing.context.used
              ? { ...snapshotContext, limit: existing.context.limit }
              : snapshotContext
            const usageUpdate = preservedContext !== snapshotContext
              ? { ...snapshot.usage, ...(preservedContext ? { context: preservedContext } : {}) }
              : snapshot.usage
            const shouldRecord = snapshot.observedAt >= (existing.updatedAt ?? 0)
              || (!existing.tokens && Boolean(usageUpdate.tokens))
              || (!existing.context && Boolean(usageUpdate.context))
              || (existing.context?.limit == null && usageUpdate.context?.limit != null)
              || (selectedContextLimit !== null && existing.context?.limit !== selectedContextLimit)
            if (shouldRecord) this.record(id, usageUpdate, Math.max(snapshot.observedAt, existing.updatedAt ?? 0))
          } else if (dsh && !running) this.record(id, { ...dsh, scope: 'session' })
          else if (dsh?.decode) this.record(id, { decode: dsh.decode }, this.usage(id).updatedAt ?? Date.now())
        }).catch(() => {
          const label = session.agentId === 'codex'
            ? 'Codex'
            : session.agentId === 'claude'
              ? 'Claude Code'
              : session.agentId === 'workbuddy' || session.agentId === 'workbuddy-ai'
                ? 'WorkBuddy'
                : session.agentId === 'zcode'
                  ? 'ZCode'
                  : 'DSH'
          current.error = t('{0} 原生 token 统计暂时无法读取。', { 0: label })
        }).finally(() => {
          current.at = Date.now()
          delete current.pending
        })
        this.reads.set(id, current)
      }
      if (!liveDsh) {
        await entry?.pending
        if (entry && entry.revision !== revision && !this.stopped && !this.host.running(id)) return this.read(id, refresh)
        usageError = entry?.error ?? null
      }
    }
    const live = running ? this.host.live?.(id) : undefined
    return { sessionId: id, ...(live ? { live } : {}), usage: this.usage(id), timing: timing ?? this.host.store.sessionTiming(id), sampledAt: Date.now(), usageError }
  }
  stop(): void { this.stopped = true }
  async close(): Promise<void> {
    this.stop()
    await Promise.allSettled([...this.reads.values()].flatMap(entry => entry.pending ? [entry.pending] : []))
    this.reads.clear()
  }
}
