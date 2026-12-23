import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NativeAccountLogin, nativeLoginUrl, readNativeAccount } from '@kona/service/agents/native-account'
import { agentCanStart, agentSetupStep } from '@kona/shared/agent-setup'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'kona-account-')), command = join(home, 'agent')
  copyFileSync(new URL('../../../tests/fixtures/native-account-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  return { home, command, env: { KONA_ACCOUNT_FIXTURE_HOME: home } }
}
test('native sign-in reads only safe status, binds completion, cancels without replay, and rejects untrusted login URLs', async () => {
  const { home, command, env } = fixture()
  try {
    for (const id of ['codex', 'claude'] as const) {
      assert.equal((await readNativeAccount(id, command, home, env)).state, 'signed-out')
      const login = new NativeAccountLogin(id, command, home, () => {}, env)
      assert.equal((await login.done).state, 'signed-in')
      const status = await readNativeAccount(id, command, home, env)
      assert(!JSON.stringify(status).includes('PRIVATE_EMAIL')); assert(!JSON.stringify(status).includes('private-credential'))
      rmSync(join(home, 'account'))
      writeFileSync(join(home, 'mode'), 'hold')
      const pending = new NativeAccountLogin(id, command, home, () => {}, env)
      await sleep(150); await pending.cancel(); assert.equal((await pending.done).state, 'unknown'); assert.equal(existsSync(join(home, 'account')), false)
      writeFileSync(join(home, 'mode'), '')
    }
    writeFileSync(join(home, 'mode'), 'bad-url')
    assert.equal((await new NativeAccountLogin('codex', command, home, () => assert.fail('untrusted link exposed'), env).done).state, 'error')
    for (const url of ['file:///etc/passwd', 'https://user:pass@auth.openai.com/', 'https://auth.openai.com.attacker.invalid/', 'http://auth.openai.com', 'https://auth.openai.com:1234/']) assert.equal(nativeLoginUrl(url), undefined)
    assert(nativeLoginUrl('https://auth.openai.com/oauth/authorize?state=test'))
    writeFileSync(join(home, 'mode'), 'read-hold')
    for (const id of ['codex', 'claude'] as const) {
      const abort = new AbortController(), reading = readNativeAccount(id, command, home, env, abort.signal)
      await sleep(100); const started = Date.now(); abort.abort()
      assert.equal((await reading).state, 'unknown'); assert(Date.now() - started < 2500)
    }
  } finally { rmSync(home, { recursive: true, force: true }) }
})
test('account setup preserves selection eligibility, invalidates checks and model context, and guards active login from execution', async () => {
  const { home, command } = fixture(), previous = process.env.KONA_ACCOUNT_FIXTURE_HOME
  process.env.KONA_ACCOUNT_FIXTURE_HOME = home
  const project = join(home, 'project'); mkdirSync(project)
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('codex', command)
    const p = await manager.addProject(project), session = store.createSession(p.id, 'codex')
    await manager.nativeAccountStatus('codex')
    let agent = manager.snapshot().agents.find(agent => agent.id === 'codex')!
    assert.equal(agentSetupStep(agent).kind, 'login'); assert.equal(agentCanStart(agent), false)
    store.setSetting('agent.codex.model-check', JSON.stringify({ command: agent.command, version: agent.version, status: 'passed', detail: 'old', checkedAt: 1 })); await manager.refreshAgents()
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'codex')?.modelCheck?.status, 'passed')
    const old = manager.snapshot().agents.find(agent => agent.id === 'codex')?.accountRevision
    writeFileSync(join(home, 'mode'), 'hold'); await manager.signInNativeAccount('codex')
    assert.throws(() => manager.send(session.id, 'do not send'), /正在登录/)
    await assert.rejects(manager.configureAgent('codex', command), /正在登录/)
    assert.throws(() => manager.agentModels(p.id, 'codex'), /正在登录/)
    await manager.cancelNativeAccountSignIn('codex')
    agent = manager.snapshot().agents.find(agent => agent.id === 'codex')!
    assert.notEqual(agent.accountRevision, old); assert.equal(agent.modelCheck, null)
    writeFileSync(join(home, 'mode'), ''); await manager.signInNativeAccount('codex')
    for (let i = 0; i < 100 && manager.snapshot().agents.find(agent => agent.id === 'codex')?.nativeAccount?.state === 'signing-in'; i++) await sleep(30)
    agent = manager.snapshot().agents.find(agent => agent.id === 'codex')!
    assert.equal(agentCanStart(agent), true); assert.equal(agentSetupStep(agent).kind, 'ready')
    assert(!JSON.stringify(manager.snapshot()).includes('private-credential'))
    assert(!readFileSync(join(home, 'data/kona.sqlite')).includes(Buffer.from('private-credential')))
    assert.equal(agentCanStart({ ...agent, modelCheck: { status: 'failed', checkedAt: 1, detail: 'failure' } }), true)
    assert.equal(agentCanStart({ ...agent, installed: false }), false)
  } finally { await manager.close(); if (previous === undefined) delete process.env.KONA_ACCOUNT_FIXTURE_HOME; else process.env.KONA_ACCOUNT_FIXTURE_HOME = previous; rmSync(home, { recursive: true, force: true }) }
})
