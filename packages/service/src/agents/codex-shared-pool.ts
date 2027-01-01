import { t } from '@kona/shared/i18n'
import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { promisify } from 'node:util'
import type { Launch } from './driver'
import { JsonProcess, record, type AgentConnection, type Frame } from './json-process'

const execFileAsync = promisify(execFile)

export const CODEX_SHARED_IDLE_STOP_MS = 60_000
export const CODEX_SHARED_MEMORY_CEILING_BYTES = 1.5 * 1024 * 1024 * 1024
const MEMORY_SAMPLE_MIN_AGE_MS = 60_000

export interface CodexSharedServerPoolOptions {
  idleStopMs?: number
  memoryCeilingBytes?: number
  sampleMinAgeMs?: number
  createProcess?: (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => AgentConnection
  sampleProcessBytes?: (pid: number) => Promise<number | null>
}

export interface CodexSharedPoolStats {
  activeServers: number
  drainingServers: number
  leases: number
}

export function canPoolCodexLaunch(launch: Launch): boolean {
  return !launch.probe && !launch.mcpServer
}

export function codexPoolKey(launch: Launch): string {
  const envEntries = Object.entries(launch.env ?? {})
    .filter(([key, value]) => key !== 'KONA_SESSION_ID' && value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify({
    command: launch.command,
    cwd: launch.cwd,
    contextWindow: launch.contextWindow ?? null,
    isolateNativeMemory: Boolean(launch.isolateNativeMemory),
    env: envEntries,
  })
}

export function codexPoolArgs(launch: Launch): string[] {
  const memArgs = launch.isolateNativeMemory && !launch.probe
    ? ['-c', 'features.memories=false', '-c', 'memories.generate_memories=false', '-c', 'memories.use_memories=false']
    : []
  // A process-wide override keeps concurrent models out of each other's config.toml.
  const windowArgs = launch.contextWindow ? ['-c', 'model_context_window=' + launch.contextWindow] : []
  return [...memArgs, ...windowArgs, 'app-server']
}

function refusedServerRequest(frame: Frame): Frame {
  const method = String(frame.method ?? '')
  if (method === 'mcpServer/elicitation/request') {
    return { jsonrpc: '2.0', id: frame.id, result: { action: 'cancel', content: null, _meta: null } }
  }
  if (method === 'item/tool/requestUserInput') {
    return { jsonrpc: '2.0', id: frame.id, result: { answers: {} } }
  }
  if (method === 'item/permissions/requestApproval') {
    return { jsonrpc: '2.0', id: frame.id, result: { permissions: {}, scope: 'turn' } }
  }
  if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
    return { jsonrpc: '2.0', id: frame.id, result: { decision: 'cancel' } }
  }
  return { jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: t('Kona 不支持 {0}', { 0: method }) } }
}

async function samplePosixTreeRssBytes(rootPid: number): Promise<number | null> {
  if (process.platform === 'win32' || !Number.isInteger(rootPid) || rootPid <= 0) return null
  try {
    const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,ppid=,rss='], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 })
    const childrenByParent = new Map<number, number[]>()
    const rssKbByPid = new Map<number, number>()
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue
      const parts = line.split(/\s+/)
      if (parts.length < 3) continue
      const pid = Number(parts[0]), ppid = Number(parts[1]), rssKb = Number(parts[2])
      if (!Number.isFinite(pid) || !Number.isFinite(ppid) || !Number.isFinite(rssKb)) continue
      rssKbByPid.set(pid, rssKb)
      let children = childrenByParent.get(ppid)
      if (!children) { children = []; childrenByParent.set(ppid, children) }
      children.push(pid)
    }
    if (!rssKbByPid.has(rootPid)) return null
    let totalKb = 0
    const stack = [rootPid]
    const visited = new Set<number>()
    while (stack.length) {
      const current = stack.pop()!
      if (visited.has(current)) continue
      visited.add(current)
      totalKb += rssKbByPid.get(current) ?? 0
      const children = childrenByParent.get(current)
      if (children) for (const child of children) stack.push(child)
    }
    return totalKb * 1024
  } catch {
    return null
  }
}

class SharedCodexServer {
  readonly process: AgentConnection
  readonly leases = new Set<CodexSharedLeaseConnection>()
  readonly threadLeases = new Map<string, CodexSharedLeaseConnection>()
  draining = false
  idleTimer: ReturnType<typeof setTimeout> | undefined
  private initPromise: Promise<Frame> | null = null
  private initResult: Frame | null = null

  constructor(
    readonly key: string,
    readonly cwd: string,
    process: AgentConnection,
    private readonly onIdle: (server: SharedCodexServer) => void,
    private readonly onExited: (server: SharedCodexServer) => void,
  ) {
    this.process = process
    this.process.on('frame', (frame: Frame) => this.dispatchFrame(frame))
    this.process.on('fault', (error: Error) => {
      for (const lease of [...this.leases]) lease.handleServerFault(error)
    })
    this.process.on('exit', (code: number | null) => {
      this.clearIdleTimer()
      for (const lease of [...this.leases]) lease.handleServerExit(code)
      this.leases.clear()
      this.threadLeases.clear()
      this.onExited(this)
    })
  }

  get pid(): number | undefined {
    const proc = this.process as AgentConnection & { child?: { pid?: number } }
    return typeof proc.child?.pid === 'number' ? proc.child.pid : undefined
  }

  get alive(): boolean { return this.process.alive }

  clearIdleTimer(): void {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = undefined }
  }

  addLease(): CodexSharedLeaseConnection {
    this.clearIdleTimer()
    const lease = new CodexSharedLeaseConnection(this)
    this.leases.add(lease)
    return lease
  }

  bindThread(threadId: string, lease: CodexSharedLeaseConnection): void {
    if (!threadId || !this.leases.has(lease)) return
    const previous = this.threadLeases.get(threadId)
    if (previous && previous !== lease) previous.unbindThread(threadId)
    this.threadLeases.set(threadId, lease)
  }

  unbindThread(threadId: string, lease: CodexSharedLeaseConnection): void {
    if (this.threadLeases.get(threadId) === lease) this.threadLeases.delete(threadId)
  }

  releaseLease(lease: CodexSharedLeaseConnection): void {
    this.leases.delete(lease)
    for (const [threadId, owner] of this.threadLeases) {
      if (owner === lease) this.threadLeases.delete(threadId)
    }
    if (this.leases.size === 0) this.onIdle(this)
  }

  async ensureInitialized(params: Frame, timeout: number): Promise<Frame> {
    if (this.initResult) return this.initResult
    if (!this.initPromise) {
      this.initPromise = this.process.request('initialize', params, 'rpc', timeout)
        .then(result => {
          this.initResult = result
          try { this.process.send({ jsonrpc: '2.0', method: 'initialized', params: {} }) } catch {}
          return result
        })
        .catch(error => {
          this.initPromise = null
          throw error
        })
    }
    return this.initPromise
  }

  private dispatchFrame(frame: Frame): void {
    const params = record(frame.params)
    const threadId = typeof params.threadId === 'string' && params.threadId ? params.threadId : ''
    if (threadId) {
      const target = this.threadLeases.get(threadId)
      if (target && target.alive) {
        target.receiveFrame(frame)
        return
      }
    }
    if (frame.id !== undefined && frame.method) {
      try { this.process.send(refusedServerRequest(frame)) } catch {}
    }
  }

  stop(): void {
    this.draining = true
    this.clearIdleTimer()
    if (this.process.alive) this.process.kill()
  }
}

export class CodexSharedLeaseConnection extends EventEmitter implements AgentConnection {
  readonly closed: Promise<void>
  private closeResolve!: () => void
  private active = true
  private boundThreads = new Set<string>()

  constructor(private readonly server: SharedCodexServer) {
    super()
    this.closed = new Promise(resolve => { this.closeResolve = resolve })
  }

  get alive(): boolean { return this.active && this.server.alive }
  get stderr(): string { return this.server.process.stderr }

  send(frame: Frame): void {
    if (!this.alive) throw new Error(t('Agent 进程已关闭'))
    // Shared server already sends `initialized` once inside ensureInitialized().
    if (frame.method === 'initialized' && frame.id === undefined) return
    this.server.process.send(frame)
  }

  async request(method: string, params: Frame = {}, style: 'rpc' | 'pi' | 'claude' | 'zcode' = 'rpc', timeout = 30000): Promise<Frame> {
    if (!this.alive) throw new Error(t('Agent 进程已关闭'))
    if (method === 'initialize') {
      return this.server.ensureInitialized(params, timeout)
    }
    if (method === 'thread/resume' && typeof params.threadId === 'string' && params.threadId) {
      this.bind(params.threadId)
    }
    const result = await this.server.process.request(method, params, style, timeout)
    if (!this.active) throw new Error(t('Agent 进程已关闭'))
    if (method === 'thread/start' || method === 'thread/resume') {
      const threadId = String(record(result.thread).id ?? '')
      if (threadId) this.bind(threadId)
    }
    return result
  }

  kill(): void {
    if (!this.active) return
    this.active = false
    for (const threadId of this.boundThreads) this.server.unbindThread(threadId, this)
    this.boundThreads.clear()
    this.server.releaseLease(this)
    this.emit('exit', 0)
    this.closeResolve()
  }

  bind(threadId: string): void {
    if (!this.active || !threadId) return
    this.boundThreads.add(threadId)
    this.server.bindThread(threadId, this)
  }

  unbindThread(threadId: string): void {
    this.boundThreads.delete(threadId)
  }

  receiveFrame(frame: Frame): void {
    if (this.active) this.emit('frame', frame)
  }

  handleServerFault(error: Error): void {
    if (this.active) this.emit('fault', error)
  }

  handleServerExit(code: number | null): void {
    if (!this.active) return
    this.active = false
    this.boundThreads.clear()
    this.emit('exit', code)
    this.closeResolve()
  }
}

export class CodexSharedServerPool {
  private readonly servers = new Map<string, SharedCodexServer>()
  private readonly draining = new Set<SharedCodexServer>()
  private readonly idleStopMs: number
  private readonly memoryCeilingBytes: number
  private readonly sampleMinAgeMs: number
  private readonly createProcess: (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => AgentConnection
  private readonly sampleProcessBytes: (pid: number) => Promise<number | null>
  private lastMemorySampleAt = Number.NEGATIVE_INFINITY
  private samplingMemory = false
  private closed = false

  constructor(options: CodexSharedServerPoolOptions = {}) {
    this.idleStopMs = options.idleStopMs ?? CODEX_SHARED_IDLE_STOP_MS
    this.memoryCeilingBytes = options.memoryCeilingBytes ?? CODEX_SHARED_MEMORY_CEILING_BYTES
    this.sampleMinAgeMs = options.sampleMinAgeMs ?? MEMORY_SAMPLE_MIN_AGE_MS
    this.createProcess = options.createProcess ?? ((command, args, cwd, env) => new JsonProcess(command, args, cwd, env))
    this.sampleProcessBytes = options.sampleProcessBytes ?? samplePosixTreeRssBytes
  }

  stats(): CodexSharedPoolStats {
    let leases = 0
    for (const server of this.servers.values()) leases += server.leases.size
    for (const server of this.draining) leases += server.leases.size
    return { activeServers: this.servers.size, drainingServers: this.draining.size, leases }
  }

  acquire(launch: Launch): CodexSharedLeaseConnection {
    if (this.closed) throw new Error(t('后台正在退出'))
    const key = codexPoolKey(launch)
    let server = this.servers.get(key)
    if (server && (!server.alive || server.draining)) {
      this.servers.delete(key)
      if (server.alive) this.draining.add(server)
      server = undefined
    }
    if (!server) {
      const env: NodeJS.ProcessEnv = { ...launch.env }
      delete env.KONA_SESSION_ID
      const proc = this.createProcess(launch.command, codexPoolArgs(launch), launch.cwd, env)
      server = new SharedCodexServer(
        key,
        launch.cwd,
        proc,
        idleServer => this.handleServerIdle(idleServer),
        exitedServer => this.handleServerExited(exitedServer),
      )
      this.servers.set(key, server)
    }
    const lease = server.addLease()
    void this.sampleMemoryIfStale()
    return lease
  }

  retireAll(force = false): void {
    const all = [...this.servers.values(), ...this.draining]
    this.servers.clear()
    for (const server of all) {
      server.draining = true
      server.clearIdleTimer()
      if (force || server.leases.size === 0) {
        server.stop()
      } else {
        this.draining.add(server)
      }
    }
  }

  retireByCwd(match: (cwd: string) => boolean, force = false): void {
    for (const [key, server] of [...this.servers]) {
      if (!match(server.cwd)) continue
      this.servers.delete(key)
      server.draining = true
      server.clearIdleTimer()
      if (force || server.leases.size === 0) {
        server.stop()
      } else {
        this.draining.add(server)
      }
    }
  }

  async sampleMemoryIfStale(now = Date.now()): Promise<boolean> {
    if (this.closed || this.samplingMemory || this.servers.size === 0) return false
    if (now - this.lastMemorySampleAt < this.sampleMinAgeMs) return false
    this.lastMemorySampleAt = now
    this.samplingMemory = true
    let drainedAny = false
    try {
      for (const [key, server] of [...this.servers]) {
        if (!server.alive || server.draining) continue
        const pid = server.pid
        if (pid === undefined) continue
        const bytes = await this.sampleProcessBytes(pid)
        if (bytes === null || bytes <= this.memoryCeilingBytes) continue
        if (this.servers.get(key) !== server) continue
        this.servers.delete(key)
        server.draining = true
        server.clearIdleTimer()
        drainedAny = true
        if (server.leases.size === 0) server.stop()
        else this.draining.add(server)
      }
    } finally {
      this.samplingMemory = false
    }
    return drainedAny
  }

  async close(): Promise<void> {
    this.closed = true
    const all = [...this.servers.values(), ...this.draining]
    this.servers.clear()
    this.draining.clear()
    for (const server of all) server.stop()
    await Promise.allSettled(all.map(server => server.process.closed))
  }

  private handleServerIdle(server: SharedCodexServer): void {
    if (this.closed || server.draining) {
      server.stop()
      return
    }
    server.clearIdleTimer()
    server.idleTimer = setTimeout(() => {
      server.idleTimer = undefined
      if (server.leases.size > 0) return
      if (this.servers.get(server.key) === server) this.servers.delete(server.key)
      server.stop()
    }, this.idleStopMs)
    server.idleTimer.unref()
  }

  private handleServerExited(server: SharedCodexServer): void {
    if (this.servers.get(server.key) === server) this.servers.delete(server.key)
    this.draining.delete(server)
  }
}
