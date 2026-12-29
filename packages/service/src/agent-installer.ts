import { t } from '@kona/shared/i18n'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative, isAbsolute } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { JsonProcess } from './agents/json-process'
import { nodeExecPath } from './node-exec'
import { findExecutable } from './agents/catalog'
import type { AgentId } from '@kona/shared/protocol'
import type { AgentInstallPlan, AgentInstallStatus } from '@kona/shared/agent-install'

const exec = promisify(execFile)
const packages: Partial<Record<AgentId, { name: string; bin: string }>> = {
  codex: { name: '@openai/codex', bin: 'codex' },
  claude: { name: '@anthropic-ai/claude-code', bin: 'claude' },
  pi: { name: '@earendil-works/pi-coding-agent', bin: 'pi' },
  workbuddy: { name: '@tencent-ai/codebuddy-code', bin: 'codebuddy' },
  'workbuddy-ai': { name: '@tencent-ai/codebuddy-code', bin: 'codebuddy' },
  gemini: { name: '@google/gemini-cli', bin: 'gemini' },
  codebuddy: { name: '@tencent-ai/codebuddy-code', bin: 'codebuddy' },
  'qwen-code': { name: '@qwen-code/qwen-code', bin: 'qwen' },
  copilot: { name: '@github/copilot', bin: 'copilot' },
  auggie: { name: '@augmentcode/auggie', bin: 'auggie' },
}
interface InstallInput { plan: AgentInstallPlan; npm: string; staging: string; config: string; cache: string }
export interface InstallRuntime {
  metadata(packageName: string, signal: AbortSignal): Promise<unknown>
  findNpm(): Promise<string | null>
  install(input: InstallInput, signal: AbortSignal): Promise<void>
  verify(command: string, signal: AbortSignal): Promise<void>
  remove(path: string): Promise<void>
}
class InstallFailure extends Error {}
const runtime: InstallRuntime = {
  async metadata(packageName, signal) {
    const response = await fetch(`https://registry.npmjs.org/${packageName}/latest`, {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
    if (!response.ok) throw new Error(t('无法读取官方发布版本。'))
    const raw = await response.text()
    if (raw.length > 2 * 1024 * 1024) throw new Error(t('发布信息过大。'))
    return JSON.parse(raw)
  },
  findNpm: () => findExecutable('npm'),
  async install({ plan, npm, staging, config, cache }, signal) {
    signal.throwIfAborted()
    const proc = new JsonProcess(nodeExecPath(), [npm, 'install', '--prefix', staging, '--userconfig', config,
      '--registry=https://registry.npmjs.org', '--no-audit', '--no-fund', '--no-package-lock',
      ...(plan.agentId === 'claude' ? [] : ['--ignore-scripts']), '--save-exact', `${plan.packageName}@${plan.version}`,
    ], staging, { ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}), npm_config_cache: cache })
    let code: number | null = null
    proc.on('exit', value => { code = value })
    proc.on('fault', () => proc.kill())
    const abort = () => proc.kill()
    signal.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, 300000)
    try {
      await proc.closed
      signal.throwIfAborted()
      if (code !== 0) throw new InstallFailure(t('安装未完成，请检查网络、磁盘空间和 Node.js 版本后重试。'))
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      proc.stderr = ''
    }
  },
  async verify(command, signal) {
    await exec(command, ['--version'], { timeout: 15000, maxBuffer: 65536, signal })
  },
  remove: path => rm(path, { recursive: true, force: true }),
}
interface InstallJob {
  phase: 'preparing' | 'installing' | 'verifying' | 'activating' | 'cleaning'
  abort: AbortController
  done: Promise<void>
}

export class AgentInstaller {
  private plans = new Map<string, AgentInstallPlan>()
  private jobs = new Map<AgentId, InstallJob>()
  private states = new Map<string, AgentInstallStatus>()
  private preparation: { id: AgentId; abort: AbortController; done: Promise<AgentInstallPlan> } | null = null
  private closing = false
  private runtime: InstallRuntime
  constructor(private home: string, private activated: (id: AgentId, command: string) => Promise<unknown>, private changed: () => void, dependencies: Partial<InstallRuntime> = {}) {
    this.runtime = { ...runtime, ...dependencies }
  }
  status(id: string) { return this.states.get(id) }
  activeCount() { return this.jobs.size + Number(!!this.preparation) }
  prepare(id: AgentId): Promise<AgentInstallPlan> {
    const entry = packages[id]
    if (!entry) return Promise.reject(new Error(t('此 Agent 尚无已核实的自动安装来源，请选择已有程序。')))
    if (this.closing || this.activeCount()) return Promise.reject(new Error(t('请等待当前安装结束。')))
    this.plans.clear()
    const abort = new AbortController()
    const done = Promise.resolve().then(async () => {
      abort.signal.throwIfAborted()
      const raw = await this.runtime.metadata(entry.name, abort.signal)
      abort.signal.throwIfAborted()
      const data = raw as { name?: unknown; version?: unknown; dist?: { integrity?: unknown } } | null
      if (!data || data.name !== entry.name || typeof data.version !== 'string'
        || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(data.version)
        || typeof data.dist?.integrity !== 'string' || !data.dist.integrity.startsWith('sha512-')) {
        throw new Error(t('官方发布信息无效。'))
      }
      const plan = { id: randomUUID(), agentId: id, packageName: entry.name, version: data.version,
        source: `https://registry.npmjs.org/${entry.name}`, expiresAt: Date.now() + 300000 }
      this.plans.set(plan.id, plan)
      return plan
    }).finally(() => { this.preparation = null; this.changed() })
    this.preparation = { id, abort, done }
    this.changed()
    return done
  }
  start(id: AgentId, planId: string): void {
    const plan = this.plans.get(planId)
    this.plans.delete(planId)
    if (!plan || plan.agentId !== id || plan.expiresAt < Date.now()) throw new Error(t('安装版本已过期，请重新检查。'))
    if (this.closing || this.activeCount()) throw new Error(t('请等待当前安装结束。'))
    const job: InstallJob = { phase: 'preparing', abort: new AbortController(), done: Promise.resolve() }
    // Register before publishing status or starting asynchronous work.
    this.jobs.set(id, job)
    job.done = Promise.resolve().then(() => this.run(plan, job))
    this.update(plan, 'installing', t('正在下载并安装到 Kona 独立目录。'))
  }
  private update(plan: AgentInstallPlan, state: AgentInstallStatus['state'], detail: string) {
    this.states.set(plan.agentId, { state, detail, version: plan.version })
    this.changed()
  }
  private async verifyEntry(plan: AgentInstallPlan, staging: string, signal: AbortSignal): Promise<string> {
    const pkg = join(staging, 'node_modules', plan.packageName)
    const manifest = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'))
    if (manifest.name !== plan.packageName || manifest.version !== plan.version) throw new InstallFailure(t('安装版本校验失败。'))
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[packages[plan.agentId]!.bin]
    if (typeof bin !== 'string') throw new InstallFailure(t('安装包没有预期的程序入口。'))
    const command = await realpath(join(pkg, bin)), offset = relative(staging, command)
    if (isAbsolute(offset) || offset === '..' || offset.startsWith('../') || offset.startsWith('..\\')) throw new InstallFailure(t('程序入口超出安装目录。'))
    signal.throwIfAborted()
    await this.runtime.verify(command, signal)
    return offset
  }
  private async promote(plan: AgentInstallPlan, job: InstallJob, staging: string, offset: string): Promise<string> {
    job.abort.signal.throwIfAborted()
    // Once promotion begins cancellation waits for activation; it cannot claim the old path was retained.
    job.phase = 'activating'
    const destination = join(await realpath(join(this.home, 'agent-installs')), `${plan.agentId}-${plan.version}-${randomUUID()}`)
    await rename(staging, destination)
    return join(destination, offset)
  }
  private async run(plan: AgentInstallPlan, job: InstallJob): Promise<void> {
    let staging: string | undefined
    let state: AgentInstallStatus['state'] = 'completed', detail = t('安装完成，可继续配置账号。')
    try {
      job.abort.signal.throwIfAborted()
      const npm = await this.runtime.findNpm()
      job.abort.signal.throwIfAborted()
      if (!npm) throw new InstallFailure(t('需要先安装 Node.js 与 npm，再使用自动安装。'))
      const root = join(this.home, 'agent-installs')
      await mkdir(root, { recursive: true, mode: 0o700 })
      staging = await mkdtemp(join(root, '.install-'))
      staging = await realpath(staging)
      const config = join(staging, 'npm-empty-config')
      await writeFile(config, '', { mode: 0o600, flag: 'wx' })
      job.abort.signal.throwIfAborted()
      job.phase = 'installing'
      await this.runtime.install({ plan, npm, staging, config, cache: join(root, 'cache') }, job.abort.signal)
      job.abort.signal.throwIfAborted()
      job.phase = 'verifying'
      const offset = await this.verifyEntry(plan, staging, job.abort.signal)
      const command = await this.promote(plan, job, staging, offset)
      staging = undefined
      // Keep the promoted directory on activation failure: the host may already reference it.
      await this.activated(plan.agentId, command)
    } catch (error) {
      state = job.abort.signal.aborted ? 'cancelled' : 'failed'
      if (state === 'cancelled') detail = t('安装已取消，原有程序保持不变。')
      else if (job.phase === 'activating') detail = t('程序已校验，但启用未完成，请检查当前执行路径后重试。')
      else detail = error instanceof InstallFailure ? error.message : t('安装未完成，请检查网络和运行环境。')
    } finally {
      job.phase = 'cleaning'
      try {
        if (staging) await this.runtime.remove(staging)
      } catch {
        state = 'failed'
        detail = t('安装临时目录清理失败，请检查磁盘权限后重试。')
      } finally {
        this.jobs.delete(plan.agentId)
        this.update(plan, state, detail)
      }
    }
  }
  async cancel(id: string): Promise<void> {
    const preparation = this.preparation
    if (preparation?.id === id) {
      preparation.abort.abort()
      await preparation.done.catch(() => {})
    }
    for (const [key, plan] of this.plans) if (plan.agentId === id) this.plans.delete(key)
    const job = this.jobs.get(id as AgentId)
    if (!job) return
    if (job.phase !== 'activating' && job.phase !== 'cleaning') job.abort.abort()
    await job.done
  }
  async close(): Promise<void> {
    this.closing = true
    this.plans.clear()
    const ids = new Set<string>(this.jobs.keys())
    if (this.preparation) ids.add(this.preparation.id)
    await Promise.all([...ids].map(id => this.cancel(id)))
  }
}
