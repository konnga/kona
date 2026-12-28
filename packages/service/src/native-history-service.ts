import { t } from '@kona/shared/i18n'
import type { AgentId, AgentInfo } from '@kona/shared/protocol'
import { NATIVE_HISTORY_AGENTS } from '@kona/shared/native-history'
import { acpArgs, agentId, catalog } from './agents/catalog'
import type { NativeHistoryReader } from './agents/native-history'
import { CodexHistory } from './agents/codex-history'
import { CodexHistoryPool } from './agents/codex-history-pool'
import { ClaudeHistory } from './agents/claude-history'
import { AcpHistory } from './agents/acp-history'
import { PiHistory } from './agents/pi-history'
import { ZcodeHistory } from './agents/zcode-history'
import { DshHistory } from './agents/dsh-history'
import { WorkbuddyHistory } from './agents/workbuddy-history'
import { HistoryReadQueue } from './history-read-queue'
import type { AgentProfiles } from './agent-profiles'
import type { Store } from './store'

export interface HistoryReadContext {
  projectId: string
  agentId: AgentId
  profileId: string
  cwd?: string | undefined
  priority?: boolean
}
export interface HistoryReaderContext {
  agentId: AgentId
  command: string
  cwd: string
  env: NodeJS.ProcessEnv
  nativeHome: string | undefined
}
interface HistoryHost {
  store: Pick<Store, 'project'>
  profiles: Pick<AgentProfiles, 'environment' | 'home' | 'get'>
  agent(id: AgentId): AgentInfo | undefined
  guard(id: AgentId): void
  createReader?(context: HistoryReaderContext): NativeHistoryReader
}
function createReader({ agentId: id, command, cwd, env, nativeHome }: HistoryReaderContext): NativeHistoryReader {
  switch (id) {
    case 'workbuddy': case 'workbuddy-ai': return new WorkbuddyHistory(id, cwd, nativeHome)
    case 'claude': return new ClaudeHistory(cwd, env)
    case 'pi': return new PiHistory(command, cwd, env)
    case 'zcode': return new ZcodeHistory(command, cwd, env)
    case 'dsh': return new DshHistory(command, cwd, env)
    case 'codex': return new CodexHistory(command, cwd, env)
    default: {
      const entry = catalog.find(agent => agent.id === id)
      if (entry?.supported && entry.transport === 'acp') return new AcpHistory(command, cwd, env, { agentId: id, args: acpArgs(id) })
      return new CodexHistory(command, cwd, env)
    }
  }
}

const VERIFY_TTL_MS = 10 * 60 * 1000

/** Owns queued reads, environment preparation, reader processes, timeouts and shutdown. */
export class NativeHistoryService {
  private queue = new HistoryReadQueue()
  private jobs = new Map<Promise<unknown>, AgentId>()
  private readers = new Map<NativeHistoryReader, () => Promise<void>>()
  private codexPool = new CodexHistoryPool()
  private verified = new Map<string, number>()
  private stopped = false
  constructor(private host: HistoryHost) {}
  activeCount() { return this.jobs.size }
  hasAgent(id: string) { return [...this.jobs.values()].includes(id as AgentId) }
  private verifyKey(id: AgentId, profileId: string, command: string): string { return `${id}\0${profileId}\0${command}` }
  invalidate(id?: AgentId): void {
    if (!id || id === 'codex') this.codexPool.invalidate()
    if (!id) { this.verified.clear(); return }
    const prefix = `${id}\0`
    for (const key of this.verified.keys()) if (key.startsWith(prefix)) this.verified.delete(key)
  }
  isVerified(id: AgentId, profileId: string): boolean {
    const command = this.host.agent(id)?.command
    if (!command) return false
    const key = this.verifyKey(id, profileId, command)
    const at = this.verified.get(key)
    if (at === undefined) return false
    if (Date.now() - at > VERIFY_TTL_MS) { this.verified.delete(key); return false }
    return true
  }
  async verify(context: HistoryReadContext): Promise<void> {
    this.assertActive()
    const id = agentId(context.agentId)
    this.host.guard(id)
    if (!NATIVE_HISTORY_AGENTS.includes(id)) throw new Error(t('此 Agent 的原生历史接口尚未接入'))
    const command = this.host.agent(id)?.command
    if (!command) throw new Error(t('请先配置该 Agent 的执行路径'))
    this.host.store.project(context.projectId)
    if (this.isVerified(id, context.profileId)) return
    await this.use(context, reader => reader.list())
  }
  use<T>(context: HistoryReadContext, action: (reader: NativeHistoryReader) => Promise<T>): Promise<T> {
    if (this.stopped) return Promise.reject(new Error(t('后台正在退出')))
    const job = this.read(context, action).finally(() => { this.jobs.delete(job) })
    this.jobs.set(job, context.agentId)
    return job
  }
  private assertActive() { if (this.stopped) throw new Error(t('后台正在退出')) }
  private async read<T>(context: HistoryReadContext, action: (reader: NativeHistoryReader) => Promise<T>): Promise<T> {
    const release = await this.queue.acquire(context.priority ?? true)
    try {
      this.assertActive()
      const id = agentId(context.agentId)
      this.host.guard(id)
      if (!NATIVE_HISTORY_AGENTS.includes(id)) throw new Error(t('此 Agent 的原生历史接口尚未接入'))
      const command = this.host.agent(id)?.command
      if (!command) throw new Error(t('请先配置该 Agent 的执行路径'))
      const project = this.host.store.project(context.projectId)
      const env = await this.host.profiles.environment(context.profileId)
      this.assertActive()
      this.host.guard(id)
      if (this.host.agent(id)?.command !== command) throw new Error(t('Agent 执行路径已变化，请重新读取历史。'))
      const useCodexPool = !this.host.createReader && id === 'codex'
      const lease = useCodexPool ? this.codexPool.acquire(command, context.cwd ?? project.path, env) : undefined
      const reader = lease ? lease.reader : (this.host.createReader ?? createReader)({ agentId: id, command, cwd: context.cwd ?? project.path, env,
        nativeHome: context.profileId ? this.host.profiles.home(this.host.profiles.get(context.profileId)) : undefined })
      let closing: Promise<void> | undefined
      let timedOut = false
      let failed = false
      const close = () => closing ??= Promise.resolve().then(() => lease ? lease.forceClose() : reader.close())
      this.readers.set(reader, close)
      const timer = setTimeout(() => { timedOut = true; void close().catch(() => {}) }, 45000)
      timer.unref()
      const key = this.verifyKey(id, context.profileId, command)
      try {
        const result = await action(reader)
        this.verified.set(key, Date.now())
        return result
      }
      catch (error) {
        failed = true
        this.verified.delete(key)
        throw reader.error(error)
      }
      finally {
        clearTimeout(timer)
        try {
          if (lease && !timedOut && !this.stopped) await lease.release(failed)
          else await close()
        }
        finally { this.readers.delete(reader) }
      }
    } finally { release() }
  }
  stop(): void {
    this.stopped = true
    this.queue.close()
  }
  async close(): Promise<void> {
    this.stop()
    await Promise.allSettled([...this.readers.values()].map(close => close()))
    await Promise.allSettled(this.jobs.keys())
    await this.codexPool.close()
  }
}
