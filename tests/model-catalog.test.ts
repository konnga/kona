import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, copyFileSync, chmodSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acpModels, claudeModels, codexModels, modelCatalog, zcodeModels, zcodeModelSelection } from '../src/service/agents/model-catalog.ts'
import { createDriver } from '../src/service/agents/factory.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

test('model catalogs preserve opaque selection values, distinguish providers and reject ambiguous or excessive data', () => {
  const opaque = '["provider","model"]'
  assert.deepEqual(acpModels({ configOptions: [{ id: 'models', category: 'model', type: 'select', options: [{ group: 'provider', name: 'Provider', options: [{ value: opaque, name: 'Model' }] }] }] }), [{ id: opaque, name: 'Provider · Model' }])
  assert.deepEqual(acpModels({ models: { availableModels: [{ modelId: 'old', name: 'Old model' }] } }), [{ id: 'old', name: 'Old model' }])
  assert.throws(() => acpModels({}), /未提供/)
  assert.throws(() => modelCatalog([{ id: 'same', name: 'A' }, { id: 'same', name: 'B' }]), /不一致/)
  assert.throws(() => modelCatalog(Array.from({ length: 501 }, (_, id) => ({ id: String(id), name: 'Model' }))), /500/)
  assert.deepEqual(modelCatalog([{ id: 'model', name: 'Model', apiKey: 'must-not-leak' }]), [{ id: 'model', name: 'Model' }])
  assert.throws(() => zcodeModels({ model: { available: [{ ref: { providerId: 'ambiguous/provider', modelId: 'model' }, label: 'Model' }] } }), /不兼容/)

  // Default model markers across Claude, Codex and ACP catalogs
  assert.deepEqual(claudeModels([
    { value: 'default', displayName: 'Default (recommended)', description: 'Opus 4.6 · Most capable for complex work' },
    { value: 'sonnet', displayName: 'Sonnet', description: 'Sonnet 4.6 · Best for everyday tasks' },
  ]), [
    { id: 'default', name: 'Opus 4.6', isDefault: true },
    { id: 'sonnet', name: 'Sonnet 4.6' },
  ])
  assert.deepEqual(claudeModels([
    { value: 'default', displayName: 'Default (recommended)', description: 'Use the default model (currently gemini-4-neon-cc-format[1m])' },
  ]), [
    { id: 'default', name: 'gemini-4-neon-cc-format[1m]', isDefault: true },
  ])
  assert.deepEqual(claudeModels([
    { value: 'default', displayName: 'Use the default model (currently Opus 4.6 (1M context))', description: '' },
  ]), [
    { id: 'default', name: 'Opus 4.6 (1M context)', isDefault: true },
  ])
  assert.deepEqual(claudeModels([
    { value: 'default', displayName: 'Default (recommended)', description: 'Use the default model' },
  ]), [
    { id: 'default', name: '默认模型', isDefault: true },
  ])
  assert.deepEqual(codexModels([
    { model: 'gpt-5.3-codex', displayName: 'gpt-5.3-codex', hidden: false, isDefault: true },
    { model: 'gpt-5.2-codex', displayName: 'gpt-5.2-codex', hidden: false },
  ]), [
    { id: 'gpt-5.3-codex', name: 'gpt-5.3-codex', isDefault: true },
    { id: 'gpt-5.2-codex', name: 'gpt-5.2-codex' },
  ])
  assert.deepEqual(acpModels({
    configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'deepseek-reasoner', options: [
      { value: 'deepseek-chat', name: 'DeepSeek Chat' },
      { value: 'deepseek-reasoner', name: 'DeepSeek Reasoner' },
    ] }],
  }), [
    { id: 'deepseek-chat', name: 'DeepSeek Chat' },
    { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', isDefault: true },
  ])
})

test('Claude and ZCode expose native catalog metadata without account data or tasks and use nonpersistent discovery sessions', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-extra-models-'))
  try {
    for (const id of ['claude', 'zcode'] as const) {
      const command = join(home, id), log = join(home, `${id}.jsonl`)
      copyFileSync(`tests/fixtures/${id}-agent.mjs`, command); chmodSync(command, 0o755)
      const driver = createDriver(id, { command, cwd: home, nativeId: null, model: '', probe: true, env: { KONA_MODEL_FIXTURE_CALLS: log } }, () => {})
      try {
        await driver.ready(); const models = await driver.models()
        assert.deepEqual(models, id === 'claude' ? [{ id: 'claude-fixture', name: 'Claude Fixture' }] : [{ id: 'fixture/model/one', name: 'Fixture Provider · ZCode Fixture', isDefault: true }])
        assert(!JSON.stringify(models).includes('SYNTHETIC'))
        const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line))
        assert(!calls.some(call => call.frame.type === 'user' || call.frame.method === 'session/send'))
        if (id === 'claude') assert(calls[0].args.includes('--no-session-persistence'))
        else assert.equal(calls.find(call => call.frame.method === 'session/create').frame.params.persistence, 'deferred')
      } finally { driver.dispose(); await driver.process.closed }
    }
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('ZCode selects the advertised model with validated reasoning and confirms it before any prompt', async () => {
  const option = { ref: { providerId: 'p', modelId: 'm' }, reasoning: { levels: [{ value: 'high' }, { value: 'low' }], defaultLevel: 'high' } }
  assert.deepEqual(zcodeModelSelection({ model: { available: [option] } }, 'p/m'), { providerId: 'p', modelId: 'm', options: { reasoningLevel: 'high' } })
  assert.equal(zcodeModelSelection({ model: { available: [option], current: { providerId: 'p', modelId: 'm', options: { reasoningLevel: 'low' } } } }, 'p/m').options.reasoningLevel, 'low')
  assert.throws(() => zcodeModelSelection({ model: { available: [{ ...option, reasoning: { levels: [{ value: 'high' }] } }] } }, 'p/m'), /默认推理等级/)
  assert.throws(() => zcodeModelSelection({ model: { available: [{ ...option, disabledReason: 'no access' }] } }, 'p/m'), /可用/)
  const home = mkdtempSync(join(tmpdir(), 'kona-zcode-model-')), command = join(home, 'zcode'), log = join(home, 'calls.jsonl')
  copyFileSync('tests/fixtures/zcode-agent.mjs', command); chmodSync(command, 0o755)
  const driver = createDriver('zcode', { command, cwd: home, nativeId: null, model: 'fixture/model/one', probe: true, env: { KONA_MODEL_FIXTURE_CALLS: log } }, () => {})
  try {
    await driver.ready()
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line).frame)
    assert.equal(calls.find(frame => frame.method === 'session/create').params.model, undefined)
    assert.deepEqual(calls.find(frame => frame.method === 'session/setModel').params.model, { providerId: 'fixture', modelId: 'model/one', options: { reasoningLevel: 'high' } })
    assert(calls.some(frame => frame.method === 'session/read')); assert(!calls.some(frame => frame.method === 'session/send'))
  } finally { driver.dispose(); await driver.process.closed }
  const unconfirmed = createDriver('zcode', { command, cwd: home, nativeId: 'sess_fixture', model: 'fixture/model/one', env: { KONA_MODEL_FIXTURE_CALLS: log, KONA_ZCODE_IGNORE_MODEL: '1' } }, () => {})
  try {
    await assert.rejects(() => unconfirmed.ready(), /未确认模型与推理等级/)
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line).frame)
    assert(calls.some(frame => frame.method === 'session/resume'))
    assert(!calls.some(frame => frame.method === 'session/send'))
  } finally { unconfirmed.dispose(); await unconfirmed.process.closed; rmSync(home, { recursive: true, force: true }) }
})

test('model discovery uses the selected project, coalesces concurrent reads, keeps Kona sessions empty and rejects repeated pagination', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-models-test-')), cwd = join(home, 'project'), command = join(home, 'codex')
  mkdirSync(cwd); copyFileSync('tests/fixtures/codex-history-agent.mjs', command); chmodSync(command, 0o755)
  const path = join(cwd, '.native-history-fixture.json'), fixture = { threads: [], items: {}, models: [
    { id: 'catalog-a', model: 'route-a', displayName: 'A', hidden: false, defaultReasoningEffort: 'high',
      supportedReasoningEfforts: ['low', 'high', 'high', 'bad level'].map(reasoningEffort => ({ reasoningEffort, description: 'Not sent to the renderer' })) },
    { id: 'hidden', model: 'hidden', displayName: 'Hidden', hidden: true },
    { id: 'catalog-b', model: 'route-b', displayName: 'B', hidden: false },
  ], modelPageSize: 1 }
  writeFileSync(path, JSON.stringify(fixture))
  const store = new Store(join(home, 'kona')), manager = new Manager(store, () => {})
  try {
    await manager.configureAgent('codex', command); const project = await manager.addProject(cwd)
    const first = manager.agentModels(project.id, 'codex'), second = manager.agentModels(project.id, 'codex')
    assert.equal(first, second)
    await assert.rejects(() => manager.configureAgent('codex', command), /模型目录/)
    assert.deepEqual(await first, [{ id: 'route-a', name: 'A', reasoning: { levels: ['low', 'high'], defaultLevel: 'high' } }, { id: 'route-b', name: 'B' }])
    assert.equal(store.sessions().length, 0); assert.equal(manager.activeCount(), 0)
    const calls = readFileSync(join(cwd, '.native-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(calls.filter(call => call.method === 'initialize').length, 1)
    assert(calls.find(call => call.method === 'thread/start').params.ephemeral)
    assert(!calls.some(call => call.method === 'turn/start'))
    const workspace = join(home, 'worktree')
    mkdirSync(workspace)
    writeFileSync(join(workspace, '.native-history-fixture.json'), JSON.stringify({ ...fixture, models: [{ model: 'workspace-model', displayName: 'Workspace Model' }] }))
    const session = store.createSession(project.id, 'codex', '', { cwd: workspace, baseCommit: null, worktree: true })
    assert.deepEqual(await manager.sessionModels(session.id), [{ id: 'workspace-model', name: 'Workspace Model' }])
    assert.equal(store.sessionRuns(session.id).length, 0)
    writeFileSync(path, JSON.stringify({ ...fixture, repeatModelCursor: true }))
    await assert.rejects(() => manager.agentModels(project.id, 'codex'), /重复分页/)
    await assert.rejects(() => manager.agentModels(project.id, 'chatgpt'), /暂不支持/)
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('ACP sessions switch models in place via Manager, persist session model, and revert on rejected model', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-acp-session-model-')), cwd = join(home, 'project'), command = join(home, 'dsh')
  mkdirSync(cwd)
  copyFileSync('tests/fixtures/acp-runtime-agent.mjs', command); chmodSync(command, 0o755)
  const opened = {
    configOptions: [{
      id: 'model',
      category: 'model',
      type: 'select',
      currentValue: 'model-a',
      options: [
        { value: 'model-a', name: 'Model A' },
        { value: 'model-b', name: 'Model B' },
      ],
    }],
  }
  writeFileSync(join(cwd, '.acp-runtime-fixture.json'), JSON.stringify({ opened }))
  const store = new Store(join(home, 'kona')), manager = new Manager(store, () => {})
  async function waitIdle(sessionId: string) {
    for (let i = 0; i < 200; i++) {
      if (['idle', 'error'].includes(store.session(sessionId).state)) return store.session(sessionId)
      await new Promise(resolve => setTimeout(resolve, 15))
    }
    assert.fail('Session did not settle')
  }
  try {
    await manager.configureAgent('dsh', command)
    const project = await manager.addProject(cwd)
    const session = store.createSession(project.id, 'dsh', '', { cwd, baseCommit: null, worktree: false })

    // First turn advertises default model-a from ACP session/new.
    manager.send(session.id, 'first turn')
    const afterFirst = await waitIdle(session.id)
    assert.equal(afterFirst.state, 'idle')
    assert.equal(afterFirst.model, 'model-a')

    // Reading models while driver is live uses the live ACP driver without spawning another initialize.
    const models = await manager.sessionModels(session.id)
    assert.deepEqual(models, [{ id: 'model-a', name: 'Model A', isDefault: true }, { id: 'model-b', name: 'Model B' }])

    // Non-codex ACP sessions reject reasoning effort overrides.
    assert.throws(() => manager.send(session.id, 'bad effort', [], [], { model: 'model-b', effort: 'high' }), /思考强度/)

    // Second turn switches to model-b in place on the live driver and persists session.model.
    manager.send(session.id, 'second turn', [], [], { model: 'model-b', effort: null })
    const afterSecond = await waitIdle(session.id)
    assert.equal(afterSecond.state, 'idle')
    assert.equal(afterSecond.model, 'model-b')

    const calls = readFileSync(join(cwd, '.acp-runtime-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(calls.filter(frame => frame.method === 'initialize').length, 1)
    assert.deepEqual(calls.filter(frame => frame.method === 'session/set_config_option').map(frame => frame.params.value), ['model-b'])

    // Unadvertised model fails before prompt and restores previous persisted session.model.
    manager.send(session.id, 'invalid model turn', [], [], { model: 'missing-model', effort: null })
    const afterInvalid = await waitIdle(session.id)
    assert.equal(afterInvalid.state, 'error')
    assert.equal(afterInvalid.model, 'model-b')
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

