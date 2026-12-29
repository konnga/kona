import { t } from '@kona/shared/i18n'
import { readFile, mkdir } from 'node:fs/promises'
import { openSync, closeSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { WebSocket } from 'ws'
import type { ServiceDescriptor, ServiceNotice } from '@kona/shared/protocol'
import type { TerminalStreamEvent } from '@kona/shared/terminal'
import { macElectronHelperPath, readServiceHealth, RUNTIME_BUILD, RuntimeUpdateRequiredError, type RuntimeStatus, type ServiceHealth } from '@kona/shared/runtime'

export function serviceNodeExecPath(
  execPath = process.execPath,
  exists: (path: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
  electron = Boolean(process.versions.electron),
): string {
  if (platform === 'darwin' && electron) {
    const helper = macElectronHelperPath(execPath)
    if (helper && exists(helper)) return helper
  }
  return execPath
}

const OLD_SERVICE_METHODS = new Set(['snapshot', 'sessions.get', 'sessions.stop', 'sessions.answer', 'sessions.rename', 'sessions.archive', 'sessions.changes', 'sessions.diff', 'native.stop', 'agents.cancel-model-check', 'terminal.list', 'terminal.read', 'terminal.write', 'terminal.resize', 'terminal.close'])
// These stable v1 read requests can be attempted against older builds. An absent interface defers only that read.
const OLD_SERVICE_READS = new Set(['native.list', 'native.read', 'sessions.metrics', 'sessions.gitSummary', 'git.state'])
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
export interface ServiceClientOptions { servicePath?: string; executablePath?: string; buildId?: string; systemLocale?: () => string; onTerminalData?: (event: TerminalStreamEvent) => void }

export class ServiceClient {
  private descriptor: ServiceDescriptor | null = null
  private connecting: Promise<ServiceDescriptor> | null = null
  private checking: Promise<void> | null = null
  private socket: WebSocket | null = null
  private retryTimer: NodeJS.Timeout | undefined
  private closed = false
  private healthInfo: ServiceHealth | null = null
  private statusValue: RuntimeStatus = { state: 'disconnected', detail: t('后台未连接'), canRestart: false }
  private readonly buildId: string
  constructor(private home: string, private changed: (notice: ServiceNotice) => void, private options: ServiceClientOptions = {}) { this.buildId = options.buildId ?? RUNTIME_BUILD }
  status(): RuntimeStatus { return { ...this.statusValue } }
  private setStatus(status: RuntimeStatus): void {
    if (JSON.stringify(status) === JSON.stringify(this.statusValue)) return
    this.statusValue = status
    this.changed({ reason: 'runtime-status' })
  }
  private async read(): Promise<ServiceDescriptor | null> {
    let raw: string
    try { raw = await readFile(join(this.home, 'service.json'), 'utf8') }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
    const value = JSON.parse(raw) as ServiceDescriptor
    if (value.version !== 1 || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535 || !/^[a-f0-9]{64}$/.test(value.token) || !Number.isInteger(value.pid) || value.pid <= 0) throw new Error(t('后台连接文件不兼容或损坏，请检查 Kona 数据目录。'))
    return value
  }
  private async health(descriptor: ServiceDescriptor): Promise<ServiceHealth | null> {
    try {
      const response = await fetch(`http://127.0.0.1:${descriptor.port}/health`, { headers: { Authorization: `Bearer ${descriptor.token}` }, signal: AbortSignal.timeout(1500) })
      return response.ok ? readServiceHealth(await response.json(), descriptor.pid) : null
    } catch { return null }
  }
  private blockerSummary(health: ServiceHealth): string {
    const labels: Record<string, string> = {
      sessions: t('运行中会话'),
      terminals: t('终端'),
      usage: t('用量统计'),
      history: t('原生历史读取'),
      accounts: t('账号检测'),
      models: t('模型检查'),
      workspace: t('工作区读写'),
      capabilities: t('能力管理'),
      installer: t('安装程序'),
      tasks: t('任务队列'),
      operations: t('进行中请求'),
    }
    const keys = [...(health.activeBlockers ?? [])]
    if ((health.activeOperations ?? 0) > 0 && !keys.includes('operations')) keys.push('operations')
    const names = [...new Set(keys.map(key => labels[key] ?? key).filter(Boolean))]
    return names.length ? t('（当前占用：{0}）', { 0: names.join('、') }) : ''
  }
  private versionStatus(health: ServiceHealth): void {
    this.healthInfo = health
    if (health.buildId === this.buildId) this.setStatus({ state: 'connected', detail: '', canRestart: false })
    else if (health.closing === true) this.setStatus({ state: 'updating', detail: '', canRestart: false })
    else if (!health.buildId || !health.shutdownIfIdle) this.setStatus({ state: 'legacy', detail: t('旧版后台不支持安全版本切换。请先结束旧版后台，再重新连接；现有任务仍可停止和审批。'), canRestart: false, canForceRestart: true })
    else {
      const activeRuns = health.activeRuns ?? 0
      const activeOperations = health.activeOperations ?? 0
      const activeTerminals = health.activeTerminals ?? 0
      const onlyTerminals = activeRuns > 0 && activeTerminals > 0 && activeRuns === activeTerminals && activeOperations === 0
      const blockerSuffix = onlyTerminals ? '' : this.blockerSummary(health)
      const detail = onlyTerminals
        ? t('正在使用上一版本的后台，当前有 {0} 个终端保持旧后台运行。关闭终端后将自动更新，或立即切换新版后台。', { 0: activeTerminals })
        : `${t('正在使用上一版本的后台。已有任务和终端可继续使用，结束后自动更新；新任务暂不可启动。')}${blockerSuffix}`
      this.setStatus({
        state: 'update-pending',
        detail,
        canRestart: activeRuns === 0 && activeOperations === 0,
        canForceRestart: true,
        activeRuns,
        activeTerminals,
      })
    }
  }
  private async retire(descriptor: ServiceDescriptor, health: ServiceHealth): Promise<boolean> {
    if (!health.buildId || !health.shutdownIfIdle) return false
    const response = await fetch(`http://127.0.0.1:${descriptor.port}/shutdown-if-idle`, { method: 'POST', headers: { Authorization: `Bearer ${descriptor.token}`, 'X-Kona-Build': health.buildId }, signal: AbortSignal.timeout(5000) })
    if (response.status === 409) return false
    if (!response.ok || (await response.json() as { accepted?: boolean }).accepted !== true) throw new Error(t('后台没有确认安全退出'))
    return this.awaitRetired(descriptor)
  }
  private async awaitRetired(descriptor: ServiceDescriptor): Promise<boolean> {
    this.setStatus({ state: 'updating', detail: '', canRestart: false })
    this.detachSocket()
    this.descriptor = null
    for (let i = 0; i < 150; i++) {
      if (this.closed) throw new Error(t('应用正在退出'))
      const next = await this.read()
      if (!next || next.token !== descriptor.token) return true
      await sleep(100)
    }
    throw new Error(t('后台退出尚未完成，已保留原进程与数据，请稍后重新连接。'))
  }
  async forceRestart(): Promise<void> {
    if (this.checking) return this.checking
    this.checking = this.forceRestartOnce().finally(() => { this.checking = null })
    return this.checking
  }
  private async forceRestartOnce(): Promise<void> {
    if (this.closed) return
    if (this.connecting) await this.connecting
    const old = this.descriptor ?? await this.read()
    if (!old) { await this.connectOnce(); return }
    const health = await this.health(old)
    if (!health) { this.descriptor = null; this.detachSocket(); await this.connectOnce(); return }
    if (health.buildId === this.buildId) { this.versionStatus(health); return }
    let accepted = false
    if (health.buildId) {
      try {
        const response = await fetch(`http://127.0.0.1:${old.port}/shutdown-now`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${old.token}`, 'X-Kona-Build': health.buildId },
          signal: AbortSignal.timeout(5000),
        })
        if (response.ok && (await response.json() as { accepted?: boolean }).accepted === true) accepted = true
      } catch {}
    }
    if (!accepted) {
      try { process.kill(old.pid, 'SIGTERM') }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error }
    }
    await this.awaitRetired(old)
    await this.connectOnce()
  }
  private async connect(): Promise<ServiceDescriptor> {
    if (this.closed) throw new Error(t('应用正在退出'))
    const old = await this.read()
    if (old) {
      const health = await this.health(old)
      if (health) {
        if (health.buildId !== this.buildId && health.closing === true && await this.awaitRetired(old)) return this.connect()
        if (health.buildId !== this.buildId && health.activeRuns === 0 && health.activeOperations === 0 && health.shutdownIfIdle && await this.retire(old, health)) return this.connect()
        this.versionStatus(health)
        this.attach(old)
        if (health.buildId !== this.buildId) this.schedule()
        return old
      }
      try { process.kill(old.pid, 0); throw new Error(t('后台进程仍存在但无法连接，请稍后重试。')) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error }
    }
    await mkdir(this.home, { recursive: true, mode: 0o700 })
    const log = openSync(join(this.home, 'service.log'), 'a', 0o600)
    const systemLocale = this.options.systemLocale?.().trim()
    const child = spawn(this.options.executablePath ?? serviceNodeExecPath(), ['--max-old-space-size=512', this.options.servicePath ?? fileURLToPath(new URL('./service.js', import.meta.url))], {
      env: {
        ...process.env,
        ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
        KONA_HOME: this.home,
        ...(systemLocale && !process.env.KONA_SYSTEM_LOCALE ? { KONA_SYSTEM_LOCALE: systemLocale } : {}),
      },
      stdio: ['ignore', log, log], detached: true, windowsHide: true,
    })
    let failure: Error | undefined
    child.once('error', error => { failure = error }); child.unref(); closeSync(log)
    for (let attempt = 0; attempt < 200; attempt++) {
      if (this.closed) throw new Error(t('应用正在退出'))
      if (failure) throw failure
      const descriptor = await this.read()
      if (descriptor) {
        const health = await this.health(descriptor)
        if (health) {
          if (health.buildId !== this.buildId) throw new Error(t('启动的后台与应用构建不一致，请重新构建或安装。'))
          this.versionStatus(health); this.attach(descriptor); return descriptor
        }
      }
      if (child.exitCode !== null || child.signalCode !== null) throw new Error(t('后台启动失败，请查看 Kona 数据目录中的 service.log'))
      await sleep(100)
    }
    throw new Error(t('后台启动超时，请检查 Agent 安装环境。'))
  }
  private detachSocket(): void {
    if (!this.socket) return
    this.socket.removeAllListeners(); this.socket.on('error', () => {}); this.socket.terminate(); this.socket = null
  }
  private attach(descriptor: ServiceDescriptor): void {
    this.descriptor = descriptor
    if (this.closed) return
    this.detachSocket()
    const socket = new WebSocket(`ws://127.0.0.1:${descriptor.port}/events`, { headers: { Authorization: `Bearer ${descriptor.token}` } })
    this.socket = socket
    socket.on('message', data => {
      try {
        const event = JSON.parse(data.toString()) as (ServiceNotice & { type?: string; event?: TerminalStreamEvent })
        if (event.type === 'changed') this.changed(event)
        else if (event.type === 'terminal' && event.event) this.options.onTerminalData?.(event.event)
      } catch {}
      if (this.healthInfo?.buildId !== this.buildId) this.schedule()
    })
    socket.on('open', () => this.changed({ reason: 'connected' }))
    socket.on('error', () => {})
    socket.on('close', () => {
      if (this.closed || this.socket !== socket) return
      this.descriptor = null; this.setStatus({ state: 'disconnected', detail: t('后台连接中断，正在重连。'), canRestart: false }); this.changed({ reason: 'disconnected' }); this.schedule()
    })
  }
  private schedule(): void {
    if (this.retryTimer || this.closed) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      void this.reconnect().catch(error => {
        if (!this.closed) { this.setStatus({ state: 'disconnected', detail: error instanceof Error ? error.message : t('后台重连失败'), canRestart: false }); this.schedule() }
      })
    }, 2000)
    this.retryTimer.unref()
  }
  async reconnect(): Promise<void> {
    if (this.checking) return this.checking
    this.checking = this.checkVersion().finally(() => { this.checking = null })
    return this.checking
  }
  private async checkVersion(): Promise<void> {
    if (this.closed) return
    // Only one lifecycle operation may attach/retire a descriptor at a time.
    // UI refreshes wait for checking; this method must not await ensure itself.
    if (this.connecting) await this.connecting
    if (!this.descriptor) { await this.connectOnce(); return }
    const old = this.descriptor, health = await this.health(old)
    if (!health) { this.descriptor = null; this.detachSocket(); await this.connectOnce(); return }
    if (health.buildId === this.buildId) { this.versionStatus(health); return }
    if (health.closing === true && await this.awaitRetired(old)) {
      await this.connectOnce()
      return
    }
    if (health.activeRuns === 0 && health.activeOperations === 0 && health.shutdownIfIdle && await this.retire(old, health)) {
      await this.connectOnce()
      return
    }
    this.versionStatus(health)
    this.schedule()
  }
  private async ensure(): Promise<ServiceDescriptor> {
    if (this.checking) await this.checking
    return this.connectOnce()
  }
  private async connectOnce(): Promise<ServiceDescriptor> {
    if (this.closed) throw new Error(t('应用正在退出'))
    if (this.descriptor) return this.descriptor
    this.connecting ??= this.connect().finally(() => { this.connecting = null })
    return this.connecting
  }
  async call(body: unknown): Promise<unknown> {
    const descriptor = await this.ensure()
    const method = body && typeof body === 'object' ? String((body as { method?: string }).method ?? '') : ''
    const older = this.healthInfo?.buildId !== this.buildId
    if (older && !OLD_SERVICE_METHODS.has(method) && !OLD_SERVICE_READS.has(method)) throw new RuntimeUpdateRequiredError(this.statusValue.detail)
    let response: Response
    try {
      response = await fetch(`http://127.0.0.1:${descriptor.port}/rpc`, { method: 'POST', headers: { Authorization: `Bearer ${descriptor.token}`, 'Content-Type': 'application/json', 'X-Kona-Client-Capabilities': 'private-input-v1' }, body: JSON.stringify(body), signal: AbortSignal.timeout(['pr.prepare', 'pr.apply'].includes(method) ? 600000 : ['git.push-prepare', 'git.push-apply'].includes(method) ? 180000 : 60000) })
    } catch {
      this.descriptor = null; this.detachSocket(); this.schedule()
      this.setStatus({ state: 'disconnected', detail: t('与后台连接中断，正在重新连接。'), canRestart: false }); this.changed({ reason: 'disconnected' })
      throw new Error(t('与后台连接中断。请求结果可能尚未确认，请先查看会话状态，避免重复发送。'))
    }
    const payload = await response.json() as { error?: string; result?: unknown }
    if (older && OLD_SERVICE_READS.has(method) && payload.error && /^(请求参数无效|未知方法|Unknown method|Method not found)$/i.test(payload.error)) throw new RuntimeUpdateRequiredError(method.startsWith('native.') ? t('旧后台暂不支持此历史接口，更新后会自动读取。') : t('旧后台暂不支持此状态接口，更新后会自动读取。'))
    if (!response.ok || payload.error) throw new Error(payload.error ?? t('后台请求失败'))
    return payload.result
  }
  disconnect(): void {
    this.closed = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.detachSocket()
  }
}
