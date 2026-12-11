// Real CLI model metadata discovery only. No prompt or tool task is submitted.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { createDriver } from '../src/service/agents/factory.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const home = await mkdtemp(join(tmpdir(), 'kona-model-catalog-')), cwd = join(home, 'project'), piHome = join(home, 'pi'), zcodeHome = join(home, 'zcode'), results = []
await mkdir(cwd); await mkdir(piHome); await mkdir(zcodeHome)
await writeFile(join(piHome, 'models.json'), JSON.stringify({ providers: { 'kona-catalog': { baseUrl: 'http://127.0.0.1:1/v1', api: 'openai-completions', apiKey: 'SYNTHETIC_CATALOG_KEY_NOT_FOR_UI', models: [{ id: 'fixture', name: 'Catalog Fixture', reasoning: false, input: ['text'], contextWindow: 32000, maxTokens: 1024 }] } } }))
try {
  for (const [id, configured, env] of [
    ['claude', process.env.KONA_CLAUDE_BINARY || 'claude', {}],
    ['codex', process.env.KONA_CODEX_BINARY || 'codex', {}],
    ['antigravity', process.env.KONA_AGY_BINARY || 'agy', {}],
    ['dsh', process.env.KONA_DSH_BINARY || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh', { DSH_HOME: join(home, 'dsh') }],
    ['pi', process.env.KONA_PI_BINARY || resolve('.verification/runtimes/node_modules/.bin/pi'), { PI_CODING_AGENT_DIR: piHome, PI_OFFLINE: '1' }],
    ['zcode', process.env.KONA_ZCODE_BINARY || resolve('.verification/runtimes/node_modules/.bin/zcode'), { ZCODE_SESSION_DB_PATH: join(zcodeHome, 'sessions.sqlite'), ZCODE_CLI_SETTINGS_FILE: join(zcodeHome, 'setting.json') }],
  ]) {
    const command = await findExecutable(configured); assert(command, `${id} runtime is required`)
    const driver = createDriver(id, { command, cwd, nativeId: null, model: '', probe: true, env }, () => {})
    const timeout = setTimeout(() => driver.dispose(), 30000)
    let selected
    try {
      await driver.ready(); const models = await driver.models()
      assert(models.length > 0, `${id} should return a selectable model`)
      const fields = id === 'codex' ? ['id', 'name', 'reasoning'] : ['id', 'name']
      assert(models.every(model => model.id && model.name && Object.keys(model).every(key => fields.includes(key))))
      if (id === 'codex') assert(models.some(model => model.reasoning?.levels.includes(model.reasoning.defaultLevel)))
      assert.equal(new Set(models.map(model => model.id)).size, models.length)
      assert(!JSON.stringify(models).includes('SYNTHETIC_CATALOG_KEY'))
      if (id === 'pi') assert(models.some(model => model.id === 'kona-catalog/fixture'))
      if (id === 'zcode') selected = models[0].id
      results.push({ agent: id, count: models.length, passed: true, modelCalled: false, source: id === 'pi' ? 'real CLI with temporary provider configuration' : id === 'zcode' ? 'real runtime via community distribution; temporary session DB and settings' : 'real installed CLI metadata' })
    } finally { clearTimeout(timeout); driver.dispose(); await driver.process.closed }
    if (selected) {
      let nativeId = ''
      const selection = createDriver(id, { command, cwd, nativeId: null, model: selected, probe: true, env }, event => { if (event.type === 'native') nativeId = event.id })
      const deadline = setTimeout(() => selection.dispose(), 30000)
      try {
        await selection.ready()
        const current = (await selection.process.request('session/read', { sessionId: nativeId }, 'zcode')).settings.model.current
        assert.equal(`${current.providerId}/${current.modelId}`, selected)
        results.at(-1).selectionVerified = true
      } finally { clearTimeout(deadline); selection.dispose(); await selection.process.closed }
    }
  }
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/model-catalogs.json', JSON.stringify({ date: new Date().toISOString(), passed: true, results }, null, 2))
  console.log('PASS: all six CLI adapters expose scoped model choices, including Codex reasoning levels. No model prompts.')
} finally { await rm(home, { recursive: true, force: true }) }
