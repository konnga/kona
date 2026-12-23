import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'
import { chmodSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { ZcodeFrames } from '@kona/service/agents/zcode-frames'
import { ZcodeDriver, zcodeFrameUsage, zcodeLaunchSpec } from '@kona/service/agents/zcode'
import { zcodeSessionMetrics } from '@kona/service/agents/zcode-history'
import { zcodeModels, zcodeModelSelection } from '@kona/service/agents/model-catalog'
import type { DriverItem } from '@kona/service/agents/driver'

test('ZCode fragments require consistent metadata, valid CRC and bounded counts', () => {
  const value = { topic: 'conversation/test', payload: { text: '中文分片内容' } }, bytes = Buffer.from(JSON.stringify(value))
  const checksum = { algorithm: 'crc32', value: crc32(bytes).toString(16).padStart(8, '0') }
  const part = (index: number) => ({ kind: 'fragment', topic: value.topic, logicalFrameId: 'frame', fragmentCount: 2, fragmentIndex: index, checksum, dataBase64: (index ? bytes.subarray(9) : bytes.subarray(0, 9)).toString('base64') })
  const assembler = new ZcodeFrames()
  assert.equal(assembler.take(part(1)), null)
  assert.equal(assembler.take(part(1)), null)
  assert.deepEqual(assembler.take(part(0)), value)
  const invalid = new ZcodeFrames()
  invalid.take(part(0))
  assert.throws(() => invalid.take({ ...part(1), checksum: { ...checksum, value: '00000000' } }), /不一致/)
  assert.throws(() => new ZcodeFrames().take({ ...part(0), fragmentCount: 20000 }), /编号无效/)
  assert.throws(() => new ZcodeFrames().take({ ...part(0), dataBase64: '!!!!' }), /编码无效/)
  const corrupt = new ZcodeFrames()
  corrupt.take({ ...part(0), checksum: { ...checksum, value: '00000000' } })
  assert.throws(() => corrupt.take({ ...part(1), checksum: { ...checksum, value: '00000000' } }), /校验失败/)
})

test('ZCode refuses a different resumed session before sending work', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-zcode-identity-')), command = join(cwd, 'fixture')
  copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/zcode-agent.mjs', import.meta.url)), command); chmodSync(command, 0o755)
  const driver = new ZcodeDriver({ command, cwd, nativeId: 'expected-original', model: '' }, () => {})
  try { await assert.rejects(() => driver.ready(), /不同的原生会话/) }
  finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})

test('ZCode restores without replay, correlates approvals and preserves terminal provider error', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-zcode-test-')), command = join(cwd, 'zcode-fixture')
  copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/zcode-agent.mjs', import.meta.url)), command); chmodSync(command, 0o755)
  const items: DriverItem[] = []
  let driver: ZcodeDriver
  driver = new ZcodeDriver({ command, cwd, nativeId: 'sess_fixture', model: '' }, event => {
    if (event.type === 'item') { items.push(event.item); if (event.item.kind === 'approval' && event.item.state === 'pending') driver.answer({ sessionId: 'test', requestId: event.item.requestId!, allowed: false }) }
  })
  try {
    await driver.ready()
    assert.equal(items.length, 0)
    await driver.prompt('hello')
    assert.equal(items.filter(item => item.kind === 'assistant').at(-1)?.text, '已确认')
    assert(items.some(item => item.state === 'denied'))
    assert(!items.some(item => item.text.includes('旧历史')))
    await assert.rejects(() => driver.prompt('fail'), /fixture provider balance exhausted/)
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})

test('ZCode waits for current terminal control, preserves final output, ignores old send responses and distinguishes interrupted runs', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-zcode-lifecycle-')), command = join(cwd, 'fixture'), items: DriverItem[] = []
  copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/zcode-agent.mjs', import.meta.url)), command); chmodSync(command, 0o755)
  const driver = new ZcodeDriver({ command, cwd, nativeId: null, model: '' }, event => { if (event.type === 'item') items.push(event.item) })
  try {
    await driver.ready()
    let settled = false
    const first = driver.prompt('split-end').then(() => { settled = true })
    await assert.rejects(() => driver.prompt('must-not-send'), /另一条/)
    await new Promise(resolve => setTimeout(resolve, 60)); assert.equal(settled, false)
    await first; assert(items.some(item => item.text === 'final output before terminal control'))
    await driver.prompt('late-ack'); items.length = 0
    await driver.prompt('split-end'); assert(items.some(item => item.text === 'final output before terminal control'))
    await assert.rejects(() => driver.prompt('external-stop'), /中断/)
    const stopped = driver.prompt('pending-approval')
    for (let i = 0; i < 100 && !items.some(item => item.state === 'pending'); i++) await new Promise(resolve => setTimeout(resolve, 10))
    const request = items.find(item => item.state === 'pending'); assert(request)
    await driver.stop(); await stopped
    assert(items.some(item => item.state === 'expired'))
    assert.throws(() => driver.answer({ sessionId: 's', requestId: request.requestId!, allowed: true }), /过期/)
    await assert.rejects(() => driver.prompt('unknown-state'), /未知的轮次状态/)
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})

test('ZCode parses live frame usage, cold session metrics, multi-level reasoning models, and personal provider env', () => {
  const frameUsage = zcodeFrameUsage({
    contextWindow: { usedTokens: 120000, maxTokens: 500000 },
    cumulative: { inputTokens: 300000, outputTokens: 12000, cacheReadTokens: 250000, cacheWriteTokens: 0 },
  })
  assert.deepEqual(frameUsage, {
    tokens: { input: 300000, output: 12000, total: 312000, cacheRead: 250000, cacheWrite: 0 },
    scope: 'session',
    context: { used: 120000, limit: 500000, basis: 'agent' },
  })

  const cold = zcodeSessionMetrics([
    { info: { role: 'user' } },
    {
      info: {
        role: 'assistant',
        model: { providerId: 'account:bigmodel-start-plan', modelId: 'GLM-5.4' },
        time: { created: 1000, completed: 2000 },
        tokens: { total: 102000, input: 100000, output: 2000, reasoning: 0, cache: { read: 90000, write: 0 } },
      },
    },
    {
      info: {
        role: 'assistant',
        model: { providerId: 'account:bigmodel-start-plan', modelId: 'GLM-5.4' },
        time: { created: 3000, completed: 4000 },
        tokens: { total: 214034, input: 210572, output: 3462, reasoning: 0, cache: { read: 201728, write: 0 } },
      },
    },
  ], modelId => modelId === 'GLM-5.4' ? 500000 : null)
  assert.deepEqual(cold, {
    usage: {
      tokens: { input: 310572, output: 5462, total: 316034, cacheRead: 291728, cacheWrite: 0 },
      scope: 'session',
      context: { used: 210572, limit: 500000, basis: 'last-input' },
    },
    observedAt: 4000,
  })

  assert.throws(() => zcodeModels({ model: { available: [] } }), /未返回可用模型/)
  const catalog = zcodeModels({
    model: {
      current: { providerId: 'p', modelId: 'm' },
      available: [{
        ref: { providerId: 'p', modelId: 'm' },
        label: 'GLM-5.4',
        providerLabel: 'BigModel',
        reasoning: { levels: [{ value: 'low' }, { value: 'high' }], defaultLevel: 'high' },
      }],
    },
  })
  assert.deepEqual(catalog, [{
    id: 'p/m',
    name: 'BigModel · GLM-5.4',
    isDefault: true,
    reasoning: { levels: ['low', 'high'], defaultLevel: 'high' },
  }])
  assert.deepEqual(
    zcodeModelSelection({ model: { available: [{ ref: { providerId: 'p', modelId: 'm' }, reasoning: { levels: [{ value: 'low' }, { value: 'high' }], defaultLevel: 'high' } }] } }, 'p/m', 'low'),
    { providerId: 'p', modelId: 'm', options: { reasoningLevel: 'low' } },
  )

  const spec = zcodeLaunchSpec('/tmp/zcode.cjs', ['app-server', '--stdio'], {
    ZCODE_BUILTIN_PROVIDER_CONFIG_FILE: '/tmp/zcode-builtin.json',
    ZCODE_DATA_BASE_DIR: '/tmp/zcode-home',
  })
  assert.equal(spec.env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE, join('/tmp/zcode-home', '.zcode', 'v2', 'provider_config.json'))
})
