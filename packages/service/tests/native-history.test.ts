import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, copyFileSync, chmodSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'
import { codexHistoryItem } from '@kona/service/agents/codex-history'
import { CodexDriver } from '@kona/service/agents/codex'
import { randomUUID } from 'node:crypto'

test('native browsing is scoped, paginated and read-only; linking stores references, duplicate links reuse the session and continuation resumes native ID', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-history-')), projectPath = join(home, 'project'), outside = join(home, 'outside')
  mkdirSync(projectPath); mkdirSync(outside)
  const command = join(home, 'codex-fixture'); copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const thread = (id: string, cwd: string, active = false) => ({ id, cwd, name: `Native ${id}`, preview: '', createdAt: 100, updatedAt: 200, status: { type: active ? 'active' : 'notLoaded' } })
  writeFileSync(join(projectPath, '.native-history-fixture.json'), JSON.stringify({ threads: [thread('source', projectPath), thread('other-project', outside), thread('busy', projectPath, true)], pageSize: 1, items: {
    source: [
      { turnId: 'old-turn', startedAtMs: 100, item: { id: 'u', type: 'userMessage', content: [{ type: 'text', text: 'Original history remains native' }] } },
      { turnId: 'old-turn', startedAtMs: 110, item: { id: 'a', type: 'agentMessage', text: 'Original answer remains native' } },
    ],
  } }))
  let manager = new Manager(new Store(join(home, 'kona')), () => {})
  try {
    await manager.configureAgent('codex', command)
    const project = await manager.addProject(projectPath)
    const input = { projectId: project.id, agentId: 'codex' as const }
    const list = await manager.nativeSessions(input)
    assert.deepEqual(list.threads.map(t => t.id), ['source', 'busy'])
    const concurrent = await Promise.all(Array.from({ length: 6 }, () => manager.nativeSessions(input)))
    assert(concurrent.every(page => page.threads.some(thread => thread.id === 'source')), 'rapid navigation queues native readers instead of rejecting valid reads')
    const latest = await manager.nativeHistory({ ...input, nativeId: 'source' })
    assert.equal(latest.items[0]?.text, 'Original answer remains native')
    assert.equal(latest.nextCursor, '1')
    const older = await manager.nativeHistory({ ...input, nativeId: 'source', cursor: latest.nextCursor! })
    assert.equal(older.items[0]?.kind, 'user'); assert.equal(older.nextCursor, null)
    await assert.rejects(() => manager.nativeHistory({ ...input, nativeId: 'other-project' }), /不属于所选项目/)
    const calls = () => readFileSync(join(projectPath, '.native-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(calls().some(call => ['thread/resume', 'thread/start', 'turn/start'].includes(call.method)), false)
    assert.equal(calls().some(call => call.method === 'thread/items/list' && call.params.threadId === 'other-project'), false)
    const busy = await manager.linkNativeSession({ ...input, nativeId: 'busy' })
    assert.equal(busy.nativeId, 'busy'); assert.equal(busy.state, 'idle')
    const busyPage = await manager.nativeHistory({ ...input, nativeId: 'busy', sessionId: busy.id })
    assert.equal(busyPage.thread.active, true)
    assert.equal(calls().some(call => ['thread/resume', 'thread/start', 'turn/start'].includes(call.method)), false, 'opening a running chat only reads metadata and history')
    const linked = await manager.linkNativeSession({ ...input, nativeId: 'source' })
    assert.equal(linked.nativeLinked, true); assert.equal(linked.nativeId, 'source'); assert.equal(linked.cwd, project.path)
    assert.equal(manager.detail(linked.id).items.length, 0)
    const duplicate = await manager.linkNativeSession({ ...input, nativeId: 'source' }); assert.equal(duplicate.id, linked.id)
    assert.equal(manager.snapshot().sessions.length, 2)
    const db = new DatabaseSync(join(home, 'kona/kona.sqlite'), { readOnly: true })
    assert.equal(db.prepare('SELECT count(*) AS n FROM items').get()?.n, 0); db.close()
    manager.send(busy.id, 'Must not interrupt the external run')
    for (let i = 0; i < 100; i++) { if (manager.detail(busy.id).session.state === 'error') break; await new Promise(resolve => setTimeout(resolve, 30)) }
    assert.equal(manager.detail(busy.id).session.state, 'error')
    assert.equal(calls().some(call => ['thread/resume', 'thread/start', 'turn/start'].includes(call.method)), false, 'an external active chat cannot be resumed by sending')
    // An existing Kona worktree keeps its own cwd even though its project points to the source checkout.
    writeFileSync(join(outside, '.native-history-fixture.json'), JSON.stringify({ threads: [thread('worktree-native', outside)], items: { 'worktree-native': [{ turnId: 'worktree-turn', item: { id: 'a', type: 'agentMessage', text: 'Worktree history' } }] } }))
    const worktreeSession = manager.store.createSession(project.id, 'codex', '', { cwd: outside, baseCommit: null, worktree: true })
    manager.store.nativeId(worktreeSession.id, 'worktree-native')
    assert.equal((await manager.nativeHistory({ ...input, nativeId: 'worktree-native' })).items[0]?.text, 'Worktree history')
    assert.equal((await manager.linkNativeSession({ ...input, nativeId: 'worktree-native' })).id, worktreeSession.id)
    await manager.close(); manager = new Manager(new Store(join(home, 'kona')), () => {})
    await manager.refreshAgents()
    assert.equal(manager.detail(linked.id).session.nativeId, 'source')
    manager.send(linked.id, 'Continue the original task')
    for (let i = 0; i < 100; i++) { if (manager.detail(linked.id).session.state === 'idle') break; await new Promise(resolve => setTimeout(resolve, 30)) }
    assert.equal(manager.detail(linked.id).session.state, 'idle')
    assert(manager.detail(linked.id).items.some(item => item.text === 'NATIVE_RESUMED'))
    assert.equal(calls().filter(call => call.method === 'thread/resume')[0].params.threadId, 'source')
    assert.equal(calls().some(call => call.method === 'thread/start'), false)
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('native history is inert text, never a live permission request', () => {
  const item = codexHistoryItem('thread', 'turn', { id: 'item', type: 'userMessage', content: [{ type: 'text', text: '<script>history</script>' }, { type: 'localImage', path: '/tmp/photo.png' }] }, 1)
  assert.equal(item.text, '<script>history</script>'); assert.deepEqual(item.images, [{ index: 0, name: 'photo.png' }])
  const permission = codexHistoryItem('thread', 'turn', { id: 'old-permission', type: 'requestApproval', requestId: 'old' }, 1)
  assert.equal(permission.kind, 'notice'); assert.equal(permission.state, 'done'); assert.equal(permission.requestId, undefined)
})

test('switching the selected account while a native link is queued cannot bind old history to the new account', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-link-profile-')), projectPath = join(home, 'project'), command = join(home, 'codex-fixture')
  mkdirSync(projectPath); copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  writeFileSync(join(projectPath, '.native-history-fixture.json'), JSON.stringify({ threads: [{ id: 'source', cwd: projectPath, name: 'Existing native session', preview: '', createdAt: 100, updatedAt: 200, status: { type: 'notLoaded' } }], items: {} }))
  const manager = new Manager(new Store(join(home, 'kona')), () => {}), releases: (() => void)[] = []
  try {
    await manager.configureAgent('codex', command); const project = await manager.addProject(projectPath)
    const first = await manager.addAgentProfile({ id: randomUUID(), agentId: 'codex', name: 'First', kind: 'native', endpoint: '', model: '', createdAt: 1 })
    const second = await manager.addAgentProfile({ id: randomUUID(), agentId: 'codex', name: 'Second', kind: 'native', endpoint: '', model: '', createdAt: 2 })
    await manager.selectAgentProfile('codex', first.id)
    for (let i = 0; i < 3; i++) releases.push(await manager['history']['queue'].acquire())
    const input = { projectId: project.id, agentId: 'codex' as const, nativeId: 'source' }
    const linking = manager.linkNativeSession(input)
    await manager.selectAgentProfile('codex', second.id)
    for (const release of releases.splice(0)) release()
    await assert.rejects(linking, /账号.*变化/)
    assert.equal(manager.snapshot().sessions.length, 0, 'a stale link must not create a reference under the wrong account')
    const linked = await manager.linkNativeSession(input)
    assert.equal(linked.profileId, second.id); assert.equal(manager.snapshot().sessions.length, 1)
    assert.equal(manager.detail(linked.id).items.length, 0)
    const calls = readFileSync(join(projectPath, '.native-history-calls.jsonl'), 'utf8')
    assert(!/thread\/(?:start|resume)|turn\/start|thread\/items\/list/.test(calls), 'linking only checks native metadata')
  } finally { for (const release of releases) release(); await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('native resume refuses a different returned thread ID before sending user input', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-native-identity-')), command = join(home, 'fixture')
  copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  writeFileSync(join(home, '.native-history-fixture.json'), JSON.stringify({ threads: [], resumedId: 'unexpected-fork', items: {} }))
  const driver = new CodexDriver({ command, cwd: home, nativeId: 'original', model: '' }, () => {})
  try {
    await assert.rejects(() => driver.ready(), /不同的原生会话/)
    assert.equal(readFileSync(join(home, '.native-history-calls.jsonl'), 'utf8').includes('turn/start'), false)
  } finally { driver.dispose(); await driver.process.closed; rmSync(home, { recursive: true, force: true }) }
})

test('CodexHistoryPool reuses one app-server process across repeated reads, evicts on invalidation, and replaces exited processes', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-codex-history-pool-')), projectPath = join(home, 'project'), command = join(home, 'codex-fixture')
  mkdirSync(projectPath)
  copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), command)
  chmodSync(command, 0o755)
  writeFileSync(join(projectPath, '.native-history-fixture.json'), JSON.stringify({
    threads: [{ id: 'source', cwd: projectPath, name: 'Pooled thread', preview: '', createdAt: 100, updatedAt: 200, status: { type: 'notLoaded' } }],
    items: { source: [{ turnId: 't1', startedAtMs: 100, item: { id: 'a1', type: 'agentMessage', text: 'Pooled answer' } }] },
  }))
  const calls = () => readFileSync(join(projectPath, '.native-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const initCount = () => calls().filter(call => call.method === 'initialize').length
  const manager = new Manager(new Store(join(home, 'kona')), () => {})
  let closed = false
  try {
    await manager.configureAgent('codex', command)
    const project = await manager.addProject(projectPath)
    const input = { projectId: project.id, agentId: 'codex' as const }

    // Repeated sequential and concurrent reads share one warm app-server process.
    await manager.nativeSessions(input)
    await manager.nativeSessions(input)
    await Promise.all([
      manager.nativeSessions(input),
      manager.nativeHistory({ ...input, nativeId: 'source' }),
    ])
    assert.equal(initCount(), 1, 'repeated and concurrent reads must reuse one pooled codex app-server')

    // Invalidating codex evicts and closes the warm process so the next read spawns a fresh one.
    manager.history.invalidate('codex')
    await manager.nativeSessions(input)
    assert.equal(initCount(), 2, 'invalidation must evict the cached codex app-server')

    // A process that exits externally is evicted and replaced cleanly on the next read.
    const poolEntries = [...manager.history['codexPool']['entries'].values()]
    assert.equal(poolEntries.length, 1)
    const reader = poolEntries[0]!.reader
    reader.process.kill()
    await reader.process.closed
    const afterCrash = await manager.nativeHistory({ ...input, nativeId: 'source' })
    assert.equal(afterCrash.items[0]?.text, 'Pooled answer')
    assert.equal(initCount(), 3, 'exited pooled process must be evicted and replaced')

    await manager.close()
    closed = true
    assert.equal(manager.history['codexPool'].stats().total, 0)
  } finally {
    if (!closed) await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})
