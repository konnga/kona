import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, copyFileSync, chmodSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AcpDriver, acpCurrentModel, acpModelChoice } from '@kona/service/agents/acp'
import type { DriverEvent } from '@kona/service/agents/driver'

async function setup(config: object, model = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-acp-runtime-')), command = join(cwd, 'agent')
  copyFileSync(new URL('../../../tests/fixtures/acp-runtime-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  writeFileSync(join(cwd, '.acp-runtime-fixture.json'), JSON.stringify(config))
  const events: DriverEvent[] = [], driver = new AcpDriver({ command, cwd, model, nativeId: null }, event => events.push(event))
  return { driver, events, flushed: () => existsSync(join(cwd, '.native-flushed')), calls: () => readFileSync(join(cwd, '.acp-runtime-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)), close: async () => { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) } }
}
async function until(predicate: () => boolean) { for (let i = 0; i < 100; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)) }; assert.fail('ACP fixture timed out') }
const options = { configOptions: [{ id: 'route', category: 'model', type: 'select', currentValue: 'old', options: [{ group: 'provider', name: 'Provider', options: [{ value: '["provider","model"]', name: 'Test Model' }] }] }] }

test('ACP chooses advertised config options or legacy model ids and requires an acknowledged selection', async () => {
  assert.deepEqual(acpModelChoice(options, 'Test Model'), { method: 'session/set_config_option', params: { configId: 'route', value: '["provider","model"]' } })
  assert.throws(() => acpModelChoice(options, 'unadvertised'), /未出现在/)
  assert.throws(() => acpModelChoice({ configOptions: [{ ...options.configOptions[0], options: [{ value: 'a', name: 'same' }, { value: 'b', name: 'same' }] }] }, 'same'), /不唯一/)
  let fixture = await setup({ opened: options }, 'Test Model')
  try { await fixture.driver.ready(); assert(fixture.calls().some(f => f.method === 'session/set_config_option' && f.params.value === '["provider","model"]')); assert(!fixture.calls().some(f => f.method === 'session/set_model')) } finally { await fixture.close() }
  fixture = await setup({ opened: { models: { availableModels: [{ modelId: 'legacy', name: 'Old Model' }] } } }, 'legacy')
  try { await fixture.driver.ready(); assert(fixture.calls().some(f => f.method === 'session/set_model' && f.params.modelId === 'legacy')) } finally { await fixture.close() }
  fixture = await setup({ opened: options, noConfirm: true }, 'Test Model')
  try { await assert.rejects(() => fixture.driver.ready(), /未确认/); assert(!fixture.calls().some(f => f.method === 'session/prompt')) } finally { await fixture.close() }
})

test('ACP preserves partial tool updates and refuses to mark token limits or unexpected endings as completion', async () => {
  let fixture = await setup({ scenario: 'tool' })
  try { await fixture.driver.ready(); await fixture.driver.prompt('test'); const tools = fixture.events.flatMap(e => e.type === 'item' && e.item.kind === 'tool' ? [e.item] : []); assert.equal(tools.at(-1)?.text, 'file contents'); assert.equal(tools.at(-1)?.state, 'done'); assert.equal(tools.at(-1)?.title, 'Read completed'); assert.equal(tools.at(-1)?.tool?.input, JSON.stringify({ path: 'a.txt' }, null, 2)); assert.equal(tools.at(-1)?.tool?.output, 'file contents'); assert.equal(tools[0]?.tool?.output, undefined) } finally { await fixture.close() }
  for (const stopReason of ['max_tokens', 'max_turn_requests', 'refusal', 'cancelled', 'new-status']) {
    fixture = await setup({ stopReason })
    try { await fixture.driver.ready(); await assert.rejects(() => fixture.driver.prompt('test')) } finally { await fixture.close() }
  }
})

test('ACP permissions bind to the active session and turn, deduplicate requests, and expire on withdrawal or stop', async () => {
  let fixture = await setup({ scenario: 'outside' })
  try { await fixture.driver.ready(); await fixture.driver.prompt('test'); assert(!fixture.events.some(e => e.type === 'item' && e.item.kind === 'approval')); assert.equal(fixture.calls().filter(f => f.result?.outcome?.outcome === 'cancelled').length, 2) } finally { await fixture.close() }
  for (const allowed of [true, false]) {
    fixture = await setup({ scenario: 'approve' })
    try {
      await fixture.driver.ready(); const run = fixture.driver.prompt('test')
      await until(() => fixture.events.some(e => e.type === 'item' && e.item.state === 'pending'))
      const pending = fixture.events.flatMap(e => e.type === 'item' && e.item.state === 'pending' ? [e.item] : [])
      assert.equal(pending.length, 1); fixture.driver.answer({ sessionId: 's', requestId: pending[0]!.requestId!, allowed }); await run
      assert(fixture.calls().some(f => f.id === 'perm' && f.result?.outcome?.optionId === (allowed ? 'yes' : 'no')))
    } finally { await fixture.close() }
  }
  fixture = await setup({ scenario: 'withdraw' })
  try {
    await fixture.driver.ready(); const run = fixture.driver.prompt('test'); await until(() => fixture.events.some(e => e.type === 'item' && e.item.state === 'expired'))
    const expired = fixture.events.flatMap(e => e.type === 'item' && e.item.state === 'expired' ? [e.item] : [])[0]!
    assert.throws(() => fixture.driver.answer({ sessionId: 's', requestId: expired.requestId!, allowed: true }), /过期/)
    await fixture.driver.stop(); await run
  } finally { await fixture.close() }
  fixture = await setup({ scenario: 'changed' })
  try { await fixture.driver.ready(); await assert.rejects(() => fixture.driver.prompt('test'), /参数已改变/); assert(fixture.events.some(e => e.type === 'item' && e.item.state === 'expired')) } finally { await fixture.close() }
  fixture = await setup({ scenario: 'approve' })
  try {
    await fixture.driver.ready(); const run = fixture.driver.prompt('test')
    await until(() => fixture.events.some(e => e.type === 'item' && e.item.state === 'pending'))
    const pending = fixture.events.flatMap(e => e.type === 'item' && e.item.state === 'pending' ? [e.item] : [])[0]!
    await fixture.driver.stop(); await run
    assert.throws(() => fixture.driver.answer({ sessionId: 's', requestId: pending.requestId!, allowed: true }), /过期/)
    assert(fixture.calls().some(f => f.id === 'perm' && f.result?.outcome?.outcome === 'cancelled'))
  } finally { await fixture.close() }
})

test('ACP disposal waits for advertised native session close to flush, is idempotent and bounds an unresponsive close', async () => {
  let fixture = await setup({ close: true })
  try {
    await fixture.driver.ready(); await fixture.driver.prompt('test')
    fixture.driver.dispose(); fixture.driver.dispose()
    await assert.rejects(() => fixture.driver.prompt('late prompt'), /正在关闭/)
    await fixture.driver.process.closed
    assert(fixture.flushed()); assert.equal(fixture.calls().filter(f => f.method === 'session/close').length, 1)
    assert.equal(fixture.calls().filter(f => f.method === 'session/prompt').length, 1)
  } finally { await fixture.close() }
  fixture = await setup({ close: 'never' })
  try {
    await fixture.driver.ready(); const start = Date.now(); fixture.driver.dispose(); await fixture.driver.process.closed
    assert(!fixture.flushed()); assert(Date.now() - start < 6000); assert.equal(fixture.driver.process.alive, false)
  } finally { await fixture.close() }
})

test('ACP message identity separates progress and answer while appending chunks of one message', async () => {
  const fixture = await setup({ scenario: 'message-boundaries' })
  try {
    await fixture.driver.ready(); await fixture.driver.prompt('test')
    const messages = new Map(fixture.events.flatMap(event => event.type === 'item' && event.item.kind === 'assistant' ? [[event.item.key, event.item.text] as const] : []))
    assert.deepEqual([...messages.values()], ['Progress', 'Final answer'])
  } finally { await fixture.close() }
})

test('ACP exposes advertised current model and switches models in place across turns', async () => {
  const multiConfig = {
    configOptions: [{
      id: 'route',
      category: 'model',
      type: 'select',
      currentValue: 'model-a',
      options: [
        { value: 'model-a', name: 'Model A' },
        { value: 'model-b', name: 'Model B' },
      ],
    }],
  }
  assert.equal(acpCurrentModel(multiConfig), 'model-a')
  assert.equal(acpCurrentModel({ models: { currentModelId: 'legacy-a', availableModels: [{ modelId: 'legacy-a', name: 'Legacy A' }] } }), 'legacy-a')
  assert.equal(acpCurrentModel({}), '')

  let fixture = await setup({ opened: multiConfig })
  try {
    await fixture.driver.ready()
    assert.equal(fixture.driver.matchesModel('model-a'), true)
    assert(fixture.events.some(event => event.type === 'model' && event.model === 'model-a'))
    await fixture.driver.setModel('model-b')
    assert.equal(fixture.driver.matchesModel('model-b'), true)
    // Minimal confirmation replies without option lists must not break subsequent switches.
    await fixture.driver.setModel('Model A')
    assert.equal(fixture.driver.matchesModel('model-a'), true)
    assert.equal(fixture.driver.matchesModel('Model A'), true)
    const setCalls = fixture.calls().filter(frame => frame.method === 'session/set_config_option')
    assert.deepEqual(setCalls.map(frame => frame.params.value), ['model-b', 'model-a'])
  } finally { await fixture.close() }

  fixture = await setup({ opened: { models: { currentModelId: 'legacy-a', availableModels: [{ modelId: 'legacy-a', name: 'Legacy A' }, { modelId: 'legacy-b', name: 'Legacy B' }] } } })
  try {
    await fixture.driver.ready()
    assert.equal(fixture.driver.matchesModel('legacy-a'), true)
    await fixture.driver.setModel('legacy-b')
    assert.equal(fixture.driver.matchesModel('legacy-b'), true)
    assert(fixture.calls().some(frame => frame.method === 'session/set_model' && frame.params.modelId === 'legacy-b'))
  } finally { await fixture.close() }
})

test('ACP exposes thought_level and context_window config options and updates them via session/set_config_option', async () => {
  const workbuddyStyle = {
    models: {
      currentModelId: 'hy4flash-free',
      availableModels: [
        { modelId: 'hy4flash-free', name: 'Hy4 flash', _meta: { credits: 'x0.00', effortOptions: [{ value: 'high', name: 'High' }] } },
        { modelId: 'glm-5.4', name: 'GLM-5.4', _meta: { credits: 'x0.69', effortOptions: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }, { value: 'max', name: 'Max' }] } },
      ],
    },
    configOptions: [
      {
        id: 'model', category: 'model', type: 'select', currentValue: 'hy4flash-free',
        options: [
          { value: 'hy4flash-free', name: 'Hy4 flash' },
          { value: 'glm-5.4', name: 'GLM-5.4' },
        ],
      },
      {
        id: 'thought_level', category: 'thought_level', type: 'select', currentValue: 'high',
        options: [
          { value: 'low', name: 'Low' },
          { value: 'high', name: 'High' },
          { value: 'max', name: 'Max' },
        ],
      },
      {
        id: 'context_window', category: 'context_window', type: 'select', currentValue: '300000',
        options: [
          { value: '300000', name: '300K' },
          { value: '600000', name: '600K' },
          { value: '960000', name: '960K' },
        ],
      },
    ],
  }
  const fixture = await setup({ opened: workbuddyStyle })
  try {
    await fixture.driver.ready()
    const models = await fixture.driver.models()
    const current = models.find(m => m.id === 'hy4flash-free')!
    assert.equal(current.credits, 'x0.00')
    assert.deepEqual(current.reasoning, { levels: ['low', 'high', 'max'], defaultLevel: 'high' })
    assert.deepEqual(current.contextWindow, {
      options: [{ value: '300000', label: '300K' }, { value: '600000', label: '600K' }, { value: '960000', label: '960K' }],
      defaultValue: '300000',
    })
    const glm = models.find(m => m.id === 'glm-5.4')!
    assert.equal(glm.credits, 'x0.69')
    assert.deepEqual(glm.reasoning, { levels: ['low', 'high', 'max'], defaultLevel: 'high' })

    await fixture.driver.setConfigOption('thought_level', 'max')
    await fixture.driver.setConfigOption('context_window', '600000')
    assert.equal(fixture.driver.matchesConfigOption('thought_level', 'max'), true)
    assert.equal(fixture.driver.matchesConfigOption('context_window', '600000'), true)
    const setCalls = fixture.calls().filter(frame => frame.method === 'session/set_config_option')
    assert.deepEqual(setCalls.map(frame => [frame.params.configId, frame.params.value]), [
      ['thought_level', 'max'],
      ['context_window', '600000'],
    ])
  } finally { await fixture.close() }
})

test('ACP emits normalized titles from session_info_update and ignores empty or generic placeholders', async () => {
  const fixture = await setup({})
  try {
    await fixture.driver.ready()
    const sendUpdate = (title: unknown) => (fixture.driver as unknown as { sessionId: string; frame: (f: unknown) => void }).frame({
      method: 'session/update',
      params: { sessionId: (fixture.driver as unknown as { sessionId: string }).sessionId, update: { sessionUpdate: 'session_info_update', title } },
    })
    sendUpdate('')
    sendUpdate('   ')
    sendUpdate('未命名会话')
    sendUpdate('Untitled session')
    sendUpdate('  Acknowledge   Request\nOnly  ')
    const titles = fixture.events.flatMap(e => e.type === 'title' ? [e.title] : [])
    assert.deepEqual(titles, ['Acknowledge Request Only'])
  } finally { await fixture.close() }
})

