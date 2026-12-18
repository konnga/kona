import { t } from './i18n'
import { NATIVE_HISTORY_AGENTS, type NativeListInput, type NativeThread, type NativeThreadPage } from '../../shared/native-history'
import type { AgentId, Snapshot } from '../../shared/protocol'

export interface NativeDiscoveryGroup {
  projectId: string; agentId: AgentId; profileId: string; stamp: string
  threads: NativeThread[]; cursor: string | null; visited: string[]
  loading: boolean; queued: boolean; loaded: boolean; checkedAt: number; error: string
}
export type NativeDiscoveryState = Record<string, NativeDiscoveryGroup>
export const discoveryKey = (projectId: string, agentId: AgentId) => `${projectId}:${agentId}`
const message = (cause: unknown) => cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 600) : t('无法读取原生会话。')

/** One shared window queue leaves history-reader capacity for explicit browsing. No transcript reads. */
export class NativeDiscovery {
  private queue: { key: string; stamp: string; more: boolean }[] = []
  private running = false
  private enabled = false
  private disposed = false
  constructor(readonly state: NativeDiscoveryState, private list: (input: NativeListInput) => Promise<NativeThreadPage>, private now = Date.now) {}
  sync(snapshot: Snapshot, enabled: boolean): void {
    if (this.disposed) return
    const reconnecting = enabled && !this.enabled
    this.enabled = enabled
    const keep = new Set<string>()
    for (const project of snapshot.projects) for (const agent of snapshot.agents) {
      if (!agent.installed || !agent.command || !NATIVE_HISTORY_AGENTS.includes(agent.id)) continue
      const key = discoveryKey(project.id, agent.id), profileId = agent.selectedProfile?.id ?? ''
      const stamp = JSON.stringify([project.path, agent.command, agent.version, profileId, agent.accountRevision])
      keep.add(key)
      if (this.state[key]?.stamp !== stamp) {
        this.state[key] = { projectId: project.id, agentId: agent.id, profileId, stamp, threads: [], cursor: null, visited: [], loading: false, queued: false, loaded: false, checkedAt: 0, error: '' }
        this.queue = this.queue.filter(job => job.key !== key)
      }
    }
    for (const key of Object.keys(this.state)) if (!keep.has(key)) delete this.state[key]
    this.queue = this.queue.filter(job => keep.has(job.key))
    if (!enabled) return
    for (const [key, group] of Object.entries(this.state)) if (!group.loaded && !group.error || reconnecting && (!!group.error || this.now() - group.checkedAt >= 60000)) this.enqueue(key)
    void this.pump()
  }
  refresh(projectId?: string, agentId?: AgentId, staleOnly = false): void {
    for (const [key, group] of Object.entries(this.state)) if ((!projectId || group.projectId === projectId) && (!agentId || group.agentId === agentId) && (!staleOnly || this.now() - group.checkedAt >= 60000)) this.enqueue(key)
  }
  more(projectId: string, agentId: AgentId): void { this.enqueue(discoveryKey(projectId, agentId), true) }
  private enqueue(key: string, more = false): void {
    const group = this.state[key]
    if (!this.enabled || this.disposed || !group || group.loading || group.queued || more && !group.cursor) return
    group.queued = true
    this.queue.push({ key, stamp: group.stamp, more }); void this.pump()
  }
  private async pump(): Promise<void> {
    if (this.running || !this.enabled || this.disposed) return
    this.running = true
    try {
      jobs: while (this.enabled && !this.disposed && this.queue.length) {
        const job = this.queue.shift()!, group = this.state[job.key]
        if (!group || job.stamp !== group.stamp) continue
        group.queued = false; group.loading = true; group.error = ''
        try {
          // Re-read the depth the user already opened, following fresh cursors.
          // Keep the previous list intact until the entire refresh succeeds.
          const pages = job.more ? 1 : group.visited.length + 1
          const visited = job.more ? [...group.visited] : []
          const threads = new Map((job.more ? group.threads : []).map(thread => [thread.id, thread]))
          let cursor = job.more ? group.cursor : null, repeated = false
          for (let index = 0; index < pages; index++) {
            if (cursor && visited.includes(cursor)) throw new Error(t('Agent 返回了重复的分页位置，请刷新会话。'))
            const page = await this.list({ projectId: group.projectId, agentId: group.agentId, ...(cursor ? { cursor } : {}) })
            if (this.disposed || this.state[job.key] !== group) continue jobs
            if (cursor) visited.push(cursor)
            for (const thread of page.threads) if (thread.agentId === group.agentId) threads.set(thread.id, thread)
            repeated = !!page.nextCursor && visited.includes(page.nextCursor)
            cursor = repeated ? null : page.nextCursor
            if (repeated && !job.more) throw new Error(t('Agent 返回了重复的分页位置，请刷新会话。'))
            if (!cursor) break
            if (!this.enabled && index + 1 < pages) throw new Error(t('后台连接已断开，请重新读取会话。'))
          }
          group.threads = [...threads.values()]
          group.visited = visited
          group.cursor = cursor
          group.loaded = true
          if (repeated) throw new Error(t('Agent 返回了重复的分页位置，已停止加载，请刷新会话。'))
        } catch (cause) { if (!this.disposed && this.state[job.key] === group) group.error = message(cause) }
        finally { if (!this.disposed && this.state[job.key] === group) { group.loading = false; group.checkedAt = this.now() } }
      }
    } finally { this.running = false }
  }
  dispose(): void { this.disposed = true; this.queue = [] }
}
