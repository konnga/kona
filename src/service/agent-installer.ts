import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { JsonProcess } from './agents/json-process'
import { findExecutable } from './agents/catalog'
import type { AgentId } from '../shared/protocol'
import type { AgentInstallPlan, AgentInstallStatus } from '../shared/agent-install'
const exec = promisify(execFile)
const packages: Partial<Record<AgentId, { name: string; bin: string }>> = { codex: { name: '@openai/codex', bin: 'codex' }, claude: { name: '@anthropic-ai/claude-code', bin: 'claude' }, pi: { name: '@earendil-works/pi-coding-agent', bin: 'pi' }, workbuddy: { name: '@tencent-ai/codebuddy-code', bin: 'codebuddy' }, 'workbuddy-ai': { name: '@tencent-ai/codebuddy-code', bin: 'codebuddy' } }
export class AgentInstaller {
  private plans = new Map<string, AgentInstallPlan>()
  private jobs = new Map<string, { process?: JsonProcess; cancelled: boolean; activating: boolean; done: Promise<void> }>()
  private states = new Map<string, AgentInstallStatus>()
  private closing = false
  constructor(private home: string, private activated: (id: AgentId, command: string) => Promise<unknown>, private changed: () => void) {}
  status(id: string) { return this.states.get(id) }
  activeCount() { return this.jobs.size }
  async prepare(id: AgentId): Promise<AgentInstallPlan> {
    const entry = packages[id]; if (!entry) throw new Error('此 Agent 尚无已核实的自动安装来源，请选择已有程序。')
    if (this.closing || this.jobs.size) throw new Error('请等待当前安装结束。')
    const response = await fetch(`https://registry.npmjs.org/${entry.name}/latest`, { redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error('无法读取官方发布版本。')
    const raw = await response.text(); if (raw.length > 2 * 1024 * 1024) throw new Error('发布信息过大。')
    const data = JSON.parse(raw), version = data.version
    if (data.name !== entry.name || typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version) || !String(data.dist?.integrity).startsWith('sha512-')) throw new Error('官方发布信息无效。')
    const plan = { id: randomUUID(), agentId: id, packageName: entry.name, version, source: `https://registry.npmjs.org/${entry.name}`, expiresAt: Date.now() + 300000 }
    this.plans.clear(); this.plans.set(plan.id, plan); return plan
  }
  start(id: AgentId, planId: string) {
    const plan = this.plans.get(planId); this.plans.delete(planId)
    if (!plan || plan.agentId !== id || plan.expiresAt < Date.now()) throw new Error('安装版本已过期，请重新检查。')
    if (this.closing || this.jobs.size) throw new Error('请等待当前安装结束。')
    const job: { process?: JsonProcess; cancelled: boolean; activating: boolean; done: Promise<void> } = { cancelled: false, activating: false, done: Promise.resolve() }
    const update = (state: AgentInstallStatus['state'], detail: string) => { this.states.set(id, { state, detail, version: plan.version }); this.changed() }
    update('installing', '正在下载并安装到 Kona 独立目录。')
    job.done = (async () => {
      let staging: string | undefined
      try {
        const npm = await findExecutable('npm'); if (!npm) throw new Error('需要先安装 Node.js 与 npm，再使用自动安装。')
        const root = join(this.home, 'agent-installs'); await mkdir(root, { recursive: true, mode: 0o700 }); staging = await realpath(await mkdtemp(join(root, '.install-')))
        const npmConfig = join(staging, 'npm-empty-config'); await writeFile(npmConfig, '', { mode: 0o600, flag: 'wx' })
        if (job.cancelled || this.closing) throw new Error('cancelled')
        const proc = job.process = new JsonProcess(process.execPath, [npm, 'install', '--prefix', staging, '--userconfig', npmConfig, '--registry=https://registry.npmjs.org', '--no-audit', '--no-fund', '--no-package-lock', ...(id === 'claude' ? [] : ['--ignore-scripts']), '--save-exact', `${plan.packageName}@${plan.version}`], staging, { ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}), npm_config_cache: join(root, 'cache') })
        let code: number | null = null; proc.on('exit', value => { code = value }); proc.on('fault', () => proc.kill())
        const timer = setTimeout(() => proc.kill(), 300000)
        try { await proc.closed } finally { clearTimeout(timer); proc.stderr = '' }
        if (job.cancelled || this.closing) throw new Error('cancelled')
        if (code !== 0) throw new Error('安装未完成，请检查网络、磁盘空间和 Node.js 版本后重试。')
        const pkg = join(staging, 'node_modules', plan.packageName), manifest = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'))
        if (manifest.name !== plan.packageName || manifest.version !== plan.version) throw new Error('安装版本校验失败。')
        const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[packages[id]!.bin]
        if (typeof bin !== 'string') throw new Error('安装包没有预期的程序入口。')
        const command = await realpath(join(pkg, bin)), offset = relative(staging, command)
        if (isAbsolute(offset) || offset.startsWith('..')) throw new Error('程序入口超出安装目录。')
        await exec(command, ['--version'], { timeout: 15000, maxBuffer: 65536 })
        if (job.cancelled || this.closing) throw new Error('cancelled')
        job.activating = true
        const destination = join(await realpath(root), `${id}-${plan.version}-${randomUUID()}`)
        await rename(staging, destination); staging = undefined
        await this.activated(id, join(destination, offset))
        update('completed', '安装完成，可继续配置账号。')
      } catch (error) {
        const known = new Set(['需要先安装 Node.js 与 npm，再使用自动安装。', '安装未完成，请检查网络、磁盘空间和 Node.js 版本后重试。', '安装版本校验失败。', '安装包没有预期的程序入口。', '程序入口超出安装目录。'])
        update(job.cancelled || this.closing ? 'cancelled' : 'failed', job.cancelled || this.closing ? '安装已取消，原有程序保持不变。' : error instanceof Error && known.has(error.message) ? error.message : '安装未完成，请检查网络和运行环境。')
      }
      finally { if (staging) await rm(staging, { recursive: true, force: true }); this.jobs.delete(id); this.changed() }
    })()
    this.jobs.set(id, job)
  }
  async cancel(id: string) { const job = this.jobs.get(id); if (job) { if (!job.activating) { job.cancelled = true; job.process?.kill() }; await job.done } }
  async close() { this.closing = true; await Promise.all([...this.jobs.keys()].map(id => this.cancel(id))) }
}
