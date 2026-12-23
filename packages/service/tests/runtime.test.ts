import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'

test('SQLite recovery preserves conversation and expires pending permissions', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-store-test-'))
  let store: Store | undefined
  try {
    store = new Store(home)
    const project = store.addProject(home), session = store.createSession(project.id, 'claude')
    const run = store.startRun(session.id, '用户的任务')
    store.put({ id: 'permission', sessionId: session.id, runId: run, kind: 'approval', state: 'pending', title: 'Write', text: 'content', createdAt: Date.now(), requestId: 'request' })
    store.nativeId(session.id, 'original-native-id'); store.close()
    store = new Store(home); store.recover()
    assert.equal(store.session(session.id).nativeId, 'original-native-id')
    assert.equal(store.session(session.id).state, 'error')
    assert.equal(store.items(session.id).find(i => i.id === 'permission')?.state, 'expired')
    assert.equal(store.items(session.id).find(i => i.kind === 'user')?.text, '用户的任务')
  } finally { store?.close(); rmSync(home, { recursive: true, force: true }) }
})

async function until(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await new Promise(r => setTimeout(r, 20)) }
  assert.fail('Timed out waiting for runtime state')
}
test('permission is bound to a single live request; denied actions do not execute; Unicode streaming is reconciled', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-driver-test-'))
  const command = join(home, 'fixture-claude'), projectPath = join(home, 'project')
  copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url)), command); chmodSync(command, 0o755); mkdirSync(projectPath)
  const store = new Store(home), manager = new Manager(store, () => {})
  try {
    store.setSetting('agent.claude.command', command)
    await manager.refreshAgents()
    const probe = await manager.probeAgent('claude')
    assert.equal(probe.status, 'connected')
    assert.equal(manager.snapshot().sessions.length, 0)
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.probe?.status, 'connected')
    await manager.configureAgent('claude', '/no-such-kona-agent')
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.probe, null)
    await manager.configureAgent('claude', command)
    const project = await manager.addProject(projectPath), session = await manager.createSession({ projectId: project.id, agentId: 'claude' })
    manager.send(session.id, 'first')
    await until(() => store.session(session.id).state === 'awaiting')
    const competing = await manager.createSession({ projectId: project.id, agentId: 'claude' })
    assert.throws(() => manager.send(competing.id, 'conflicting edit'), /工作目录已有会话/)
    assert.equal(store.items(competing.id).length, 0)
    const denied = store.items(session.id).find(i => i.state === 'pending')!
    manager.answer({ sessionId: session.id, requestId: denied.requestId!, allowed: false })
    await until(() => store.session(session.id).state === 'idle')
    assert.equal(existsSync(join(projectPath, 'approved.txt')), false)
    assert.equal(store.items(session.id).filter(i => i.kind === 'assistant').length, 1)
    assert.equal(store.items(session.id).find(i => i.kind === 'assistant')?.text, '你好，Kona')
    manager.send(session.id, 'second')
    await until(() => store.session(session.id).state === 'awaiting')
    assert.throws(() => manager.answer({ sessionId: session.id, requestId: denied.requestId!, allowed: true }), /过期/)
    const allowed = store.items(session.id).find(i => i.state === 'pending')!
    manager.answer({ sessionId: session.id, requestId: allowed.requestId!, allowed: true })
    assert.throws(() => manager.answer({ sessionId: session.id, requestId: allowed.requestId!, allowed: true }), /过期/)
    await until(() => store.session(session.id).state === 'idle')
    assert.equal(existsSync(join(projectPath, 'approved.txt')), true)
    manager.send(session.id, 'third')
    await until(() => store.session(session.id).state === 'awaiting')
    const stale = store.items(session.id).find(i => i.state === 'pending')!
    await manager.stop(session.id)
    assert.throws(() => manager.answer({ sessionId: session.id, requestId: stale.requestId!, allowed: true }), /过期/)
    await until(() => store.session(session.id).state === 'idle')
    assert.equal(store.items(session.id).find(i => i.id === stale.id)?.state, 'expired')
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})
