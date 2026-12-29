import { t } from '@kona/shared/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { z } from 'zod'
import { constants } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Session } from '@kona/shared/protocol'
import type { McpConfigurationPlan, McpConfigurationRecovery, McpConfigurationResult } from '@kona/shared/mcp-configuration'
import { readWorkspaceFile, saveWorkspaceFile } from './files'
import { gitRoot } from './git/workspace'
import { JsonProcess } from './agents/json-process'
import { nodeExecPath } from './node-exec'
import type { AgentCapabilities } from './agent-capabilities'
const relativePath = '.codex/config.toml', limit = 1024 * 1024
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
type WritableFile = Extract<Awaited<ReturnType<typeof readWorkspaceFile>>, { kind: 'text' }>
interface Receipt extends McpConfigurationRecovery {
  version: 1; sessionId: string; cwd: string; before: boolean | null; after: boolean; beforeHash: string; afterHash: string
  afterRevision: string | null; originalMode: number
}
const receiptSchema = z.object({ version: z.literal(1), id: z.string().uuid(), sessionId: z.string().max(200), cwd: z.string().max(4096), path: z.string().max(4096), name: z.string().min(1).max(200).regex(/^[^\x00-\x1f\x7f]+$/), createdAt: z.number().finite(), status: z.enum(['prepared', 'applied', 'restored', 'failed']), before: z.boolean().nullable(), after: z.boolean(), beforeHash: z.string().regex(/^[a-f0-9]{64}$/), afterHash: z.string().regex(/^[a-f0-9]{64}$/), afterRevision: z.string().regex(/^[a-f0-9]{64}$/).nullable(), originalMode: z.number().int().min(0).max(511) })
export interface ConfigurationPlan { view: McpConfigurationPlan; saveRevision: string; beforeText: string; afterText: string; mode: number; receipt?: Receipt }
interface Pending { sessionId: string; cancelled: boolean; expires: number; plan?: ConfigurationPlan; worker?: JsonProcess }
/** Session-bound, single-use configuration changes with private on-disk recovery receipts. */
export class McpConfiguration {
  private pending = new Map<string, Pending>()
  private jobs = new Set<Promise<unknown>>()
  private closed = false
  constructor(private home: string, private capabilities: AgentCapabilities) {}
  activeCount() { return this.jobs.size }
  private async snapshot(session: Session): Promise<WritableFile & { cwd: string; full: string; mode: number }> {
    if (session.agentId !== 'codex' || session.archived) throw new Error(t('仅支持未归档的 Codex 会话。'))
    const cwd = await realpath(session.cwd)
    if (!await gitRoot(cwd)) throw new Error(t('仅支持 Git 项目配置。'))
    const file = await readWorkspaceFile(cwd, relativePath)
    if (file.kind !== 'text' || !file.saveRevision || file.size > limit) throw new Error(t('配置不是可安全修改的 UTF-8 普通文件。'))
    return { ...file, cwd, full: join(cwd, relativePath), mode: (await lstat(join(cwd, relativePath))).mode & 0o777 }
  }
  private prepare(session: Session, requestId: string, action: (pending: Pending) => Promise<ConfigurationPlan>): Promise<McpConfigurationPlan> {
    if (this.closed || !uuid.test(requestId)) return Promise.reject(new Error(t('预览请求无效。')))
    for (const [id, old] of this.pending) if (old.expires < Date.now()) this.discard(old.sessionId, id)
    if (this.pending.has(requestId) || this.pending.size >= 16 || this.jobs.size >= 2) return Promise.reject(new Error(t('请先关闭已有配置预览。')))
    for (const [id, old] of this.pending) if (old.sessionId === session.id) this.discard(session.id, id)
    const pending: Pending = { sessionId: session.id, cancelled: false, expires: Date.now() + 120000 }
    this.pending.set(requestId, pending)
    const job = (async () => {
      try {
        const plan = await action(pending)
        if (this.closed || pending.cancelled || pending.expires <= Date.now()) throw new Error('expired')
        plan.view.id = requestId; plan.view.expiresAt = pending.expires; pending.plan = plan; return plan.view
      } catch { if (this.pending.get(requestId) === pending) this.pending.delete(requestId); throw new Error(t('配置预览已取消、文件已变化或不支持此修改，请刷新后重试。')) }
      finally { pending.worker?.kill(); await pending.worker?.closed }
    })().finally(() => this.jobs.delete(job))
    this.jobs.add(job); return job
  }
  private async patch(pending: Pending, cwd: string, text: string, path: string, mcpId: string, enabled: boolean) {
    if (pending.cancelled) throw new Error('cancelled')
    const source = import.meta.url.endsWith('.ts'), workerPath = fileURLToPath(new URL(source ? './capability-worker.ts' : './capability-worker.js', import.meta.url))
    pending.worker = new JsonProcess(nodeExecPath(), ['--max-old-space-size=256', ...(source ? ['--import', import.meta.resolve('tsx')] : []), workerPath], cwd, process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {})
    return pending.worker.request('toggle', { text, path, mcpId, enabled }, 'rpc', 20000)
  }
  prepareToggle(session: Session, requestId: string, revision: string, mcpId: string, enabled: boolean) {
    return this.prepare(session, requestId, async pending => {
      const target = await this.capabilities.mcpTarget(session, revision, mcpId), before = await this.snapshot(session)
      if (target.path !== before.full || target.sourceHash !== before.revision || pending.cancelled) throw new Error('stale')
      const prepared = await this.patch(pending, before.cwd, before.text, before.full, mcpId, enabled)
      if (typeof prepared.afterText !== 'string' || prepared.name !== target.name || prepared.after !== enabled) throw new Error('invalid')
      const current = await this.snapshot(session); if (current.saveRevision !== before.saveRevision) throw new Error('stale')
      return { view: { id: '', sessionId: session.id, action: 'toggle', name: target.name, cwd: before.cwd, path: before.full, before: prepared.before, after: enabled, expiresAt: 0, recoveryId: null }, saveRevision: before.saveRevision!, beforeText: before.text, afterText: prepared.afterText, mode: before.mode }
    })
  }
  discard(sessionId: string, id: string) {
    const pending = this.pending.get(id)
    if (pending?.sessionId === sessionId) { pending.cancelled = true; pending.worker?.kill(); this.pending.delete(id) }
  }
  take(session: Session, id: string): ConfigurationPlan {
    const pending = this.pending.get(id)
    if (!pending || pending.sessionId !== session.id) throw new Error(t('配置预览已失效，请重新检查。'))
    this.pending.delete(id)
    if (!pending.plan || pending.cancelled || pending.expires <= Date.now() || this.closed) throw new Error(t('配置预览已失效，请重新检查。'))
    return pending.plan
  }
  private async directory(create = false) {
    const root = await realpath(this.home), directory = join(root, 'mcp-recovery')
    if (create) await mkdir(directory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error })
    const stat = await lstat(directory)
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.mode & 0o077 || typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new Error(t('恢复目录不可用。'))
    return directory
  }
  private async privateRead(directory: string, name: string, max: number) {
    const file = await open(join(directory, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const stat = await file.stat(); if (!stat.isFile() || stat.nlink !== 1 || stat.size > max || stat.mode & 0o077 || typeof process.getuid === 'function' && stat.uid !== process.getuid()) throw new Error('invalid recovery')
      const buffer = Buffer.alloc(max + 1); let length = 0
      while (length <= max) { const result = await file.read(buffer, length, max + 1 - length, length); if (!result.bytesRead) break; length += result.bytesRead }
      const bytes = buffer.subarray(0, length), text = bytes.toString('utf8'); if (length > max || !Buffer.from(text).equals(bytes)) throw new Error('invalid recovery')
      return text
    } finally { await file.close() }
  }
  private async privateWrite(directory: string, name: string, content: string, replace = false) {
    if (await this.directory() !== directory) throw new Error('recovery directory changed')
    const temporary = replace ? `${name}.${randomUUID()}.tmp` : name
    const file = await open(join(directory, temporary), 'wx', 0o600)
    try { await file.writeFile(content); await file.sync() } finally { await file.close() }
    if (replace) { try { await rename(join(directory, temporary), join(directory, name)) } finally { await unlink(join(directory, temporary)).catch(() => {}) } }
  }
  private async receipt(session: Session, id: string) {
    if (!uuid.test(id)) throw new Error('invalid recovery')
    const directory = await this.directory(), value = receiptSchema.parse(JSON.parse(await this.privateRead(directory, `${id}.json`, 16384)))
    const cwd = await realpath(session.cwd)
    if (value.version !== 1 || value.id !== id || value.sessionId !== session.id || value.cwd !== cwd || value.path !== join(cwd, relativePath) || !/^[a-f0-9]{64}$/.test(value.beforeHash) || !/^[a-f0-9]{64}$/.test(value.afterHash)) throw new Error('invalid recovery')
    return { directory, value }
  }
  async recoveries(session: Session): Promise<McpConfigurationRecovery[]> {
    if (session.agentId !== 'codex') return []
    let directory: string
    try { directory = await this.directory() } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw new Error(t('恢复目录不可读取。')) }
    const entries = (await readdir(directory)).filter(name => name.endsWith('.json')).slice(0, 100), items: McpConfigurationRecovery[] = []
    for (const file of entries) {
      try { const { value } = await this.receipt(session, file.slice(0, -5)); items.push({ id: value.id, name: value.name, path: value.path, createdAt: value.createdAt, status: value.status }) } catch {}
    }
    return items.sort((a, b) => b.createdAt - a.createdAt)
  }
  prepareRestore(session: Session, requestId: string, recoveryId: string) {
    return this.prepare(session, requestId, async pending => {
      const { value, directory } = await this.receipt(session, recoveryId), current = await this.snapshot(session)
      if (!['prepared', 'applied'].includes(value.status) || current.revision !== value.afterHash || value.afterRevision && value.afterRevision !== current.saveRevision || current.mode !== value.originalMode) throw new Error('changed')
      const original = await this.privateRead(directory, `${recoveryId}.toml`, limit)
      if (sha(original) !== value.beforeHash) throw new Error('changed recovery')
      const patch = await this.patch(pending, current.cwd, original, current.full, sha(`${current.full}\0mcp_servers\0${value.name}`), value.after)
      if (patch.name !== value.name || patch.before !== value.before || patch.afterText !== current.text) throw new Error('recovery does not match toggle')
      return { view: { id: '', sessionId: session.id, action: 'restore', name: value.name, path: value.path, cwd: value.cwd, before: value.after, after: value.before, expiresAt: 0, recoveryId }, saveRevision: current.saveRevision!, beforeText: current.text, afterText: original, mode: current.mode, receipt: value }
    })
  }
  async apply(session: Session, plan: ConfigurationPlan): Promise<McpConfigurationResult> {
    let receipt = plan.receipt, directory = '', attempted = false
    try {
      const current = await this.snapshot(session)
      if (this.closed || current.cwd !== plan.view.cwd || current.full !== plan.view.path || current.saveRevision !== plan.saveRevision || plan.view.expiresAt <= Date.now()) throw new Error('stale')
      directory = await this.directory(true)
      if (!receipt) {
        if ((await readdir(directory)).filter(name => name.endsWith('.toml')).length >= 100) throw new Error('recovery limit')
        receipt = { version: 1, id: randomUUID(), name: plan.view.name, path: current.full, sessionId: session.id, cwd: current.cwd, createdAt: Date.now(), before: plan.view.before, after: plan.view.after!, beforeHash: sha(plan.beforeText), afterHash: sha(plan.afterText), afterRevision: null, originalMode: plan.mode, status: 'prepared' }
        await this.privateWrite(directory, `${receipt.id}.toml`, plan.beforeText)
        await this.privateWrite(directory, `${receipt.id}.json`, JSON.stringify(receipt))
      } else {
        const latest = await this.receipt(session, receipt.id)
        if (JSON.stringify(latest.value) !== JSON.stringify(receipt)) throw new Error('recovery changed')
        if (sha(await this.privateRead(directory, `${receipt.id}.toml`, limit)) !== receipt.beforeHash) throw new Error('recovery changed')
      }
      if (await this.directory() !== directory) throw new Error('recovery directory changed')
      const backupDirectory = await open(directory, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try { await backupDirectory.sync() } finally { await backupDirectory.close() }
      attempted = true
      const saved = await saveWorkspaceFile(current.cwd, relativePath, plan.saveRevision, plan.afterText)
      receipt.status = plan.view.action === 'restore' ? 'restored' : 'applied'; receipt.afterRevision = saved.kind === 'text' ? saved.saveRevision : null
      await this.privateWrite(directory, `${receipt.id}.json`, JSON.stringify(receipt), true)
      this.capabilities.invalidatePath(current.full)
      return { status: plan.view.action === 'restore' ? 'restored' : 'applied', path: current.full, recoveryId: receipt.id, recoveryPath: join(directory, `${receipt.id}.toml`), message: plan.view.action === 'restore' ? t('已恢复修改前的配置文件。') : t('已修改项目配置。运行时加载仍待核验，已有进程会在下一次发送时重新启动。') }
    } catch {
      if (attempted && receipt) {
        this.capabilities.invalidatePath(plan.view.path)
        return { status: 'uncertain', path: plan.view.path, recoveryId: receipt.id, recoveryPath: join(directory, `${receipt.id}.toml`), message: t('写入或结果核对未完成，请刷新并核对磁盘状态；恢复副本已保留，不要重复应用旧预览。') }
      }
      throw new Error(t('配置已变化、恢复目录不可用或达到 100 份备份上限；本次未修改配置。请刷新后重试。'))
    }
  }
  async close() { this.closed = true; for (const [id, pending] of this.pending) this.discard(pending.sessionId, id); await Promise.allSettled(this.jobs) }
}
