import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { JsonProcess } from '../src/service/agents/json-process.ts'
import { AcpDriver, acpModelChoice } from '../src/service/agents/acp.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const root = fileURLToPath(new URL('..', import.meta.url)), folder = await mkdtemp(join(tmpdir(), 'kona-acp-model-')), results = []
try {
  for (const [id, configured] of [['dsh', process.env.KONA_DSH_BINARY || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'], ['antigravity', process.env.KONA_AGY_BINARY || 'agy']]) {
    const command = await findExecutable(configured); assert(command, `${id} executable is required`)
    const cwd = join(folder, id); await mkdir(cwd)
    const env = id === 'dsh' ? { DSH_HOME: join(folder, 'native-dsh') } : {}
    const protocol = new JsonProcess(command, ['acp'], cwd, env); protocol.on('fault', () => protocol.kill())
    let opened, initialize, driver
    try {
      initialize = await protocol.request('initialize', { protocolVersion: 1, clientInfo: { name: 'kona-verification', version: '0.1.0' }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } })
      opened = await protocol.request('session/new', { cwd, mcpServers: [] })
      const option = opened.configOptions?.find(option => option.category === 'model' || option.id === 'model')
      const selected = option?.currentValue ?? opened.models?.currentModelId
      assert.equal(typeof selected, 'string', `${id} did not advertise a model`)
      const choice = acpModelChoice(opened, selected)
      if (initialize.agentCapabilities?.sessionCapabilities?.close) await protocol.request('session/close', { sessionId: opened.sessionId })
      protocol.kill(); await protocol.closed
      let restored = ''
      driver = new AcpDriver({ command, cwd, nativeId: opened.sessionId, model: selected, env }, event => { if (event.type === 'native') restored = event.id })
      await driver.ready(); assert.equal(restored, opened.sessionId)
      results.push({ agent: id, version: initialize.agentInfo?.version ?? null, model: selected, method: choice.method, resumed: true, selected: true, modelCalled: false })
    } finally { protocol.kill(); await protocol.closed; driver?.dispose(); if (driver) await driver.process.closed }
  }
  await mkdir(join(root, '.verification'), { recursive: true })
  await writeFile(join(root, '.verification/acp-model-selection.json'), JSON.stringify({ date: new Date().toISOString(), passed: true, environment: 'real installed DSH and Antigravity ACP processes; no model prompts; test-created sessions only', results }, null, 2))
  console.log('PASS: real DSH and Antigravity advertise model choices, accept the appropriate selection method and preserve native session identity. No model called.')
} finally { await rm(folder, { recursive: true, force: true }) }
