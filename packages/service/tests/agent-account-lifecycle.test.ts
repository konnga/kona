import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'

test('new session/task creation and handoff reject account changes while native history is queued', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-account-selection-')), cwd = join(home, 'project')
  mkdirSync(cwd)
  const codex = join(home, 'codex'), claude = join(home, 'claude')
  copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), codex)
  copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), claude)
  chmodSync(codex, 0o755); chmodSync(claude, 0o755)
  writeFileSync(join(cwd, '.native-history-fixture.json'), JSON.stringify({
    threads: [{ id: 'source', cwd, name: 'Original conversation', preview: '', createdAt: 1, updatedAt: 2, status: { type: 'notLoaded' } }],
    items: { source: [] },
  }))
  const manager = new Manager(new Store(join(home, 'data')), () => {}), releases: (() => void)[] = []
  const blockHistory = async () => { for (let i = 0; i < 3; i++) releases.push(await manager['history']['queue'].acquire()) }
  const releaseHistory = () => { for (const release of releases.splice(0)) release() }
  try {
    await manager.configureAgent('codex', codex)
    await manager.configureAgent('claude', claude)
    const project = await manager.addProject(cwd)
    const profile = await manager.addAgentProfile({ id: randomUUID(), agentId: 'codex', name: 'Other Codex', kind: 'native', endpoint: '', model: '', createdAt: 1 })
    for (const kind of ['session', 'task']) {
      await manager.selectAgentProfile('codex', '')
      await blockHistory()
      const request = { projectId: project.id, agentId: 'codex' as const, historyMode: 'native' as const }
      const creating = kind === 'session' ? manager.createSession(request) : manager.createTask({ ...request, title: 'New task', goal: 'Goal', plan: '' })
      const rejected = assert.rejects(creating, /账号配置已变化/)
      await manager.selectAgentProfile('codex', profile.id)
      releaseHistory()
      await rejected
      assert.equal(manager.store.sessions().length, 0)
      assert.equal(manager.store.tasks.list().length, 0)
    }

    await manager.selectAgentProfile('codex', '')
    const source = manager.store.linkNative(project.id, 'codex', 'source', 'Original conversation')
    const target = await manager.addAgentProfile({ id: randomUUID(), agentId: 'claude', name: 'Other Claude', kind: 'native', endpoint: '', model: '', createdAt: 1 })
    await blockHistory()
    const handingOff = manager.handoff(source.id, 'claude', 'Continue')
    const rejected = assert.rejects(handingOff, /账号配置已变化/)
    await manager.selectAgentProfile('claude', target.id)
    releaseHistory()
    await rejected
    assert.equal(manager.store.sessions().length, 1)
    assert(!manager.store.items(source.id).some(item => item.title.startsWith('已移交')))
  } finally {
    releaseHistory()
    await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('Manager shutdown drains login preparation before clearing profile secrets or closing the store', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-account-shutdown-')), command = join(home, 'codex')
  writeFileSync(command, [
    '#!/usr/bin/env node',
    `process.env.KONA_ACCOUNT_FIXTURE_HOME = ${JSON.stringify(home)}`,
    `await import(${JSON.stringify(new URL('../../../tests/fixtures/native-account-agent.mjs', import.meta.url).href)})`,
  ].join('\n'), { mode: 0o755 })
  const manager = new Manager(new Store(join(home, 'data')), () => {})
  let closed = false
  let release!: (value: NodeJS.ProcessEnv) => void, entered!: () => void
  const waiting = new Promise<NodeJS.ProcessEnv>(resolve => { release = resolve })
  const preparing = new Promise<void>(resolve => { entered = resolve })
  try {
    await manager.configureAgent('codex', command)
    t.mock.method(manager.profiles, 'environment', () => { entered(); return waiting })
    const secretCleanup = t.mock.method(manager.profiles, 'close')
    const starting = manager.signInNativeAccount('codex')
    await preparing
    assert(manager.activeCount() > 0)
    let finished = false
    const closing = manager.close().then(() => { finished = true; closed = true })
    await new Promise(resolve => setImmediate(resolve))
    const waited = !finished, secretsRetained = secretCleanup.mock.callCount() === 0
    release({ KONA_ACCOUNT_FIXTURE_HOME: home })
    await Promise.all([starting, closing])
    assert(waited)
    assert(secretsRetained)
    assert.equal(secretCleanup.mock.callCount(), 1)
    assert.equal(existsSync(join(home, 'calls')), false, 'shutdown must prevent a delayed login from starting a child process')
  } finally {
    release({})
    if (!closed) await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('Manager shutdown waits for native-history preparation before closing profiles and SQLite', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-history-shutdown-')), cwd = join(home, 'project'), command = join(home, 'codex')
  mkdirSync(cwd)
  copyFileSync(new URL('../../../tests/fixtures/codex-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const manager = new Manager(new Store(join(home, 'data')), () => {})
  let release!: (value: NodeJS.ProcessEnv) => void, entered!: () => void, closed = false
  const environment = new Promise<NodeJS.ProcessEnv>(resolve => { release = resolve })
  const preparing = new Promise<void>(resolve => { entered = resolve })
  try {
    await manager.configureAgent('codex', command)
    const project = await manager.addProject(cwd)
    t.mock.method(manager.profiles, 'environment', () => { entered(); return environment })
    const secrets = t.mock.method(manager.profiles, 'close'), database = t.mock.method(manager.store, 'close')
    const reading = manager.nativeSessions({ projectId: project.id, agentId: 'codex' })
    const rejected = assert.rejects(reading, /退出/)
    await preparing
    assert(manager.activeCount() > 0)
    const closing = manager.close().then(() => { closed = true })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(secrets.mock.callCount(), 0); assert.equal(database.mock.callCount(), 0)
    release({}); await Promise.all([rejected, closing])
    assert.equal(secrets.mock.callCount(), 1); assert.equal(database.mock.callCount(), 1)
    assert.equal(existsSync(join(cwd, '.native-history-calls.jsonl')), false)
  } finally {
    release({}); if (!closed) await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})
