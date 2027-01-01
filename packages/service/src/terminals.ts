import { t } from '@kona/shared/i18n'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename, isAbsolute, relative } from 'node:path'
import type { Terminal as HeadlessTerminal } from '@xterm/headless'
import type { SerializeAddon as Serializer } from '@xterm/addon-serialize'
import { GLOBAL_TERMINAL_SESSION_ID, type TerminalFrame, type TerminalInfo, type TerminalStreamEvent } from '@kona/shared/terminal'
import { TERMINAL_HOST_SOURCE } from './terminal-host'
import { nodeExecPath } from './node-exec'
import { applyShellIntegration, parseOsc7Cwd, resolveTerminalShell } from './terminal-shell'
import headless from '@xterm/headless'
import serialize from '@xterm/addon-serialize'

const ptyRequire = createRequire(import.meta.url)
const MAX_BUFFER = 512 * 1024
interface Entry {
  info: TerminalInfo; scope: string; child: ChildProcess; ptyPid: number | null; terminal: HeadlessTerminal | null; serializer: Serializer | null
  snapshot: string | null; explicitlyClosed: boolean
  ready: Promise<void>; closed: Promise<void>; sequence: number; resetAfter: number
  chunks: { sequence: number; data: string }[]; chars: number; parsed: Promise<void>
  pending: Map<string, { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>
  inputs: Map<string, Promise<void>>; inputChars: number
}
function within(root: string, cwd: string) { const path = relative(root, cwd); return !path || (!isAbsolute(path) && path !== '..' && !path.startsWith('../') && !path.startsWith('..\\')) }
const UTF8_LOCALE_RE = /utf-?8/i
const DEFAULT_ASCII_LOCALES = new Set(['', 'C', 'POSIX'])
let cachedDarwinLocales: Set<string> | null | undefined
let cachedLinuxLocales: Set<string> | null | undefined

function darwinLocales(): Set<string> | null {
  if (cachedDarwinLocales !== undefined) return cachedDarwinLocales
  try {
    const entries = new Set(readdirSync('/usr/share/locale'))
    // macOS only supports bare "UTF-8" in LC_CTYPE, not LANG.
    entries.delete('UTF-8')
    cachedDarwinLocales = entries
    return entries
  } catch {
    cachedDarwinLocales = null
    return null
  }
}

function linuxLocaleKeys(): Set<string> | null {
  if (cachedLinuxLocales !== undefined) return cachedLinuxLocales
  try {
    const output = execFileSync('locale', ['-a'], { encoding: 'utf8', timeout: 1000 })
    const keys = new Set<string>()
    for (const line of output.split(/\r?\n/)) {
      const value = line.trim()
      if (value) keys.add(value.toLowerCase().replace(/[^a-z0-9]/g, ''))
    }
    cachedLinuxLocales = keys
    return keys
  } catch {
    cachedLinuxLocales = null
    return null
  }
}

function defaultLocaleAvailable(locale: string, platform: NodeJS.Platform): boolean {
  if (platform === 'darwin') {
    const entries = darwinLocales()
    return entries ? entries.has(locale) : locale === 'en_US.UTF-8' || locale === 'C.UTF-8'
  }
  if (platform === 'linux') {
    const keys = linuxLocaleKeys()
    return keys ? keys.has(locale.toLowerCase().replace(/[^a-z0-9]/g, '')) : locale === 'C.UTF-8' || locale === 'en_US.UTF-8'
  }
  return true
}

function utf8LocaleCandidates(rawLocales: Array<string | undefined>): string[] {
  const candidates: string[] = []
  const add = (value: string) => { if (value && !candidates.includes(value)) candidates.push(value) }
  for (const raw of rawLocales) {
    const cleaned = raw?.trim().replace(/\.[^@]+/, '').replace(/@.+$/, '').replace(/_/g, '-')
    if (!cleaned || DEFAULT_ASCII_LOCALES.has(cleaned) || /^utf-?8$/i.test(cleaned)) continue
    try {
      const parsed = new Intl.Locale(cleaned)
      if (parsed.language && parsed.region) add(`${parsed.language}_${parsed.region}.UTF-8`)
      const maximized = parsed.maximize()
      if (maximized.language && maximized.region) add(`${maximized.language}_${maximized.region}.UTF-8`)
      if (parsed.language) {
        const langMax = new Intl.Locale(parsed.language).maximize()
        if (langMax.language && langMax.region) add(`${langMax.language}_${langMax.region}.UTF-8`)
      }
    } catch {
      // Ignore malformed locale tags and fall back to standard UTF-8 locales.
    }
  }
  add('en_US.UTF-8')
  add('C.UTF-8')
  return candidates
}

export function resolveTerminalLocale(
  baseEnv: NodeJS.ProcessEnv = process.env,
  options: { platform?: NodeJS.Platform; systemLocale?: string; hasLocale?: (locale: string) => boolean } = {},
): string | undefined {
  if (baseEnv.LC_ALL?.trim() || baseEnv.LC_CTYPE?.trim()) return undefined
  const platform = options.platform ?? process.platform
  const hasLocale = options.hasLocale ?? (locale => defaultLocaleAvailable(locale, platform))
  const lang = baseEnv.LANG?.trim() ?? ''
  if (lang && !DEFAULT_ASCII_LOCALES.has(lang)) {
    if (!UTF8_LOCALE_RE.test(lang)) return undefined
    if (hasLocale(lang)) return undefined
  }
  const systemHint = options.systemLocale ?? baseEnv.KONA_SYSTEM_LOCALE ?? baseEnv.KONA_LOCALE ?? Intl.DateTimeFormat().resolvedOptions().locale
  for (const candidate of utf8LocaleCandidates([lang, systemHint])) {
    if (hasLocale(candidate)) return candidate
  }
  return platform === 'linux' ? 'C.UTF-8' : 'en_US.UTF-8'
}

export function terminalEnvironment(
  baseEnv: NodeJS.ProcessEnv = process.env,
  options?: { platform?: NodeJS.Platform; systemLocale?: string; hasLocale?: (locale: string) => boolean },
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(baseEnv)) if (typeof value === 'string' && !key.startsWith('KONA_') && !key.startsWith('ELECTRON_') && !key.startsWith('GIT_') && !['NODE_OPTIONS','NODE_PATH','CLAUDECODE','NO_COLOR'].includes(key)) env[key] = value
  const resolvedLang = resolveTerminalLocale(baseEnv, options)
  return {
    ...env,
    ...(resolvedLang ? { LANG: resolvedLang } : {}),
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    TERM_PROGRAM: 'Kona',
    CLICOLOR: env.CLICOLOR ?? '1',
    LSCOLORS: env.LSCOLORS ?? 'GxFxCxDxBxegedabagaced',
  }
}
export class Terminals {
  private entries = new Map<string, Entry>()
  private requests = new Map<string, string>()
  private stopping = false
  constructor(private changed: () => void, private emitData?: (event: TerminalStreamEvent) => void) {}
  list(sessionId?: string): TerminalInfo[] { return [...this.entries.values()].filter(entry => !sessionId || entry.info.sessionId === sessionId).map(entry => ({ ...entry.info })) }
  activeCount(): number { return [...this.entries.values()].filter(entry => entry.info.state !== 'exited').length }
  activePtyEntries(): Array<{ id: string; sessionId: string; cwd: string; scope: string; ptyPid: number | null }> {
    return [...this.entries.values()]
      .filter(entry => entry.info.state === 'running')
      .map(entry => ({ id: entry.info.id, sessionId: entry.info.sessionId, cwd: entry.info.cwd, scope: entry.scope, ptyPid: entry.ptyPid }))
  }
  hasWorkspace(cwd: string): boolean { return [...this.entries.values()].some(entry => entry.info.state !== 'exited' && (within(entry.scope, cwd) || within(cwd, entry.scope))) }
  hasSession(id: string): boolean { return this.list(id).some(info => info.state !== 'exited') }
  private entry(sessionId: string, id: string): Entry {
    const value = this.entries.get(id)
    if (!value || value.info.sessionId !== sessionId) throw new Error(t('终端已不存在，请刷新列表后新建终端。'))
    return value
  }
  async open(sessionId: string, requestId: string, cwd: string, scope: string, cols: number, rows: number, customShell?: string): Promise<TerminalInfo> {
    const previous = this.requests.get(requestId)
    if (previous) { const entry = this.entry(sessionId, previous); await entry.ready; return { ...entry.info } }
    if (this.stopping) throw new Error(t('后台正在退出。'))
    if (this.activeCount() >= 8 || (sessionId !== GLOBAL_TERMINAL_SESSION_ID && this.list(sessionId).filter(info => info.state !== 'exited').length >= 3)) throw new Error(t('最多同时打开 8 个终端，每个会话最多 3 个。'))
    for (const [id, entry] of this.entries) if (this.entries.size >= 16 && entry.info.state === 'exited') { entry.terminal?.dispose(); entry.terminal = null; entry.serializer = null; entry.snapshot = null; this.entries.delete(id) }
    const resolvedShell = resolveTerminalShell(customShell)
    const id = randomUUID(), info: TerminalInfo = { id, sessionId, cwd, shell: basename(resolvedShell.shell.replace(/\\/g, '/')), cols, rows, state: 'running', exitCode: null, createdAt: Date.now() }
    const terminal = new headless.Terminal({ cols, rows, scrollback: 1000, allowProposedApi: true }), serializer = new serialize.SerializeAddon()
    terminal.loadAddon(serializer as unknown as Parameters<HeadlessTerminal['loadAddon']>[0])
    const bundled = fileURLToPath(new URL('./native/node-pty/lib/index.js', import.meta.url))
    const hostEnv = { ...process.env, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}), KONA_PTY_MODULE: existsSync(bundled) ? bundled : ptyRequire.resolve('node-pty') }
    const child = spawn(nodeExecPath(), ['-e', TERMINAL_HOST_SOURCE], { env: hostEnv, cwd, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true })
    let readyResolve!: () => void, readyReject!: (error: Error) => void, closeResolve!: () => void
    const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject }), closed = new Promise<void>(resolve => { closeResolve = resolve })
    const entry: Entry = { info, scope, child, ptyPid: null, terminal, serializer, snapshot: null, explicitlyClosed: false, ready, closed, sequence: 0, resetAfter: 0, chunks: [], chars: 0, parsed: Promise.resolve(), pending: new Map(), inputs: new Map(), inputChars: 0 }
    this.entries.set(id, entry); this.requests.set(requestId, id)
    if (this.requests.size > 200) this.requests.delete(this.requests.keys().next().value!)
    const timer = setTimeout(() => { readyReject(new Error(t('终端启动超时。'))); void this.close(sessionId, id) }, 10000)
    const releaseBuffers = (keepSnapshot: boolean) => {
      if (keepSnapshot && entry.terminal && entry.serializer && entry.snapshot === null) {
        try { entry.snapshot = entry.serializer.serialize() } catch { entry.snapshot = '' }
      }
      if (!keepSnapshot) entry.snapshot = null
      if (entry.terminal) { entry.terminal.dispose(); entry.terminal = null }
      entry.serializer = null
      entry.chunks = []
      entry.chars = 0
      entry.inputs.clear()
      entry.inputChars = 0
    }
    const finish = (code: number | null) => {
      clearTimeout(timer); readyReject(new Error(t('终端启动失败或已退出。')))
      entry.info.state = 'exited'; entry.info.exitCode ??= code
      for (const pending of entry.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error(t('终端已经结束。'))) }
      entry.pending.clear()
      entry.parsed = entry.parsed.catch(() => {}).then(() => {
        releaseBuffers(!entry.explicitlyClosed)
      })
      closeResolve(); this.changed()
      this.emitData?.({ sessionId: entry.info.sessionId, terminalId: id, sequence: entry.sequence, data: '', terminal: { ...entry.info } })
    }
    child.on('error', () => finish(null)); child.on('close', code => finish(code))
    child.on('message', (message: { type: string; data?: string; id?: string; error?: string; message?: string; exitCode?: number; pid?: number }) => {
      if (message.type === 'ready') { if (typeof message.pid === 'number' && message.pid > 0) entry.ptyPid = message.pid; clearTimeout(timer); readyResolve(); this.changed() }
      else if (message.type === 'fault') readyReject(new Error(message.message ?? t('终端启动失败。')))
      else if (message.type === 'exit') { entry.info.exitCode = message.exitCode ?? null }
      else if (message.type === 'data' && typeof message.data === 'string') {
        const data = message.data
        // Headless xterm owns protocol responses and the bounded reconnect screen.
        entry.parsed = new Promise(resolve => terminal.write(data, () => {
          entry.sequence++; entry.chunks.push({ sequence: entry.sequence, data }); entry.chars += data.length
          while (entry.chars > MAX_BUFFER && entry.chunks.length > 1) entry.chars -= entry.chunks.shift()!.data.length
          this.emitData?.({ sessionId: entry.info.sessionId, terminalId: id, sequence: entry.sequence, data })
          if (child.connected) child.send({ type: 'ack', size: data.length }, () => {})
          resolve()
        }))
      } else if (message.type === 'response' && message.id) {
        const request = entry.pending.get(message.id); if (!request) return
        clearTimeout(request.timer); entry.pending.delete(message.id)
        if (message.error) request.reject(new Error(message.error)); else request.resolve()
      }
    })
    terminal.parser.registerOscHandler(7, payload => {
      const next = parseOsc7Cwd(payload)
      if (next && next !== entry.info.cwd && existsSync(next)) {
        entry.info.cwd = next
        this.changed()
        this.emitData?.({ sessionId: entry.info.sessionId, terminalId: id, sequence: entry.sequence, data: '', terminal: { ...entry.info } })
      }
      return true
    })
    terminal.onData(data => { if (child.connected && entry.info.state === 'running') child.send({ type: 'write', id: randomUUID(), data }, () => {}) })
    const launch = applyShellIntegration(resolvedShell, terminalEnvironment())
    child.send({ type: 'start', shell: resolvedShell.shell, args: launch.args, cwd, cols, rows, env: launch.env }, error => { if (error) readyReject(new Error(t('终端启动失败。'))) })
    await ready
    return { ...entry.info }
  }
  private command(entry: Entry, value: Record<string, unknown>): Promise<void> {
    if (!entry.child.connected || entry.info.state !== 'running') return Promise.reject(new Error(t('终端已经结束。')))
    const id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { entry.pending.delete(id); reject(new Error(t('终端响应超时；输入可能已生效，请勿自动重发。'))) }, 5000)
      entry.pending.set(id, { resolve, reject, timer })
      entry.child.send({ ...value, id }, error => { if (error) { clearTimeout(timer); entry.pending.delete(id); reject(new Error(t('终端连接中断；输入可能已生效。'))) } })
    })
  }
  async read(sessionId: string, id: string, after?: number): Promise<TerminalFrame> {
    const entry = this.entry(sessionId, id); await entry.parsed
    if (!entry.terminal || !entry.serializer) {
      const reset = after === undefined || after > entry.sequence || after < entry.sequence
      return { terminal: { ...entry.info }, sequence: entry.sequence, reset, data: reset ? (entry.snapshot ?? '') : '' }
    }
    const reset = after === undefined || after > entry.sequence || after < entry.resetAfter || after < (entry.chunks[0]?.sequence ?? 1) - 1
    return { terminal: { ...entry.info }, sequence: entry.sequence, reset, data: reset ? entry.serializer.serialize() : entry.chunks.filter(chunk => chunk.sequence > after!).map(chunk => chunk.data).join('') }
  }
  write(sessionId: string, id: string, inputId: string, data: string): Promise<void> {
    const entry = this.entry(sessionId, id), previous = entry.inputs.get(inputId)
    if (previous) return previous
    if (!data || data.length > 16384 || entry.inputChars + data.length > 65536) return Promise.reject(new Error(t('终端输入过长或尚未发送完成。')))
    entry.inputChars += data.length
    const job = this.command(entry, { type: 'write', data }).finally(() => { entry.inputChars -= data.length })
    entry.inputs.set(inputId, job); if (entry.inputs.size > 1000) entry.inputs.delete(entry.inputs.keys().next().value!)
    return job
  }
  async resize(sessionId: string, id: string, cols: number, rows: number): Promise<void> {
    const entry = this.entry(sessionId, id)
    if (entry.info.cols === cols && entry.info.rows === rows) return
    await entry.parsed; await this.command(entry, { type: 'resize', cols, rows })
    entry.terminal?.resize(cols, rows); entry.info.cols = cols; entry.info.rows = rows
    entry.resetAfter = ++entry.sequence
  }
  async close(sessionId: string, id: string): Promise<void> {
    const entry = this.entry(sessionId, id)
    entry.explicitlyClosed = true
    if (entry.info.state === 'exited') {
      await entry.parsed
      entry.snapshot = null
      if (entry.terminal) { entry.terminal.dispose(); entry.terminal = null }
      entry.serializer = null
      entry.chunks = []; entry.chars = 0; entry.inputs.clear(); entry.inputChars = 0
      return
    }
    entry.info.state = 'closing'; this.changed()
    if (entry.child.connected) entry.child.send({ type: 'close' }, () => {})
    else entry.child.kill('SIGTERM')
    const timer = setTimeout(() => entry.child.kill('SIGTERM'), 3000)
    try { await entry.closed; await entry.parsed } finally { clearTimeout(timer) }
    entry.snapshot = null
  }
  async dispose(): Promise<void> { this.stopping = true; await Promise.allSettled([...this.entries.values()].map(entry => this.close(entry.info.sessionId, entry.info.id))); for (const entry of this.entries.values()) { entry.terminal?.dispose(); entry.terminal = null; entry.serializer = null; entry.snapshot = null } this.entries.clear() }
}
