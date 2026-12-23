import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, copyFileSync, chmodSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkDefaultModel } from '@kona/service/agents/model-check'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'kona-model-check-')), command = join(home, 'agent')
  copyFileSync(new URL('../../../tests/fixtures/model-check-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  return { home, command, mode: (value: string) => writeFileSync(join(home, 'mode'), value), calls: () => readFileSync(join(home, 'calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)) }
}
async function until(check: () => boolean) { for (let i = 0; i < 400; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 25)) }; assert.fail('Model check timeout') }

test('default model check requires complete exact reply, rejects tools, sanitizes failures and handles timeout/cancellation', { timeout: 15000 }, async () => {
  const f = setup()
  try {
    for (const mode of ['success', 'wrong', 'error', 'init-fail', 'tool', 'partial', 'hold']) {
      f.mode(mode)
      const result = await checkDefaultModel('claude', { command: f.command, cwd: f.home, nativeId: null, model: '' }, new AbortController().signal, ['partial', 'hold'].includes(mode) ? 300 : 2000)
      assert.equal(result.status, mode === 'success' ? 'passed' : 'failed', mode)
      assert(!JSON.stringify(result).includes('SYNTHETIC_CREDENTIAL'))
      if (mode === 'tool') assert.match(result.detail, /工具/)
      if (['partial', 'hold'].includes(mode)) assert.match(result.detail, /超时/)
    }
    assert(!existsSync(join(f.home, 'unauthorized')))
    const cancelled = new AbortController(); cancelled.abort()
    assert.equal((await checkDefaultModel('claude', { command: f.command, cwd: f.home, nativeId: null, model: '' }, cancelled.signal)).status, 'cancelled')
    f.mode('hold'); const active = new AbortController()
    const check = checkDefaultModel('claude', { command: f.command, cwd: f.home, nativeId: null, model: '' }, active.signal)
    setTimeout(() => active.abort(), 100)
    assert.equal((await check).status, 'cancelled')
    assert(f.calls().every(call => call.args.includes('--no-session-persistence')))
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})

test('model checks persist bounded status without conversations, block upgrades/path edits, cancel and invalidate on path changes', { timeout: 40000 }, async () => {
  const f = setup(), store = new Store(join(f.home, 'data')), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('claude', f.command)
    f.mode('hold'); manager.checkAgentModel('claude')
    assert(manager.activeCount() > 0)
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.modelCheckRunning, true)
    assert.throws(() => manager.checkAgentModel('claude'), /仍在运行/)
    await assert.rejects(() => manager.configureAgent('claude', f.command), /取消/)
    manager.cancelAgentModelCheck('claude')
    await until(() => !manager.activeCount())
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.modelCheck?.status, 'cancelled')
    f.mode('success'); manager.checkAgentModel('claude'); await until(() => !manager.activeCount())
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.modelCheck?.status, 'passed')
    assert.equal(store.sessions().length, 0)
    assert.equal(store.projects().length, 0)
    const saved = store.setting('agent.claude.model-check')!
    assert(!saved.includes('KONA_CHECK_')); assert(!saved.includes('SYNTHETIC_CREDENTIAL'))
    assert.deepEqual(readdirSync(join(store.home, 'model-checks')), [])
    await manager.refreshAgents()
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.modelCheck?.status, 'passed')
    f.mode('hold'); manager.checkAgentModel('claude')
    assert.equal(store.setting('agent.claude.model-check'), 'null')
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.modelCheck, null)
    manager.cancelAgentModelCheck('claude'); await until(() => !manager.activeCount())
    await manager.configureAgent('claude', join(f.home, 'nonexistent'))
    assert.equal(manager.snapshot().agents.find(agent => agent.id === 'claude')?.modelCheck, null)
    assert.throws(() => manager.checkAgentModel('claude'), /执行路径/)
  } finally { await manager.close(); rmSync(f.home, { recursive: true, force: true }) }
})
