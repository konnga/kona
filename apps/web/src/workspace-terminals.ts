import { t } from './i18n'
import type { TerminalBridge, TerminalInfo } from '@kona/shared/terminal'
import type { Project, Session } from '@kona/shared/protocol'
import type { WorktreeRecord } from '@kona/shared/platform-governance'
import { worktreeSemanticLabel } from '@kona/shared/ports'
import { isScratchProject } from '@kona/shared/workspace'
import { workspaceFolderName } from './workspace-tabs'

// Show only as much of the parent path as needed to distinguish project names.
export function terminalProjectLabels(projects: readonly Project[]) {
  const groups = new Map<string, Project[]>()
  for (const project of projects) {
    if (isScratchProject(project.id)) continue
    const group = groups.get(project.name) ?? []
    group.push(project)
    groups.set(project.name, group)
  }
  const result = new Map<string, Project & { label: string }>()
  for (const project of projects) {
    if (isScratchProject(project.id)) continue
    const peers = groups.get(project.name)!
    let label = project.name
    if (peers.length > 1) {
      const parts = project.path.split(/[\\/]/)
      for (let depth = 2; depth <= parts.length; depth++) {
        label = parts.slice(-depth).join('/')
        if (!peers.some(peer => peer !== project && peer.path.split(/[\\/]/).slice(-depth).join('/') === label)) break
      }
    }
    result.set(project.id, { ...project, label })
  }
  return result
}

function normalizeSlashPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '')
}

function truncateLabel(text: string, maxChars = 26): string {
  const clean = text.trim()
  if (clean.length <= maxChars) return clean
  return clean.slice(0, maxChars - 1).trimEnd() + '…'
}

export function resolveTerminalPaneTitle(input: {
  sessionId: string
  cwd: string
  session?: Pick<Session, 'id' | 'title' | 'cwd' | 'worktree'> | undefined
  worktree?: Pick<WorktreeRecord, 'path' | 'branch' | 'sessionTitle' | 'isMain'> | undefined
  fallbackLabel?: string | undefined
}): string {
  const fallback = input.fallbackLabel ?? t('终端')
  const rawCwd = input.cwd || input.session?.cwd || input.worktree?.path || ''
  if (!rawCwd) return fallback

  const isWorktree = Boolean((input.worktree && !input.worktree.isMain) || input.session?.worktree)
  if (!isWorktree) {
    return workspaceFolderName(rawCwd) || fallback
  }

  const rootPath = input.worktree?.path || input.session?.cwd || rawCwd
  const normRoot = normalizeSlashPath(rootPath)
  const normCurrent = normalizeSlashPath(rawCwd)

  // If the user explicitly cd'd outside the worktree root altogether, reflect actual folder.
  if (normRoot && normCurrent && normCurrent !== normRoot && !normCurrent.startsWith(normRoot + '/')) {
    return workspaceFolderName(rawCwd) || fallback
  }

  const baseTitle = truncateLabel(worktreeSemanticLabel({
    cwd: rootPath,
    branch: input.worktree?.branch,
    sessionTitle: input.session?.title ?? input.worktree?.sessionTitle,
    isMain: false,
  }))

  if (normRoot && normCurrent && normCurrent.startsWith(normRoot + '/')) {
    const subFolder = workspaceFolderName(rawCwd)
    return subFolder ? `${baseTitle}/${subFolder}` : baseTitle
  }

  return baseTitle || workspaceFolderName(rawCwd) || fallback
}

export type WorkspaceTerminalState =
  | { status: 'idle' | 'opening'; terminalId: null; error: '' }
  | { status: 'ready'; terminalId: string; error: '' }
  | { status: 'closing'; terminalId: string | null; error: '' }
  | { status: 'error'; terminalId: string | null; error: string; operation: 'open' | 'close' }

export interface WorkspaceTerminalTarget { tabId: string; sessionId: string; fresh: boolean }
type TerminalLifecycleBridge = Pick<TerminalBridge, 'terminals' | 'openTerminal' | 'closeTerminal'>
interface TerminalHost {
  bridge(): TerminalLifecycleBridge
  canCreate(sessionId: string): boolean
  restore(origin: WorkspaceTerminalTarget, terminal: TerminalInfo): string | null
}
interface Entry {
  target: WorkspaceTerminalTarget
  terminalId: string | null
  requestId: string | null
  opening: Promise<void> | null
  reconnecting: Promise<void> | null
  closing: Promise<boolean> | null
}

export function terminalFailure(cause: unknown): string {
  return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('终端操作失败。')
}

/** Owns renderer-side PTY bindings. Disposing a view never closes a shell. */
export class WorkspaceTerminals {
  private entries = new Map<string, Entry>()
  private queues = new Map<string, Promise<void>>()
  private disposed = false

  constructor(readonly states: Map<string, WorkspaceTerminalState>, private host: TerminalHost) {}

  register(target: WorkspaceTerminalTarget, terminalId: string | null = null): void {
    if (this.disposed) return
    if (this.entries.has(target.tabId)) throw new Error(t('终端标签已经存在。'))
    const entry: Entry = { target: { ...target }, terminalId, requestId: null, opening: null, reconnecting: null, closing: null }
    this.entries.set(target.tabId, entry)
    this.publish(entry, terminalId ? { status: 'ready', terminalId, error: '' } : { status: 'idle', terminalId: null, error: '' })
  }

  private publish(entry: Entry, state: WorkspaceTerminalState): void {
    if (!this.disposed && this.entries.get(entry.target.tabId) === entry) this.states.set(entry.target.tabId, state)
  }
  private canConnect(entry: Entry): boolean {
    return !this.disposed && !entry.closing && this.entries.get(entry.target.tabId) === entry
  }
  private owned(terminalId: string): boolean {
    return [...this.entries.values()].some(entry => entry.terminalId === terminalId)
  }
  private bind(entry: Entry, terminal: TerminalInfo): void {
    if (terminal.sessionId !== entry.target.sessionId) throw new Error(t('终端不属于此会话。'))
    if (this.owned(terminal.id)) throw new Error(t('终端已由其他标签使用。'))
    entry.terminalId = terminal.id
    this.publish(entry, { status: entry.closing ? 'closing' : 'ready', terminalId: terminal.id, error: '' })
  }

  connect(tabId: string): Promise<void> {
    const entry = this.entries.get(tabId)
    if (!entry || !this.canConnect(entry) || entry.terminalId) return Promise.resolve()
    if (entry.opening) return entry.opening
    const { sessionId } = entry.target
    this.publish(entry, { status: 'opening', terminalId: null, error: '' })
    const job = (this.queues.get(sessionId) ?? Promise.resolve()).then(async () => {
      if (!this.canConnect(entry)) return
      const bridge = this.host.bridge()
      // Once creation was attempted, retries reuse its request ID instead of adopting
      // a different shell after an uncertain response.
      if (!entry.target.fresh && !entry.requestId) {
        const running = (await bridge.terminals(sessionId)).filter(terminal => terminal.sessionId === sessionId && terminal.state === 'running' && !this.owned(terminal.id))
        if (!this.canConnect(entry)) return
        const latest = running.at(-1)
        if (latest) {
          this.bind(entry, latest)
          for (const terminal of running.slice(0, -1)) {
            if (!this.canConnect(entry) || this.owned(terminal.id)) continue
            const restoredId = this.host.restore(entry.target, terminal)
            if (restoredId) this.register({ tabId: restoredId, sessionId, fresh: false }, terminal.id)
          }
          return
        }
      }
      if (!this.canConnect(entry) || !this.host.canCreate(sessionId)) {
        this.publish(entry, { status: 'idle', terminalId: null, error: '' })
        return
      }
      entry.requestId ??= crypto.randomUUID()
      const terminal = await bridge.openTerminal(sessionId, entry.requestId, 80, 24)
      // An explicit close waits for this exact ID, even if the view was disposed.
      this.bind(entry, terminal)
    }).catch(cause => {
      if (!entry.closing) this.publish(entry, { status: 'error', terminalId: entry.terminalId, error: terminalFailure(cause), operation: 'open' })
    }).finally(() => {
      entry.opening = null
      if (this.queues.get(sessionId) === job) this.queues.delete(sessionId)
    })
    entry.opening = job
    this.queues.set(sessionId, job)
    return job
  }

  reconnect(tabId: string): Promise<void> {
    const entry = this.entries.get(tabId)
    if (!entry || !this.canConnect(entry)) return Promise.resolve()
    if (entry.reconnecting) return entry.reconnecting
    if (entry.opening) return entry.opening
    if (!entry.terminalId) return this.connect(tabId)
    const expectedId = entry.terminalId, { sessionId } = entry.target
    const job = Promise.resolve().then(async () => {
      const retained = await this.host.bridge().terminals(sessionId)
      if (!this.canConnect(entry) || entry.terminalId !== expectedId) return
      if (retained.some(terminal => terminal.id === expectedId)) {
        const current = this.states.get(tabId)
        if (current?.status === 'error' && current.operation === 'open') {
          this.publish(entry, { status: 'ready', terminalId: expectedId, error: '' })
        }
        return
      }
      entry.terminalId = null
      entry.requestId = null
      entry.target.fresh = true
      this.publish(entry, { status: 'idle', terminalId: null, error: '' })
      await this.connect(tabId)
    }).catch(cause => {
      if (!entry.closing && entry.terminalId === expectedId) {
        this.publish(entry, { status: 'error', terminalId: expectedId, error: terminalFailure(cause), operation: 'open' })
      }
    }).finally(() => {
      if (entry.reconnecting === job) entry.reconnecting = null
    })
    entry.reconnecting = job
    return job
  }

  close(tabId: string): Promise<boolean> {
    const entry = this.entries.get(tabId)
    if (!entry) return Promise.resolve(!this.disposed)
    if (entry.closing) return entry.closing
    this.publish(entry, { status: 'closing', terminalId: entry.terminalId, error: '' })
    const job = Promise.resolve().then(async () => {
      await entry.reconnecting
      await entry.opening
      if (entry.terminalId) {
        const bridge = this.host.bridge(), { sessionId } = entry.target
        try { await bridge.closeTerminal(sessionId, entry.terminalId) }
        catch (cause) {
          // Absence after a backend restart is confirmed through a read, never guessed.
          const retained = await bridge.terminals(sessionId)
          if (retained.some(terminal => terminal.id === entry.terminalId)) throw cause
        }
      }
      this.entries.delete(tabId)
      if (!this.disposed) this.states.delete(tabId)
      return true
    }).catch(cause => {
      this.publish(entry, { status: 'error', terminalId: entry.terminalId, error: terminalFailure(cause), operation: 'close' })
      return false
    }).finally(() => { entry.closing = null })
    entry.closing = job
    return job
  }

  dispose(): void {
    this.disposed = true
    this.states.clear()
    this.entries.clear()
    this.queues.clear()
  }
}
