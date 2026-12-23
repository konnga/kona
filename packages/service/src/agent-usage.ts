import { t } from '@kona/shared/i18n'
import type { AgentInfo } from '@kona/shared/protocol'
import type { WorkbuddyRuntimeCredential } from '@kona/shared/workbuddy-runtime'
import { USAGE_FRESH_MS, USAGE_POLL_MS, USAGE_STALE_MS, USAGE_LIMITED_STALE_MS, visibleAgentUsage, type AgentUsage, type AgentUsageReadMode } from '@kona/shared/agent-usage'
import { readAgentUsage, type UsageResult } from './agents/usage'
import { usageCredentialStamp } from './usage-credential-stamp'

export interface UsageContext { agent: AgentInfo; profileId: string; profileKind?: 'native' | 'api'; revision: string; cwd: string; environment: () => Promise<NodeJS.ProcessEnv>; workbuddyCredential?: () => WorkbuddyRuntimeCredential | undefined }
interface Sample { value: AgentUsage; failures: number; credentialStamp?: string }
interface Job { agentId: string; abort: AbortController; done: Promise<AgentUsage> }
const cancelled = (): UsageResult => ({ state: 'unavailable', detail: t('额度读取已取消，请刷新。'), windows: [], failureKind: 'cancelled' })

export class AgentUsageReader {
  private cache = new Map<string, Sample>()
  private jobs = new Map<string, Job>()
  private blockedCommands = new Set<string>()
  private lanes = { antigravity: new Set<Promise<void>>(), shared: new Set<Promise<void>>() }
  private closed = false
  constructor(private read = readAgentUsage, private credentialStamp = usageCredentialStamp) {}
  activeCount() { return this.jobs.size }
  async get(context: UsageContext, trigger: AgentUsageReadMode | boolean = 'activation'): Promise<AgentUsage> {
    if (this.closed) throw new Error(t('后台正在退出'))
    const mode = typeof trigger === 'boolean' ? trigger ? 'manual' : 'activation' : trigger
    const { agent, profileId } = context
    const key = JSON.stringify([agent.id, agent.command, agent.version, profileId, context.revision])
    const commandKey = JSON.stringify([agent.id, agent.command, agent.version])
    let old = this.cache.get(key)
    const credentialRevision = agent.id === 'dsh' ? await this.credentialStamp(context).catch(() => undefined) : undefined
    if (agent.id === 'dsh' && old) {
      const stamp = credentialRevision
      if (stamp !== undefined && old.credentialStamp !== undefined && stamp !== old.credentialStamp) { this.cache.delete(key); old = undefined }
    }
    const now = Date.now()
    const base: AgentUsage = { agentId: agent.id, profileId, state: 'idle', detail: t('等待窗口激活后读取额度。'), checkedAt: 0, updatedAt: null, windows: [] }
    if (!agent.installed || !agent.command || !['codex', 'claude', 'antigravity', 'dsh', 'workbuddy', 'workbuddy-ai'].includes(agent.id) || context.profileKind === 'api' && agent.id !== 'dsh') {
      const value: AgentUsage = { ...base, checkedAt: now, state: !agent.installed ? 'not-installed' : 'unsupported', detail: !agent.installed ? t('本机尚未安装此 Agent。') : context.profileKind === 'api' ? t('API 配置没有 5h / 1w 订阅额度。') : t('此 Agent 暂未提供可读取的额度接口。') }
      this.save(key, { value, failures: 0 }); return value
    }
    if (mode === 'cached') return old ? visibleAgentUsage(old.value, now) : base
    const pending = this.jobs.get(key); if (pending) return pending.done
    if (this.blockedCommands.has(commandKey)) return { ...base, state: 'unsupported', detail: t('此程序将 /usage 当作模型请求，已停止额度读取；请更新 Agent 后重新检测。'), automaticPaused: true, failureKind: 'command-unsupported', checkedAt: now }
    if (old?.value.automaticPaused && old.value.failureKind === 'login-required' && mode !== 'manual') {
      const stamp = await this.credentialStamp(context).catch(() => old?.credentialStamp)
      if (stamp !== undefined && old.credentialStamp !== undefined && stamp !== old.credentialStamp) { this.cache.delete(key); old = undefined }
      if (this.closed) throw new Error(t('后台正在退出'))
      const pending = this.jobs.get(key); if (pending) return pending.done
    }
    if (old && mode !== 'manual') {
      const age = now - old.value.checkedAt
      if (old.value.automaticPaused || age >= 0 && old.value.retryAt !== undefined && now < old.value.retryAt) return visibleAgentUsage(old.value, now)
      if (!old.failures && mode === 'activation' && age >= 0 && age < USAGE_FRESH_MS) return visibleAgentUsage(old.value, now)
    }
    if (this.jobs.size >= 120) return { ...base, state: 'unavailable', detail: t('额度读取请求过多，请稍后刷新。'), checkedAt: now }
    const abort = new AbortController()
    const done = (async () => {
      let result: UsageResult
      try {
        result = await this.inLane(agent.id === 'antigravity' ? 'antigravity' : 'shared', abort.signal, async () => {
          const env = await context.environment()
          return abort.signal.aborted ? cancelled() : this.read(agent.id, agent.command, context.cwd, env, abort.signal, context.workbuddyCredential?.())
        })
      } catch { result = { state: 'unavailable', detail: t('暂时无法读取额度，请稍后刷新。'), windows: [], failureKind: 'network' } }
      if (abort.signal.aborted || this.closed) return { ...base, ...cancelled(), checkedAt: Date.now() }
      const checkedAt = Date.now(), failed = result.state === 'unavailable'
      const failures = failed ? Math.min((old?.failures ?? 0) + 1, 8) : 0
      const retryAt = failed ? Math.max(result.retryAt ?? 0, checkedAt + Math.min(30000 * 2 ** (failures - 1), USAGE_POLL_MS)) : result.retryAt
      const ttl = result.failureKind === 'rate-limited' ? USAGE_LIMITED_STALE_MS : USAGE_STALE_MS
      const previous = old?.value
      const retained = failed && previous?.updatedAt !== null && previous?.updatedAt !== undefined && checkedAt - previous.updatedAt <= ttl ? previous : null
      let value: AgentUsage = retained ? { ...base, ...result, state: 'stale', checkedAt, updatedAt: retained.updatedAt, windows: retained.windows, ...(retained.balance ? { balance: retained.balance } : {}), ...(retained.credits ? { credits: retained.credits } : {}), expiresAt: retained.updatedAt! + ttl } : { ...base, ...result, checkedAt, updatedAt: result.state === 'ready' ? checkedAt : null, ...(result.state === 'ready' ? { expiresAt: checkedAt + USAGE_STALE_MS } : {}) }
      if (retryAt !== undefined) value.retryAt = retryAt
      if (result.failureKind === 'command-unsupported') this.blockedCommands.add(commandKey)
      value = visibleAgentUsage(value, checkedAt)
      const stamp = agent.id === 'dsh' || result.automaticPaused && result.failureKind === 'login-required' ? await this.credentialStamp(context).catch(() => undefined) : undefined
      if (agent.id === 'dsh' && credentialRevision !== undefined && stamp !== credentialRevision) {
        this.cache.delete(key)
        return { ...base, state: 'unavailable' as const, detail: t('账号凭据在读取期间变化，请刷新余额。'), checkedAt: Date.now(), failureKind: 'cancelled' as const }
      }
      if (abort.signal.aborted || this.closed) return { ...base, ...cancelled(), checkedAt: Date.now() }
      this.save(key, { value, failures, ...(stamp !== undefined ? { credentialStamp: stamp } : {}) }); return value
    })().finally(() => { if (this.jobs.get(key)?.abort === abort) this.jobs.delete(key) })
    this.jobs.set(key, { agentId: agent.id, abort, done }); return done
  }
  private async inLane(name: 'antigravity' | 'shared', signal: AbortSignal, read: () => Promise<UsageResult>): Promise<UsageResult> {
    const lane = this.lanes[name], capacity = name === 'antigravity' ? 1 : 2
    let onAbort!: () => void
    const cancellation = new Promise<void>(resolve => { onAbort = () => resolve(); signal.addEventListener('abort', onAbort, { once: true }) })
    try {
      while (!signal.aborted && lane.size >= capacity) await Promise.race([...lane, cancellation])
      if (signal.aborted) return cancelled()
      let release!: () => void
      const slot = new Promise<void>(resolve => { release = resolve }); lane.add(slot)
      try { return await read() } finally { lane.delete(slot); release() }
    } finally { signal.removeEventListener('abort', onAbort) }
  }
  private save(key: string, sample: Sample) { this.cache.delete(key); this.cache.set(key, sample); while (this.cache.size > 120) this.cache.delete(this.cache.keys().next().value!) }
  invalidate(id: string) {
    for (const [key, sample] of this.cache) if (sample.value.agentId === id) this.cache.delete(key)
    for (const job of this.jobs.values()) if (job.agentId === id) job.abort.abort()
  }
  async close() { this.closed = true; for (const job of this.jobs.values()) job.abort.abort(); await Promise.allSettled([...this.jobs.values()].map(job => job.done)); this.cache.clear(); this.blockedCommands.clear() }
}
