import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { AgentAccounts } from '@kona/service/agent-accounts'
import { AgentProfiles } from '@kona/service/agent-profiles'
import { Store } from '@kona/service/store'
import type { AgentId } from '@kona/shared/protocol'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'kona-accounts-owner-')), command = join(home, 'agent')
  copyFileSync(new URL('../../../tests/fixtures/native-account-agent.mjs', import.meta.url), command)
  chmodSync(command, 0o755)
  const store = new Store(join(home, 'data')), profiles = new AgentProfiles(store)
  const invalidated: AgentId[] = [], released: { id: AgentId; keepRunning: boolean }[] = []
  const host = {
    changed: () => {},
    invalidateChecks: (id: AgentId) => { invalidated.push(id) },
    assertWorkbuddyIdle: () => {},
    releaseDrivers: async (id: AgentId, keepRunning: boolean) => { released.push({ id, keepRunning }) },
  }
  const accounts = new AgentAccounts(home, profiles, host)
  t.after(async () => { await accounts.close(); profiles.close(); store.close(); rmSync(home, { recursive: true, force: true }) })
  return { home, command, store, profiles, accounts, host, invalidated, released }
}

test('cancelling during account preparation drains the job without launching or releasing drivers', async t => {
  const f = fixture(t), entered = deferred<void>(), environment = deferred<NodeJS.ProcessEnv>()
  t.mock.method(f.profiles, 'environment', () => { entered.resolve(); return environment.promise })
  const starting = f.accounts.signIn('codex', f.command)
  await entered.promise
  assert.equal(f.accounts.activeCount(), 1)
  assert.equal(f.accounts.signingIn('codex'), true)
  const cancellation = f.accounts.cancel('codex')
  environment.resolve({ KONA_ACCOUNT_FIXTURE_HOME: f.home })
  await Promise.all([starting, cancellation])
  assert.equal(f.accounts.activeCount(), 0)
  assert.equal(f.accounts.status('codex')?.state, 'unknown')
  assert.equal(f.released.length, 0)
  assert.equal(existsSync(join(f.home, 'calls')), false)
})

test('account shutdown waits for preparations and aborts status reads before any process can spawn', async t => {
  const f = fixture(t), entered = deferred<void>(), environment = deferred<NodeJS.ProcessEnv>()
  t.mock.method(f.profiles, 'environment', () => { entered.resolve(); return environment.promise })
  const reading = f.accounts.read('codex', f.command)
  await entered.promise
  assert.equal(f.accounts.read('codex', f.command), reading, 'concurrent readers reuse the same operation')
  let closed = false
  const closing = f.accounts.close().then(() => { closed = true })
  await Promise.resolve()
  const pendingBeforeRelease = !closed
  environment.resolve({ KONA_ACCOUNT_FIXTURE_HOME: f.home })
  await Promise.all([reading, closing])
  assert(pendingBeforeRelease, 'close must wait for in-flight environment preparation')
  assert.equal(f.accounts.activeCount(), 0)
  assert.equal(existsSync(join(f.home, 'calls')), false)
  assert.throws(() => f.accounts.read('codex', f.command), /后台正在退出/)
})

test('late account reads cannot publish into a newer account revision', async t => {
  const f = fixture(t), entered = deferred<void>(), environment = deferred<NodeJS.ProcessEnv>()
  t.mock.method(f.profiles, 'environment', () => { entered.resolve(); return environment.promise })
  const reading = f.accounts.read('codex', f.command)
  await entered.promise
  const selection = f.accounts.selection('codex')
  f.accounts.invalidate('codex')
  environment.resolve({ KONA_ACCOUNT_FIXTURE_HOME: f.home })
  assert.equal((await reading).state, 'signed-out')
  assert.equal(f.accounts.status('codex'), undefined)
  assert.throws(() => f.accounts.assertCurrent(selection), /账号配置已变化/)
  assert.equal(f.accounts.activeCount(), 0)
})

test('login preparation failure clears the busy slot and replaces signing-in status', async t => {
  const f = fixture(t)
  t.mock.method(f.profiles, 'environment', async () => { throw new Error('fixture environment failure') })
  await assert.rejects(() => f.accounts.signIn('codex', f.command), /environment failure/)
  assert.equal(f.accounts.status('codex')?.state, 'error')
  assert.equal(f.accounts.signingIn(), false)
  assert.equal(f.accounts.activeCount(), 0)
})

test('an invalidated login preparation cannot replace the newer account status with its error', async t => {
  const f = fixture(t), entered = deferred<void>(), environment = deferred<NodeJS.ProcessEnv>()
  t.mock.method(f.profiles, 'environment', () => { entered.resolve(); return environment.promise })
  const starting = f.accounts.signIn('codex', f.command)
  const rejected = assert.rejects(starting, /账号配置已变化/)
  await entered.promise
  f.accounts.invalidate('codex')
  f.accounts.clearStatus('codex')
  environment.resolve({ KONA_ACCOUNT_FIXTURE_HOME: f.home })
  await rejected
  assert.equal(f.accounts.status('codex'), undefined)
  assert.equal(f.accounts.activeCount(), 0)
  assert.equal(existsSync(join(f.home, 'calls')), false)
})

test('closing account management cancels a live login and waits for its process to exit', async t => {
  const f = fixture(t)
  writeFileSync(join(f.home, 'mode'), 'hold')
  t.mock.method(f.profiles, 'environment', async () => ({ KONA_ACCOUNT_FIXTURE_HOME: f.home }))
  await f.accounts.signIn('codex', f.command)
  assert(f.accounts.signingIn('codex'))
  await f.accounts.close()
  assert.equal(f.accounts.activeCount(), 0)
  assert.equal(existsSync(join(f.home, 'account')), false)
})

test('launch uses the explicit bound profile after the default account changes', async t => {
  const f = fixture(t)
  const first = await f.profiles.add({ id: randomUUID(), agentId: 'codex', name: 'First', kind: 'api', endpoint: 'https://example.invalid/v1', model: 'first-model', createdAt: 1 })
  const second = await f.profiles.add({ id: randomUUID(), agentId: 'codex', name: 'Second', kind: 'native', endpoint: '', model: '', createdAt: 2 })
  f.profiles.secret(first.id, 'fixture-key')
  f.profiles.select('codex', second.id)
  const launch = await f.accounts.launch({ agentId: 'codex', profileId: first.id, command: f.command, cwd: f.home, nativeId: 'bound-thread' })
  assert.equal(launch.env?.CODEX_HOME, f.profiles.home(first))
  assert.equal(launch.env?.KONA_MODEL_KEY, 'fixture-key')
  assert.equal(launch.model, 'first-model')
  assert.equal(launch.nativeId, 'bound-thread')
})

test('WorkBuddy credentials are profile scoped; rejected identity changes retain the previous credential', async t => {
  const f = fixture(t)
  const first = await f.profiles.add({ id: randomUUID(), agentId: 'workbuddy', name: 'One', kind: 'native', endpoint: '', model: '', createdAt: 1 })
  const second = await f.profiles.add({ id: randomUUID(), agentId: 'workbuddy', name: 'Two', kind: 'native', endpoint: '', model: '', createdAt: 2 })
  const credential = { access: 'fixture-access', expiresAt: Date.now() + 3600000, uid: 'user-one', domain: 'https://www.codebuddy.cn', enterpriseId: '' }
  await f.accounts.setWorkbuddyCredential('workbuddy', credential, first.id)
  assert.equal(f.accounts.workbuddyCredential('workbuddy', second.id), undefined)
  assert.deepEqual(f.released, [{ id: 'workbuddy', keepRunning: true }])
  t.mock.method(f.host, 'assertWorkbuddyIdle', () => { throw new Error('active task') })
  await assert.rejects(() => f.accounts.setWorkbuddyCredential('workbuddy', { ...credential, uid: 'other-user' }, first.id), /active task/)
  assert.equal(f.accounts.workbuddyCredential('workbuddy', first.id)?.uid, 'user-one')
  await f.accounts.stop()
  assert.equal(f.accounts.workbuddyCredential('workbuddy', first.id)?.uid, 'user-one', 'draining account jobs does not release credentials still needed by consumers')
  await f.accounts.close()
  assert.equal(f.accounts.workbuddyCredential('workbuddy', first.id), undefined)
})
