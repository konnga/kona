import { t } from '@kona/shared/i18n'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { SkillMarketItem, SkillMarketChoice, SkillMarketInspection } from '@kona/shared/capability-market'
import type { CapabilityReport } from '@kona/shared/agent-capabilities'
import type { CapabilityContext as Session } from '@kona/shared/agent-capabilities'
import { JsonProcess } from './agents/json-process'
import { nodeExecPath } from './node-exec'
import { gitRoot } from './git/workspace'
import { workbuddyHome } from './agents/workbuddy'
interface ScanLease {
  revision: string
  expires: number
  resources: boolean
  alive: boolean
}
// The library view keeps one report per Agent × scope. Bound the cache by approximate size
// rather than a small count so browsing every context does not evict the one being read.
const CACHE_ENTRIES = 256, CACHE_BYTES = 48 * 1024 * 1024

export class AgentCapabilities {
  private jobs = new Map<string, { worker?: JsonProcess; cancelled: boolean; done: Promise<void> }>()
  private cache = new Map<string, { report: CapabilityReport; lease: ScanLease; bytes: number }>()
  private cacheBytes = 0
  // Browsing multiple projects can exceed the full-report cache. Keep only the version
  // of evicted reports, and reconstruct that exact version on demand until its original expiry.
  private evicted = new Map<string, ScanLease>()
  private closed = false
  constructor(private home: string) {}
  private packageScan: {worker: JsonProcess; promise: Promise<import('@kona/shared/capability-market').McpPackageResult>} | null = null
  private downloads = new Map<JsonProcess, Promise<SkillMarketInspection>>()
  activeCount() { return this.jobs.size + Number(!!this.packageScan) + this.downloads.size }
  inspectMarketSkill(item: SkillMarketItem, choice?: SkillMarketChoice) {
    if (this.closed || this.downloads.size >= 2) throw new Error(t('请等待当前下载完成。'))
    const worker = this.startWorker(this.home)
    const promise = worker.request('market-bundle', {item,choice}, 'rpc', 52000)
      .then(result => {
        if (!Array.isArray(result.variants) || typeof result.selected !== 'string') throw new Error(t('市场包格式不兼容。'))
        return result as SkillMarketInspection
      }).finally(async () => { worker.kill(); await worker.closed; this.downloads.delete(worker) })
    this.downloads.set(worker,promise)
    return promise
  }
  packages(projects: string[]) {
    if (this.closed) throw new Error(t('后台正在退出。'))
    if (this.packageScan) return this.packageScan.promise
    const worker = this.startWorker(this.home)
    const promise = worker.request('packages', { projects: projects.slice(0, 32) }, 'rpc', 20000)
      .then(result => result as import('@kona/shared/capability-market').McpPackageResult)
      .finally(async () => { worker.kill(); await worker.closed; this.packageScan = null })
    this.packageScan = { worker, promise }
    return promise
  }
  private startWorker(cwd: string) {
    const source = import.meta.url.endsWith('.ts')
    const path = fileURLToPath(new URL(source ? './capability-worker.ts' : './capability-worker.js', import.meta.url))
    return new JsonProcess(nodeExecPath(), ['--max-old-space-size=256', ...(source ? ['--import', import.meta.resolve('tsx')] : []), path], cwd,
      process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {})
  }
  async inspect(session: Session, alive: boolean, includeResources = false): Promise<CapabilityReport> {
    return this.scan(session, alive, includeResources)
  }
  private async scan(session: Session, alive: boolean, includeResources: boolean, restoring?: ScanLease): Promise<CapabilityReport> {
    if (this.closed) throw new Error(t('后台正在退出。'))
    if (this.jobs.has(session.id)) throw new Error(t('这个会话的能力扫描仍在进行。'))
    if (this.jobs.size >= 2) throw new Error(t('请等待当前能力扫描完成。'))
    let settled!: () => void
    const job: { worker?: JsonProcess; cancelled: boolean; done: Promise<void> } = { cancelled: false, done: new Promise(resolve => { settled = resolve }) }
    this.jobs.set(session.id, job); this.drop(session.id)
    if (!restoring) this.evicted.delete(session.id)
    try {
      const cwd = await realpath(session.cwd), root = session.id.startsWith('capability:user:') ? cwd : await gitRoot(cwd) ?? cwd
      if (this.closed || job.cancelled) throw new Error(t('扫描已取消。'))
      const worker = this.startWorker(cwd)
      job.worker = worker
      const data = await worker.request('scan', { agentId: session.agentId, cwd, root, konaHome: this.home, includeResources, userOnly: session.id.startsWith('capability:user:'), projectOnly: session.id.startsWith('capability:project:'), ...(['workbuddy', 'workbuddy-ai'].includes(session.agentId) ? { nativeHome: workbuddyHome(session.agentId as 'workbuddy' | 'workbuddy-ai') } : {}) }, 'rpc', 20000)
      if (this.closed || job.cancelled) throw new Error(t('扫描已取消。'))
      if (!Array.isArray(data.skills) || !Array.isArray(data.mcp) || data.agentId !== session.agentId || data.cwd !== cwd || data.runtimeVerified !== false) throw new Error(t('扫描结果不兼容。'))
      const report = { ...data, sessionId: session.id, process: alive ? 'alive' : 'not-started', processNote: alive ? t('会话已有 Agent 进程；当前磁盘结果可能与该进程启动时的配置不同。') : t('当前没有可核对的活动 Agent 进程；启动范围依据 Kona 的当前参数说明。') } as CapabilityReport
      const now = Date.now()
      if (restoring && (this.evicted.get(session.id) !== restoring || restoring.expires <= now || report.revision !== restoring.revision))
        throw new Error(t('扫描版本已变化。'))
      this.evicted.delete(session.id)
      for (const [id, lease] of this.evicted) if (lease.expires <= now) this.evicted.delete(id)
      for (const [id, value] of this.cache) if (value.lease.expires <= now) this.drop(id)
      const lease = restoring ?? { revision: report.revision, expires: now + 300000, resources: includeResources, alive }
      const bytes = JSON.stringify(report).length * 2
      while (this.cache.size && (this.cache.size >= CACHE_ENTRIES || this.cacheBytes + bytes > CACHE_BYTES)) {
        const oldest = this.cache.keys().next().value!
        this.evicted.set(oldest, this.cache.get(oldest)!.lease)
        this.drop(oldest)
      }
      this.cache.set(session.id, { report, lease, bytes }); this.cacheBytes += bytes
      return report
    } catch { throw new Error(t('能力扫描未完成或已取消。请刷新重试；原始配置及错误未回显。')) }
    finally { job.worker?.kill(); await job.worker?.closed; if (this.jobs.get(session.id) === job) this.jobs.delete(session.id); settled() }
  }
  async cancel(id: string) { const job = this.jobs.get(id); if (job) { job.cancelled = true; job.worker?.kill() }; this.drop(id); this.evicted.delete(id); await job?.done }
  async report(session: Session, revision: string) {
    const lease = this.evicted.get(session.id)
    if (lease?.revision === revision && lease.expires > Date.now())
      await this.scan(session, lease.alive, lease.resources, lease)
    const cached = this.cache.get(session.id)
    // Least-recently used: reading a report keeps it ahead of contexts that were only listed.
    if (cached) { this.cache.delete(session.id); this.cache.set(session.id, cached) }
    if (!cached || cached.lease.expires < Date.now() || cached.report.revision !== revision || cached.report.cwd !== await realpath(session.cwd) || cached.report.agentId !== session.agentId || this.cache.get(session.id) !== cached) throw new Error(t('配置清单已过期，请刷新。'))
    return cached.report
  }
  private drop(id: string) { const value = this.cache.get(id); if (value) { this.cacheBytes -= value.bytes; this.cache.delete(id) } }
  invalidateAll() { this.cache.clear(); this.cacheBytes = 0; this.evicted.clear() }
  async mcpTarget(session: Session, revision: string, mcpId: string) {
    const report = await this.report(session, revision)
    const target = report.mcp.find(item => item.id === mcpId && item.toggleSupported)
    if (!target || session.agentId !== 'codex' || this.cache.get(session.id)?.report !== report) throw new Error(t('仅支持当前工作目录内已发现的 Codex 项目 MCP 配置。'))
    return { ...target }
  }
  invalidatePath(path: string) { this.evicted.clear(); for (const [id, cached] of this.cache) if (cached.report.mcp.some(item => item.path === path)) this.drop(id) }
  async read(session: Session, revision: string, skillId: string) {
    try {
      const report = await this.report(session, revision)
      const skill = report.skills.find(skill => skill.id === skillId)
      if (!skill?.hash || !skill.target || skill.problem) throw new Error(t('此 Skill 当前不能读取正文。'))
      const target = await realpath(skill.path)
      if (target !== skill.target) throw new Error(t('Skill 链接目标已变化，请刷新。'))
      const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const info = await file.stat(); if (!info.isFile() || info.size > 512 * 1024) throw new Error(t('Skill 超过读取上限。'))
        const bytes = Buffer.alloc(512 * 1024 + 1); let length = 0
        while (length <= 512 * 1024) { const next = await file.read(bytes, length, bytes.length - length, length); if (!next.bytesRead) break; length += next.bytesRead }
        const content = bytes.subarray(0, length)
        if (this.closed || this.cache.get(session.id)?.report !== report || this.cache.get(session.id)!.lease.expires < Date.now() || length > 512 * 1024 || createHash('sha256').update(content).digest('hex') !== skill.hash || await realpath(skill.path) !== target) throw new Error(t('Skill 内容已变化，请刷新后查看。'))
        return { path: skill.path, text: content.toString('utf8') }
      } finally { await file.close() }
    } catch { throw new Error(t('Skill 不在有效清单内、已变化或无法读取，请刷新后重试。')) }
  }
  async close() { this.closed = true; for (const worker of this.downloads.keys()) worker.kill(); await Promise.allSettled(this.downloads.values()); this.packageScan?.worker.kill(); await this.packageScan?.promise.catch(() => {}); const jobs = [...this.jobs.values()]; for (const id of this.jobs.keys()) this.cancel(id); this.invalidateAll(); await Promise.allSettled(jobs.map(job => job.done)) }
}
