import { CodexHistory } from './codex-history'

export const CODEX_HISTORY_IDLE_CLOSE_MS = 60_000
export const CODEX_HISTORY_MAX_SERVERS = 6

export interface CodexHistoryPoolOptions {
  idleCloseMs?: number
  maxServers?: number
  create?: (command: string, cwd: string, env?: NodeJS.ProcessEnv) => CodexHistory
}

export interface CodexHistoryLease {
  reader: CodexHistory
  release(failed?: boolean): Promise<void>
  forceClose(): Promise<void>
}

interface PoolEntry {
  key: string
  reader: CodexHistory
  leases: number
  lastUsedAt: number
  idleTimer: ReturnType<typeof setTimeout> | undefined
  evicted: boolean
  closing: Promise<void> | undefined
}

function poolKey(command: string, cwd: string, env?: NodeJS.ProcessEnv): string {
  const envEntries = Object.entries(env ?? {})
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify({ command, cwd, env: envEntries })
}

/** Keeps read-only Codex history app-server processes warm across polls with idle eviction. */
export class CodexHistoryPool {
  private entries = new Map<string, PoolEntry>()
  private readonly idleCloseMs: number
  private readonly maxServers: number
  private readonly create: (command: string, cwd: string, env?: NodeJS.ProcessEnv) => CodexHistory

  constructor(options: CodexHistoryPoolOptions = {}) {
    this.idleCloseMs = options.idleCloseMs ?? CODEX_HISTORY_IDLE_CLOSE_MS
    this.maxServers = Math.max(1, options.maxServers ?? CODEX_HISTORY_MAX_SERVERS)
    this.create = options.create ?? ((command, cwd, env) => new CodexHistory(command, cwd, env))
  }

  acquire(command: string, cwd: string, env?: NodeJS.ProcessEnv): CodexHistoryLease {
    const key = poolKey(command, cwd, env)
    let entry = this.entries.get(key)
    if (entry && (entry.evicted || !entry.reader.process.alive)) {
      this.evict(entry)
      entry = undefined
    }
    if (!entry) {
      const reader = this.create(command, cwd, env)
      const created: PoolEntry = {
        key,
        reader,
        leases: 0,
        lastUsedAt: Date.now(),
        idleTimer: undefined,
        evicted: false,
        closing: undefined,
      }
      const evictOnEnd = () => { this.evict(created) }
      reader.process.on('fault', evictOnEnd)
      reader.process.on('exit', evictOnEnd)
      this.entries.set(key, created)
      entry = created
      this.evictOverflow()
    }
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer)
      entry.idleTimer = undefined
    }
    entry.leases++
    entry.lastUsedAt = Date.now()
    const target = entry
    let done = false
    const release = async (failed = false): Promise<void> => {
      if (done) return
      done = true
      target.leases = Math.max(0, target.leases - 1)
      target.lastUsedAt = Date.now()
      if (failed || target.evicted || !target.reader.process.alive) {
        this.evict(target)
        if (target.leases === 0) await this.closeEntry(target)
        return
      }
      if (target.leases === 0) {
        if (target.idleTimer) clearTimeout(target.idleTimer)
        target.idleTimer = setTimeout(() => { void this.evictAndClose(target) }, this.idleCloseMs)
        target.idleTimer.unref()
      }
    }
    const forceClose = async (): Promise<void> => {
      this.evict(target)
      if (!done) {
        done = true
        target.leases = Math.max(0, target.leases - 1)
      }
      await this.closeEntry(target)
    }
    return { reader: target.reader, release, forceClose }
  }

  invalidate(): void {
    const snapshot = [...this.entries.values()]
    this.entries.clear()
    for (const entry of snapshot) {
      entry.evicted = true
      if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = undefined }
      if (entry.leases === 0) void this.closeEntry(entry)
    }
  }

  async close(): Promise<void> {
    const snapshot = [...this.entries.values()]
    this.entries.clear()
    for (const entry of snapshot) {
      entry.evicted = true
      if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = undefined }
    }
    await Promise.allSettled(snapshot.map(entry => this.closeEntry(entry)))
  }

  stats(): { total: number; idle: number } {
    let idle = 0
    for (const entry of this.entries.values()) if (entry.leases === 0) idle++
    return { total: this.entries.size, idle }
  }

  private evict(entry: PoolEntry): void {
    entry.evicted = true
    if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = undefined }
    if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key)
  }

  private async evictAndClose(entry: PoolEntry): Promise<void> {
    if (entry.leases > 0) return
    this.evict(entry)
    await this.closeEntry(entry)
  }

  private closeEntry(entry: PoolEntry): Promise<void> {
    entry.closing ??= Promise.resolve().then(() => entry.reader.close())
    return entry.closing
  }

  private evictOverflow(): void {
    while (this.entries.size > this.maxServers) {
      let victim: PoolEntry | undefined
      for (const entry of this.entries.values()) {
        if (entry.leases !== 0) continue
        if (!victim || entry.lastUsedAt < victim.lastUsedAt) victim = entry
      }
      if (!victim) return
      this.evict(victim)
      void this.closeEntry(victim)
    }
  }
}
