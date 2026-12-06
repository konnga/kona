import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { CapabilityReport } from '../shared/agent-capabilities'
import type { Session } from '../shared/protocol'
import { JsonProcess } from './agents/json-process'
import { gitRoot } from './git-workspace'
import { workbuddyHome } from './agents/workbuddy'
export class AgentCapabilities {
  private jobs = new Map<string, { worker?: JsonProcess; cancelled: boolean; done: Promise<void> }>()
  private cache = new Map<string, { report: CapabilityReport; expires: number }>()
  private closed = false
  constructor(private home: string) {}
  activeCount() { return this.jobs.size }
  async inspect(session: Session, alive: boolean): Promise<CapabilityReport> {
    if (this.closed) throw new Error('后台正在退出。')
    if (this.jobs.has(session.id)) throw new Error('这个会话的能力扫描仍在进行。')
    if (this.jobs.size >= 2) throw new Error('请等待当前能力扫描完成。')
    let settled!: () => void
    const job: { worker?: JsonProcess; cancelled: boolean; done: Promise<void> } = { cancelled: false, done: new Promise(resolve => { settled = resolve }) }
    this.jobs.set(session.id, job); this.cache.delete(session.id)
    try {
      const cwd = await realpath(session.cwd), root = await gitRoot(cwd) ?? cwd
      if (this.closed || job.cancelled) throw new Error('扫描已取消。')
      const source = import.meta.url.endsWith('.ts'), path = fileURLToPath(new URL(source ? './capability-worker.ts' : './capability-worker.js', import.meta.url))
      const worker = new JsonProcess(process.execPath, ['--max-old-space-size=256', ...(source ? ['--import', import.meta.resolve('tsx')] : []), path], cwd, { ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) })
      job.worker = worker
      const data = await worker.request('scan', { agentId: session.agentId, cwd, root, konaHome: this.home, ...(['workbuddy', 'workbuddy-ai'].includes(session.agentId) ? { nativeHome: workbuddyHome(session.agentId as 'workbuddy' | 'workbuddy-ai') } : {}) }, 'rpc', 20000)
      if (this.closed || job.cancelled) throw new Error('扫描已取消。')
      if (!Array.isArray(data.skills) || !Array.isArray(data.mcp) || data.agentId !== session.agentId || data.cwd !== cwd || data.runtimeVerified !== false) throw new Error('扫描结果不兼容。')
      const report = { ...data, sessionId: session.id, process: alive ? 'alive' : 'not-started', processNote: alive ? '会话已有 Agent 进程；当前磁盘结果可能与该进程启动时的配置不同。' : '当前没有可核对的活动 Agent 进程；启动范围依据 Kona 的当前参数说明。' } as CapabilityReport
      for (const [key, value] of this.cache) if (value.expires < Date.now()) this.cache.delete(key)
      if (this.cache.size >= 16) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(session.id, { report, expires: Date.now() + 300000 }); return report
    } catch { throw new Error('能力扫描未完成或已取消。请刷新重试；原始配置及错误未回显。') }
    finally { job.worker?.kill(); await job.worker?.closed; if (this.jobs.get(session.id) === job) this.jobs.delete(session.id); settled() }
  }
  cancel(id: string) { const job = this.jobs.get(id); if (job) { job.cancelled = true; job.worker?.kill() }; this.cache.delete(id) }
  async report(session: Session, revision: string) {
    const cached = this.cache.get(session.id)
    if (!cached || cached.expires < Date.now() || cached.report.revision !== revision || cached.report.cwd !== await realpath(session.cwd) || cached.report.agentId !== session.agentId || this.cache.get(session.id) !== cached) throw new Error('配置清单已过期，请刷新。')
    return cached.report
  }
  invalidateAll() { this.cache.clear() }
  async mcpTarget(session: Session, revision: string, mcpId: string) {
    const cached = this.cache.get(session.id)
    if (!cached || cached.expires < Date.now() || cached.report.revision !== revision || cached.report.cwd !== await realpath(session.cwd) || session.agentId !== 'codex') throw new Error('扫描已过期，请刷新后重新检查。')
    const target = cached.report.mcp.find(item => item.id === mcpId && item.toggleSupported)
    if (!target || this.cache.get(session.id) !== cached) throw new Error('仅支持当前工作目录内已发现的 Codex 项目 MCP 配置。')
    return { ...target }
  }
  invalidatePath(path: string) { for (const [id, cached] of this.cache) if (cached.report.mcp.some(item => item.path === path)) this.cache.delete(id) }
  async read(session: Session, revision: string, skillId: string) {
    try {
      const cached = this.cache.get(session.id)
      if (!cached || cached.expires < Date.now() || cached.report.revision !== revision || cached.report.cwd !== await realpath(session.cwd) || cached.report.agentId !== session.agentId) throw new Error('扫描已过期，请先刷新。')
      const skill = cached.report.skills.find(skill => skill.id === skillId)
      if (!skill?.hash || !skill.target || skill.problem) throw new Error('此 Skill 当前不能读取正文。')
      const target = await realpath(skill.path)
      if (target !== skill.target) throw new Error('Skill 链接目标已变化，请刷新。')
      const file = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const info = await file.stat(); if (!info.isFile() || info.size > 512 * 1024) throw new Error('Skill 超过读取上限。')
        const bytes = Buffer.alloc(512 * 1024 + 1); let length = 0
        while (length <= 512 * 1024) { const next = await file.read(bytes, length, bytes.length - length, length); if (!next.bytesRead) break; length += next.bytesRead }
        const content = bytes.subarray(0, length)
        if (this.closed || this.cache.get(session.id) !== cached || cached.expires < Date.now() || length > 512 * 1024 || createHash('sha256').update(content).digest('hex') !== skill.hash || await realpath(skill.path) !== target) throw new Error('Skill 内容已变化，请刷新后查看。')
        return { path: skill.path, text: content.toString('utf8') }
      } finally { await file.close() }
    } catch { throw new Error('Skill 不在有效清单内、已变化或无法读取，请刷新后重试。') }
  }
  async close() { this.closed = true; const jobs = [...this.jobs.values()]; for (const id of this.jobs.keys()) this.cancel(id); this.cache.clear(); await Promise.allSettled(jobs.map(job => job.done)) }
}
