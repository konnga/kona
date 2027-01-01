import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceTerminals, resolveTerminalPaneTitle, terminalProjectLabels, type WorkspaceTerminalState } from '@kona/web/workspace-terminals'
import { parseWorktreeWorkspaceId, worktreeWorkspaceId } from '@kona/shared/workspace'
import type { TerminalBridge, TerminalInfo } from '@kona/shared/terminal'

test('terminal projects preserve order and distinguish matching folder names across platforms', () => {
  const labels = terminalProjectLabels([
    { id: 'a', name: 'web', path: '/src/client/apps/web', createdAt: 0 },
    { id: 'scratch', name: 'Scratch', path: '/tmp', createdAt: 0 },
    { id: 'b', name: 'api', path: '/src/api', createdAt: 0 },
    { id: 'c', name: 'web', path: 'D:\\server\\apps\\web', createdAt: 0 },
    { id: 'd', name: 'web', path: '/src/tools/web', createdAt: 0 },
  ])
  assert.deepEqual([...labels.values()].map(project => project.label), ['client/apps/web', 'api', 'server/apps/web', 'tools/web'])
})

test('worktree terminal pane titles use session title for auto-generated branches and branch name for semantic branches', () => {
  // Kona auto-generated worktree folder & branch (<prefix>/<12-hex>) falls back to session title
  assert.equal(
    resolveTerminalPaneTitle({
      sessionId: 'sess-1',
      cwd: '/Users/dev/.kona/worktrees/8a3f9c12e4b0',
      session: { id: 'sess-1', title: '添加端口管理菜单', cwd: '/Users/dev/.kona/worktrees/8a3f9c12e4b0', worktree: true },
      worktree: { path: '/Users/dev/.kona/worktrees/8a3f9c12e4b0', branch: 'kona/8a3f9c12e4b0', sessionTitle: '添加端口管理菜单', isMain: false },
    }),
    '添加端口管理菜单',
  )

  // Custom semantic branch inside worktree shows semantic branch name
  assert.equal(
    resolveTerminalPaneTitle({
      sessionId: 'sess-2',
      cwd: '/Users/dev/.kona/worktrees/1b2c3d4e5f60',
      session: { id: 'sess-2', title: '支付流程调整', cwd: '/Users/dev/.kona/worktrees/1b2c3d4e5f60', worktree: true },
      worktree: { path: '/Users/dev/.kona/worktrees/1b2c3d4e5f60', branch: 'feat/checkout-v2', sessionTitle: '支付流程调整', isMain: false },
    }),
    'feat/checkout-v2',
  )

  // Subdirectory inside a worktree appends subfolder name
  assert.equal(
    resolveTerminalPaneTitle({
      sessionId: 'sess-1',
      cwd: '/Users/dev/.kona/worktrees/8a3f9c12e4b0/apps/web',
      session: { id: 'sess-1', title: '添加端口管理菜单', cwd: '/Users/dev/.kona/worktrees/8a3f9c12e4b0', worktree: true },
    }),
    '添加端口管理菜单/web',
  )

  // Main repository terminal keeps standard folder name
  assert.equal(
    resolveTerminalPaneTitle({
      sessionId: 'project:p1',
      cwd: '/Users/dev/code/kona',
    }),
    'kona',
  )

  // Deterministic worktree workspace IDs round-trip projectId cleanly and remain short
  const wsId = worktreeWorkspaceId('proj-123', '/Users/dev/.kona/worktrees/external-wt')
  assert(wsId.length <= 64)
  assert.equal(parseWorktreeWorkspaceId(wsId)?.projectId, 'proj-123')
})

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve))
function info(id: string, sessionId = 'session'): TerminalInfo {
  return { id, sessionId, cwd: '/project', shell: 'sh', cols: 80, rows: 24, state: 'running', exitCode: null, createdAt: 1 }
}
function fixture() {
  const states = new Map<string, WorkspaceTerminalState>(), live: TerminalInfo[] = []
  const opened: { sessionId: string; requestId: string }[] = [], closed: string[] = [], restored: string[] = []
  const bridge: Pick<TerminalBridge, 'terminals' | 'openTerminal' | 'closeTerminal'> = {
    terminals: async id => live.filter(terminal => terminal.sessionId === id),
    openTerminal: async (sessionId, requestId) => {
      opened.push({ sessionId, requestId })
      const terminal = info(`pty-${opened.length}`, sessionId)
      live.push(terminal)
      return terminal
    },
    closeTerminal: async (_sessionId, id) => { closed.push(id); const terminal = live.find(terminal => terminal.id === id); if (terminal) terminal.state = 'exited' },
  }
  const host = {
    bridge: () => bridge,
    canCreate: (_id: string) => true,
    restore: (_origin: unknown, terminal: TerminalInfo): string | null => { restored.push(terminal.id); return `restored-${terminal.id}` },
  }
  const controller = new WorkspaceTerminals(states, host)
  const register = (tabId: string, fresh = false, sessionId = 'session') => controller.register({ tabId, fresh, sessionId })
  return { controller, states, bridge, host, live, opened, closed, restored, register }
}

test('same-session startup is serialized and repeated connect calls reuse one job', async () => {
  const f = fixture(), first = deferred<TerminalInfo>()
  f.bridge.openTerminal = async (sessionId, requestId) => {
    f.opened.push({ sessionId, requestId })
    return f.opened.length === 1 ? first.promise : info('second', sessionId)
  }
  f.register('one', true); f.register('two', true)
  const one = f.controller.connect('one'), two = f.controller.connect('two')
  assert.equal(f.controller.connect('one'), one)
  await tick()
  assert.equal(f.opened.length, 1)
  first.resolve(info('first'))
  await Promise.all([one, two])
  assert.equal(f.opened.length, 2)
  assert.notEqual(f.opened[0]!.requestId, f.opened[1]!.requestId)
  assert.equal(f.states.get('one')?.terminalId, 'first')
  assert.equal(f.states.get('two')?.terminalId, 'second')
})

test('reconnection restores live sibling PTYs without adopting the same instance twice', async () => {
  const f = fixture()
  f.live.push(info('older'), info('latest'), { ...info('exited'), state: 'exited' }, info('foreign', 'another-session'))
  f.register('one'); f.register('two')
  await Promise.all([f.controller.connect('one'), f.controller.connect('two')])
  assert.equal(f.states.get('one')?.terminalId, 'latest')
  assert.equal(f.states.get('restored-older')?.terminalId, 'older')
  assert.deepEqual(f.restored, ['older'])
  assert.equal(f.opened.length, 1)
  assert.equal(new Set([...f.states.values()].map(state => state.terminalId)).size, 3)
})

test('restore capacity leaves unclaimed live terminals untouched', async () => {
  const f = fixture()
  f.host.restore = () => null
  f.live.push(info('older'), info('latest'))
  f.register('one')
  await f.controller.connect('one')
  assert.equal(f.states.size, 1)
  assert.equal(f.states.get('one')?.terminalId, 'latest')
  assert.deepEqual(f.closed, [])
})

test('different sessions do not block each other or exchange terminal identities', async () => {
  const f = fixture(), first = deferred<TerminalInfo>()
  f.bridge.openTerminal = async sessionId => sessionId === 'slow' ? first.promise : info('fast-pty', sessionId)
  f.register('one', true, 'slow'); f.register('two', true, 'fast')
  const one = f.controller.connect('one')
  await f.controller.connect('two')
  assert.equal(f.states.get('two')?.terminalId, 'fast-pty')
  first.resolve(info('slow-pty', 'slow'))
  await one
  assert.equal(f.states.get('one')?.terminalId, 'slow-pty')
})

test('closing a queued tab prevents creation before it reaches the backend', async () => {
  const f = fixture(), first = deferred<TerminalInfo>()
  f.bridge.openTerminal = async (sessionId, requestId) => { f.opened.push({ sessionId, requestId }); return first.promise }
  f.register('one', true); f.register('two', true)
  const one = f.controller.connect('one'), two = f.controller.connect('two')
  const closing = f.controller.close('two')
  assert.equal(f.controller.close('two'), closing)
  assert.equal(f.states.get('two')?.status, 'closing')
  first.resolve(info('first'))
  await Promise.all([one, two])
  assert.equal(await closing, true)
  assert.equal(f.opened.length, 1)
  assert.deepEqual(f.closed, [])
  assert(!f.states.has('two'))
})

test('closing during discovery does not adopt or terminate an existing unclaimed shell', async () => {
  const f = fixture(), listing = deferred<TerminalInfo[]>()
  f.bridge.terminals = () => listing.promise
  f.register('one')
  const opening = f.controller.connect('one')
  await tick()
  const closing = f.controller.close('one')
  listing.resolve([info('retained')])
  await opening
  assert.equal(await closing, true)
  assert.deepEqual(f.opened, [])
  assert.deepEqual(f.closed, [])
})

test('closing during creation waits for the exact ID and removes the binding only after confirmation', async () => {
  const f = fixture(), opened = deferred<TerminalInfo>(), ended = deferred<void>()
  f.bridge.openTerminal = () => opened.promise
  f.bridge.closeTerminal = async (_session, id) => { f.closed.push(id); await ended.promise }
  f.register('one', true)
  const opening = f.controller.connect('one')
  await tick()
  const closing = f.controller.close('one')
  assert.equal(f.controller.close('one'), closing)
  opened.resolve(info('late-created'))
  await opening; await tick()
  assert.deepEqual(f.closed, ['late-created'])
  assert.equal(f.states.get('one')?.status, 'closing')
  assert.equal(f.states.get('one')?.terminalId, 'late-created')
  ended.resolve()
  assert.equal(await closing, true)
  assert(!f.states.has('one'))
})

test('failed close retains the same ID and retry never creates a replacement shell', async () => {
  const f = fixture()
  f.register('one', true)
  await f.controller.connect('one')
  const id = f.states.get('one')!.terminalId!
  let fails = true
  f.bridge.closeTerminal = async (_session, target) => { f.closed.push(target); if (fails) throw new Error('close failed') }
  assert.equal(await f.controller.close('one'), false)
  assert.deepEqual(f.states.get('one'), { status: 'error', terminalId: id, operation: 'close', error: 'close failed' })
  await f.controller.connect('one')
  fails = false
  assert.equal(await f.controller.close('one'), true)
  assert.deepEqual(f.closed, [id, id])
  assert.equal(f.opened.length, 1)
})

test('close errors remove a binding only after a successful read confirms absence', async () => {
  const f = fixture()
  f.register('one', true)
  await f.controller.connect('one')
  f.bridge.closeTerminal = async () => { throw new Error('backend restarted') }
  f.bridge.terminals = async () => { throw new Error('offline') }
  assert.equal(await f.controller.close('one'), false)
  assert(f.states.get('one')?.terminalId)
  f.bridge.terminals = async () => []
  assert.equal(await f.controller.close('one'), true)
  assert(!f.states.has('one'))
})

test('retry after uncertain creation reuses request identity and cannot adopt an unrelated shell', async () => {
  const f = fixture()
  let listing = 0
  f.bridge.terminals = async () => { listing++; return listing === 1 ? [] : [info('unrelated')] }
  f.bridge.openTerminal = async (sessionId, requestId) => {
    f.opened.push({ sessionId, requestId })
    if (f.opened.length === 1) throw new Error('response lost')
    return info('original-request-result')
  }
  f.register('one')
  await f.controller.connect('one')
  assert.equal(f.states.get('one')?.status, 'error')
  await f.controller.connect('one')
  assert.equal(f.opened.length, 2)
  assert.equal(f.opened[0]!.requestId, f.opened[1]!.requestId)
  assert.equal(listing, 1)
  assert.equal(f.states.get('one')?.terminalId, 'original-request-result')
})

test('old or archived workspaces can adopt existing terminals but cannot create new ones', async () => {
  const f = fixture()
  f.host.canCreate = () => false
  f.live.push(info('old-pty'))
  f.register('restore'); f.register('new', true)
  await Promise.all([f.controller.connect('restore'), f.controller.connect('new')])
  assert.equal(f.states.get('restore')?.terminalId, 'old-pty')
  assert.equal(f.states.get('new')?.status, 'idle')
  assert.equal(f.opened.length, 0)
  f.host.canCreate = () => true
  await f.controller.connect('new')
  assert.equal(f.opened.length, 1)
})

test('unmount during discovery drops late results without creating, restoring or closing terminals', async () => {
  const f = fixture(), listing = deferred<TerminalInfo[]>()
  f.bridge.terminals = () => listing.promise
  f.register('one')
  const opening = f.controller.connect('one')
  await tick()
  f.controller.dispose()
  listing.resolve([info('one'), info('two')])
  await opening
  assert.equal(f.states.size, 0)
  assert.deepEqual(f.opened, [])
  assert.deepEqual(f.restored, [])
  assert.deepEqual(f.closed, [])
})

test('unmount after creation dispatch preserves the shell unless an explicit close was already requested', async () => {
  for (const explicitClose of [false, true]) {
    const f = fixture(), opened = deferred<TerminalInfo>()
    f.bridge.openTerminal = () => opened.promise
    f.register('one', true)
    const opening = f.controller.connect('one')
    await tick()
    const closing = explicitClose ? f.controller.close('one') : null
    f.controller.dispose()
    opened.resolve(info('late'))
    await opening
    if (closing) assert.equal(await closing, true)
    assert.equal(f.states.size, 0)
    assert.deepEqual(f.closed, explicitClose ? ['late'] : [])
  }
})

test('reconnect unbinds a confirmed-absent terminal and creates a fresh replacement with a new request ID', async () => {
  const f = fixture()
  f.register('one', true)
  await f.controller.connect('one')
  const staleId = f.states.get('one')!.terminalId!
  const firstRequestId = f.opened[0]!.requestId
  f.live.length = 0
  await f.controller.reconnect('one')
  assert.equal(f.opened.length, 2)
  assert.notEqual(f.opened[1]!.requestId, firstRequestId)
  assert.notEqual(f.states.get('one')?.terminalId, staleId)
  assert.equal(f.states.get('one')?.status, 'ready')
})

test('reconnect keeps a still-present terminal without creating a duplicate shell', async () => {
  const f = fixture()
  f.register('one', true)
  await f.controller.connect('one')
  const id = f.states.get('one')!.terminalId!
  f.states.set('one', { status: 'error', terminalId: id, operation: 'open', error: 'transient' })
  await f.controller.reconnect('one')
  assert.equal(f.opened.length, 1)
  assert.deepEqual(f.states.get('one'), { status: 'ready', terminalId: id, error: '' })
})

test('reconnect preserves the bound terminal ID when listing fails offline', async () => {
  const f = fixture()
  f.register('one', true)
  await f.controller.connect('one')
  const id = f.states.get('one')!.terminalId!
  f.bridge.terminals = async () => { throw new Error('offline') }
  await f.controller.reconnect('one')
  assert.equal(f.opened.length, 1)
  assert.deepEqual(f.states.get('one'), { status: 'error', terminalId: id, operation: 'open', error: 'offline' })
})

test('closing during reconnect absence check cancels replacement creation cleanly', async () => {
  const f = fixture(), listing = deferred<TerminalInfo[]>()
  f.register('one', true)
  await f.controller.connect('one')
  const id = f.states.get('one')!.terminalId!
  f.bridge.terminals = () => listing.promise
  const reconnecting = f.controller.reconnect('one')
  await tick()
  const closing = f.controller.close('one')
  listing.resolve([])
  await reconnecting
  assert.equal(await closing, true)
  assert.equal(f.opened.length, 1)
  assert.deepEqual(f.closed, [id])
  assert(!f.states.has('one'))
})
