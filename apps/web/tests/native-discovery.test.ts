import test from 'node:test'
import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { NativeDiscovery, discoveryKey, type NativeDiscoveryState } from '@kona/web/native-discovery'
import { moveNavigationItem, navigationGroups, replaceNavigationOrder, sessionPreview, sidebarProjects, sidebarSessions } from '@kona/web/session-navigation'
import type { AgentId, AgentInfo, Session, Snapshot } from '@kona/shared/protocol'
import type { NativeThread, NativeThreadPage } from '@kona/shared/native-history'

const agent = (id: AgentId): AgentInfo => ({ id, name: id, installed: true, command: `/${id}`, version: '1', supported: true, transport: 'acp', detail: '', probe: null })
const snapshot = (): Snapshot => ({ projects: [{ id: 'one', name: 'one', path: '/one', createdAt: 1 }, { id: 'two', name: 'two', path: '/two', createdAt: 2 }], agents: [agent('codex'), agent('dsh'), { ...agent('pi'), installed: false }, agent('chatgpt')], sessions: [] })
const thread = (id: string, agentId: AgentId = 'codex'): NativeThread => ({ id, agentId, cwd: '/one', title: id, createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null })
const tick = () => new Promise(resolve => setImmediate(resolve))
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: Error) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b }); return { resolve, reject, promise } }

test('discovery auto-lists every project/installed history Agent once, shares one queue, and refreshes only stale entries', async () => {
  const state = reactive<NativeDiscoveryState>({}), calls: string[] = []; let now = 100000, active = 0, maximum = 0
  const controller = new NativeDiscovery(state, async input => { active++; maximum = Math.max(maximum, active); calls.push(`${input.projectId}:${input.agentId}`); await tick(); active--; return { threads: [], nextCursor: null } }, () => now)
  controller.sync(snapshot(), true); controller.sync(snapshot(), true)
  for (let i = 0; i < 6; i++) await tick()
  assert.deepEqual(calls, ['one:codex', 'one:dsh', 'two:codex', 'two:dsh']); assert.equal(maximum, 1)
  controller.refresh(undefined, undefined, true); await tick(); assert.equal(calls.length, 4)
  now += 60001; controller.refresh(undefined, undefined, true)
  for (let i = 0; i < 6; i++) await tick()
  assert.equal(calls.length, 8)
  controller.sync(snapshot(), false); controller.refresh(); await tick(); assert.equal(calls.length, 8)
  controller.dispose()
})

test('failure keeps the last list; pagination deduplicates IDs and rejects repeating cursors without retry loops', async () => {
  const state = reactive<NativeDiscoveryState>({}), source = snapshot(); source.projects.length = 1; source.agents = [agent('codex')]
  let mode = 0, calls = 0
  const controller = new NativeDiscovery(state, async input => { calls++; if (mode === 1) throw new Error('offline'); return input.cursor ? { threads: [thread('a'), thread('b')], nextCursor: input.cursor } : { threads: [thread('a')], nextCursor: 'page2' } })
  controller.sync(source, true); await tick(); const group = state['one:codex']!
  mode = 1; controller.refresh('one'); await tick(); assert.equal(group.threads[0]?.id, 'a'); assert.match(group.error, /offline/)
  controller.sync(source, true); await tick(); assert.equal(calls, 2)
  mode = 0; controller.more('one', 'codex'); await tick(); assert.deepEqual(group.threads.map(t => t.id), ['a', 'b']); assert.equal(group.cursor, null); assert.match(group.error, /重复/)
  controller.more('one', 'codex'); await tick(); assert.equal(calls, 3)
  controller.dispose()
})

test('profile changes, project removal and disposal discard late scan results', async () => {
  const state = reactive<NativeDiscoveryState>({}), source = snapshot(); source.projects.length = 1; source.agents = [agent('codex')]
  const first = deferred<NativeThreadPage>(), second = deferred<NativeThreadPage>(); let count = 0
  const controller = new NativeDiscovery(state, () => ++count === 1 ? first.promise : second.promise)
  controller.sync(source, true)
  source.agents[0] = { ...source.agents[0]!, selectedProfile: { id: 'new', agentId: 'codex', name: 'new', kind: 'native', endpoint: '', model: '', createdAt: 1 } }
  controller.sync(source, true); first.resolve({ threads: [thread('old-profile')], nextCursor: null }); await tick()
  assert.equal(state['one:codex']!.profileId, 'new'); assert.equal(state['one:codex']!.threads.length, 0)
  controller.sync({ ...source, projects: [] }, true); second.resolve({ threads: [thread('deleted-project')], nextCursor: null }); await tick()
  assert.equal(Object.keys(state).length, 0); controller.dispose(); controller.sync(source, true); assert.equal(count, 2)
})

test('stale refresh preserves loaded page depth and replaces the list only after all pages arrive', async () => {
  const state = reactive<NativeDiscoveryState>({}), source = snapshot(); source.projects.length = 1; source.agents = [agent('codex')]
  const last = deferred<NativeThreadPage>(), calls: (string | undefined)[] = []; let refreshing = false, now = 100000
  const controller = new NativeDiscovery(state, async input => {
    calls.push(input.cursor)
    if (refreshing) return input.cursor ? last.promise : { threads: [thread('new'), thread('a')], nextCursor: 'fresh-page2' }
    return input.cursor ? { threads: [thread('b')], nextCursor: null } : { threads: [thread('a'), thread('removed')], nextCursor: 'old-page2' }
  }, () => now)
  controller.sync(source, true); await tick(); controller.more('one', 'codex'); await tick()
  const group = state['one:codex']!
  assert.deepEqual(group.threads.map(t => t.id), ['a', 'removed', 'b'])
  refreshing = true; now += 60001; controller.refresh(undefined, undefined, true); await tick()
  assert.equal(group.loading, true)
  assert.deepEqual(group.threads.map(t => t.id), ['a', 'removed', 'b'], 'keep the complete previous list while later pages load')
  assert.deepEqual(calls, [undefined, 'old-page2', undefined, 'fresh-page2'], 'refresh follows new cursors, never reuses the previous page token')
  last.resolve({ threads: [thread('a'), thread('b')], nextCursor: null }); await tick()
  assert.deepEqual(group.threads.map(t => t.id), ['new', 'a', 'b'], 'replace deleted rows and deduplicate the fresh pages')
  assert.deepEqual(group.visited, ['fresh-page2']); assert.equal(group.cursor, null); assert.equal(group.loading, false)
  controller.dispose()
})

test('a failed later refresh page preserves the previous list and pagination until retry succeeds', async () => {
  const state = reactive<NativeDiscoveryState>({}), source = snapshot(); source.projects.length = 1; source.agents = [agent('codex')]
  let mode: 'initial' | 'failed' | 'retry' | 'shorter' = 'initial'
  const controller = new NativeDiscovery(state, async input => {
    if (mode === 'shorter') return { threads: [thread('new')], nextCursor: null }
    if (mode === 'initial') return input.cursor ? { threads: [thread('b')], nextCursor: 'old-page3' } : { threads: [thread('a')], nextCursor: 'old-page2' }
    if (!input.cursor) return { threads: [thread('new')], nextCursor: 'fresh-page2' }
    if (mode === 'failed') throw new Error('second page unavailable')
    return { threads: [thread('b')], nextCursor: 'fresh-page3' }
  })
  controller.sync(source, true); await tick(); controller.more('one', 'codex'); await tick()
  const group = state['one:codex']!
  mode = 'failed'; controller.refresh('one'); await tick()
  assert.match(group.error, /second page unavailable/); assert.equal(group.loading, false)
  assert.deepEqual(group.threads.map(t => t.id), ['a', 'b']); assert.equal(group.cursor, 'old-page3'); assert.deepEqual(group.visited, ['old-page2'])
  mode = 'retry'; controller.refresh('one'); await tick()
  assert.equal(group.error, ''); assert.deepEqual(group.threads.map(t => t.id), ['new', 'b']); assert.equal(group.cursor, 'fresh-page3')
  mode = 'shorter'; controller.refresh('one'); await tick()
  assert.deepEqual(group.threads.map(t => t.id), ['new']); assert.deepEqual(group.visited, []); assert.equal(group.cursor, null)
  controller.dispose()
})

test('changing profile during a multi-page refresh discards the entire old result', async () => {
  const state = reactive<NativeDiscoveryState>({}), source = snapshot(); source.projects.length = 1; source.agents = [agent('codex')]
  const last = deferred<NativeThreadPage>(); let mode: 'initial' | 'refresh' | 'profile' = 'initial'
  const controller = new NativeDiscovery(state, async input => {
    if (mode === 'profile') return { threads: [thread('new-account')], nextCursor: null }
    if (input.cursor) return mode === 'refresh' ? last.promise : { threads: [thread('b')], nextCursor: null }
    return { threads: [thread('a')], nextCursor: 'page2' }
  })
  controller.sync(source, true); await tick(); controller.more('one', 'codex'); await tick()
  mode = 'refresh'; controller.refresh('one'); await tick()
  source.agents[0] = { ...source.agents[0]!, selectedProfile: { id: 'new', agentId: 'codex', name: 'new', kind: 'native', endpoint: '', model: '', createdAt: 1 } }
  mode = 'profile'; controller.sync(source, true)
  last.resolve({ threads: [thread('old-account')], nextCursor: null }); await tick()
  assert.equal(state['one:codex']!.profileId, 'new'); assert.deepEqual(state['one:codex']!.threads.map(t => t.id), ['new-account'])
  controller.dispose()
})

test('navigation merges native/local identities by project, Agent and profile, preserves archives and allows equal titles', async () => {
  const source = snapshot(), state = reactive<NativeDiscoveryState>({})
  const controller = new NativeDiscovery(state, async input => ({ threads: input.projectId === 'one' ? [thread('linked', input.agentId), thread('archived', input.agentId), thread('unlinked', input.agentId)] : [], nextCursor: null }))
  controller.sync(source, true); for (let i = 0; i < 6; i++) await tick()
  const session = (id: string, nativeId: string, archived = false): Session => ({ id, nativeId, archived, projectId: 'one', agentId: 'codex', title: 'Same title', model: '', state: 'idle', createdAt: 1, updatedAt: 2, cwd: '/one', baseCommit: null, worktree: false, handoffFrom: null, nativeLinked: true, historyMode: 'native' })
  source.sessions = [{ ...session('local', 'linked'), createdAt: 100, updatedAt: 100 }, session('hidden', 'archived', true), { ...session('another-profile', 'unlinked'), profileId: 'other' }]
  const groups = navigationGroups(source, state, false, '')
  const codex = groups[0]!.agents.find(group => group.id === 'codex')!
  assert.equal(codex.rows.length, 3); assert.equal(codex.rows.filter(row => row.thread?.id === 'linked').length, 1)
  assert.equal(codex.rows.find(row => row.thread?.id === 'linked')?.session?.id, 'local')
  assert.equal(codex.rows.find(row => row.key === 'local')?.updatedAt, 2)
  assert.equal(codex.rows.filter(row => row.thread?.id === 'archived').length, 0)
  assert.equal(codex.rows.filter(row => row.thread?.id === 'unlinked').length, 1)
  assert.equal(groups[0]!.agents.find(group => group.id === 'dsh')!.rows.length, 3)
  assert.equal(groups[0]!.rows.length, 6)
  assert.deepEqual(new Set(groups[0]!.rows.map(row => row.agentId)), new Set(['codex', 'dsh']))
  assert.equal(groups[0]!.rows[0]!.key, 'another-profile')
  assert.deepEqual(sidebarProjects(groups, ['two', 'one']).map(group => group.project.id), ['two', 'one'])
  assert.equal(navigationGroups(source, state, true, '')[0]!.agents[0]!.rows[0]!.key, 'hidden')
  assert.equal(navigationGroups(source, state, false, 'Same title')[0]!.agents[0]!.rows.length, 2)
  assert.equal(discoveryKey('one', 'codex'), codex.key); controller.dispose()
})

test('project previews include the active row, show the final single row and respect manual order', () => {
  const rows = Array.from({ length: 20 }, (_, index) => ({
    key: String(index), orderKey: String(index), title: String(index), agentId: 'codex' as const,
    cwd: '/one', updatedAt: 20 - index, createdAt: 20 - index,
  }))
  assert.deepEqual(sessionPreview(rows, 5, '18', false).map(row => row.key), ['0', '1', '2', '3', '4', '18'])
  assert.equal(sessionPreview(rows.slice(0, 6), 5, '', false).length, 6)
  assert.equal(sessionPreview(rows.slice(0, 6), 5, '', true).length, 5)
  assert.equal(sessionPreview(rows, 15, '', false).length, 15)
  assert.deepEqual(replaceNavigationOrder(['codex-1', 'dsh-1', 'codex-2'], ['codex-2', 'codex-1']), ['codex-2', 'dsh-1', 'codex-1'])
  const manual = moveNavigationItem(rows.map(row => row.key), '5', '1', false)
  assert.deepEqual(sidebarSessions(rows, manual).slice(0, 3).map(row => row.key), ['0', '5', '1'])
  assert.deepEqual(sidebarSessions(rows.slice(0, 3), ['2', '1']).map(row => row.key), ['2', '1', '0'])
})

test('scan errors do not materialize empty agent groups and auto-retry on reconnect', async () => {
  const source = snapshot(), state = reactive<NativeDiscoveryState>({}); let now = 100000, fail = true
  source.projects.length = 1
  const controller = new NativeDiscovery(state, async input => {
    if (fail) throw new Error('service restarting')
    return { threads: input.agentId === 'codex' ? [thread('a', 'codex')] : [], nextCursor: null }
  }, () => now)
  controller.sync(source, true)
  for (let i = 0; i < 4; i++) await tick()
  assert.match(state['one:codex']!.error, /service restarting/)
  assert.match(state['one:dsh']!.error, /service restarting/)
  assert.deepEqual(navigationGroups(source, state, false, '')[0]!.agents, [])

  // Reconnecting immediately retries failed groups even within the 60s stale window.
  fail = false; now += 2000
  controller.sync(source, false)
  controller.sync(source, true)
  for (let i = 0; i < 4; i++) await tick()
  assert.equal(state['one:codex']!.error, '')
  assert.equal(state['one:dsh']!.error, '')
  assert.deepEqual(navigationGroups(source, state, false, '')[0]!.agents.map(g => g.id), ['codex'])

  // A later scan error on an agent that already has sessions keeps that agent group visible.
  fail = true
  controller.refresh('one')
  for (let i = 0; i < 4; i++) await tick()
  const groups = navigationGroups(source, state, false, '')[0]!.agents
  assert.deepEqual(groups.map(g => g.id), ['codex'])
  assert.match(groups[0]!.scan!.error, /service restarting/)
  controller.dispose()
})

test('linked native sessions adopt thread.title only when their local title is an automatic placeholder', () => {
  const mkSession = (id: string, agentId: AgentId, nativeId: string, title: string): Session => ({
    id, projectId: 'one', agentId, title, model: '', state: 'idle', nativeId,
    archived: false, createdAt: 1, updatedAt: 2, cwd: '/one', baseCommit: null, worktree: false, historyMode: 'native',
  })
  const source: Snapshot = {
    projects: [{ id: 'one', name: 'one', path: '/one', createdAt: 1 }],
    agents: [agent('antigravity'), agent('codex')],
    sessions: [
      mkSession('s1', 'antigravity', 'n1', 'antigravity · 2026/12/26 21:45:15'),
      mkSession('s2', 'codex', 'n2', 'codex · 12/26/2026, 9:45:15 PM'),
      mkSession('s3', 'antigravity', 'n3', 'antigravity · 架构讨论'),
      mkSession('s4', 'antigravity', 'n4', '自定义标题'),
      mkSession('s5', 'antigravity', 'n5', 'antigravity · 2026/12/26 22:00:00'),
    ],
  }
  const discovery: NativeDiscoveryState = {
    [discoveryKey('one', 'antigravity')]: {
      projectId: 'one', agentId: 'antigravity', profileId: '',
      threads: [
        { ...thread('n1', 'antigravity'), title: 'Fix Auth Flow' },
        { ...thread('n3', 'antigravity'), title: 'Other Title 3' },
        { ...thread('n4', 'antigravity'), title: 'Other Title 4' },
        { ...thread('n5', 'antigravity'), title: '未命名会话' },
      ],
      cursor: null, visited: [], loading: false, error: '', updatedAt: 1,
    },
    [discoveryKey('one', 'codex')]: {
      projectId: 'one', agentId: 'codex', profileId: '',
      threads: [{ ...thread('n2', 'codex'), title: 'Refactor Sidebar' }],
      cursor: null, visited: [], loading: false, error: '', updatedAt: 1,
    },
  }
  const project = navigationGroups(source, discovery, false, '')[0]!
  const byId = new Map(project.rows.map(row => [row.key, row.title]))
  assert.equal(byId.get('s1'), 'Fix Auth Flow')
  assert.equal(byId.get('s2'), 'Refactor Sidebar')
  assert.equal(byId.get('s3'), 'antigravity · 架构讨论')
  assert.equal(byId.get('s4'), '自定义标题')
  assert.equal(byId.get('s5'), 'antigravity · 2026/12/26 22:00:00')
})
