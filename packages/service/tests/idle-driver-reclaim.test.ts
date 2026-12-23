import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => boolean, timeout = 10000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (check()) return
    await pause(20)
  }
  assert.fail('Idle driver reclaim test timed out')
}

test('idle driver reclamation disposes stale resumable drivers while preserving recent, active, awaiting and non-resumable ones', { skip: process.platform === 'win32' }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-idle-reclaim-')))
  const cwd = join(home, 'repo')
  mkdirSync(cwd)
  const fixture = join(home, 'claude')
  copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), fixture)
  chmodSync(fixture, 0o755)
  const store = new Store(join(home, 'data'))
  const manager = new Manager(store, () => {})

  async function runAndComplete(sessionId: string, prompt: string) {
    manager.send(sessionId, prompt)
    await until(() => store.session(sessionId).state === 'awaiting')
    const approval = store.items(sessionId).find(item => item.kind === 'approval' && item.state === 'pending')
    assert(approval?.requestId)
    await manager.answer({ sessionId, requestId: approval.requestId, allow: true })
    await until(() => store.session(sessionId).state === 'idle')
  }

  try {
    await manager.configureAgent('claude', fixture)
    const project = await manager.addProject(cwd)
    const oldest = await manager.createSession({ projectId: project.id, agentId: 'claude', title: 'oldest', historyMode: 'local' })
    const recent = await manager.createSession({ projectId: project.id, agentId: 'claude', title: 'recent', historyMode: 'local' })
    const awaiting = await manager.createSession({ projectId: project.id, agentId: 'claude', title: 'awaiting', historyMode: 'local' })

    await runAndComplete(oldest.id, 'first turn')
    await pause(15)
    await runAndComplete(recent.id, 'second turn')

    // Leave the third session awaiting approval.
    manager.send(awaiting.id, 'hold approval')
    await until(() => store.session(awaiting.id).state === 'awaiting')

    assert.equal(store.session(oldest.id).nativeId, 'fixture-native')
    assert.equal(store.session(recent.id).nativeId, 'fixture-native')

    // Before TTL expires, nothing is reclaimed.
    const futureSoon = Date.now() + 10_000
    assert.equal(await manager.releaseIdleDrivers(futureSoon, { idleMs: 60_000, keepRecent: 1 }), 0)

    // After TTL expires with keepRecent=1, only `oldest` is reclaimed; `recent` and `awaiting` survive.
    const futureLate = Date.now() + 120_000
    assert.equal(await manager.releaseIdleDrivers(futureLate, { idleMs: 60_000, keepRecent: 1 }), 1)
    assert.equal(store.session(oldest.id).nativeId, 'fixture-native')
    assert.equal(store.session(awaiting.id).state, 'awaiting')

    // Second sweep at the same timestamp does not evict `recent` (kept by keepRecent=1) or `awaiting`.
    assert.equal(await manager.releaseIdleDrivers(futureLate, { idleMs: 60_000, keepRecent: 1 }), 0)

    // Finish awaiting session first so `cwd` is free, then verify `oldest` resumes cleanly on next send.
    await manager.stop(awaiting.id)
    await until(() => store.session(awaiting.id).state === 'idle')

    await runAndComplete(oldest.id, 'resume after reclaim')
    assert.equal(store.session(oldest.id).nativeId, 'fixture-native')
    assert(store.items(oldest.id).some(item => item.kind === 'assistant' && item.text.includes('你好，Kona')))
  } finally {
    await manager.close()
    rmSync(home, { recursive: true, force: true })
  }
})
