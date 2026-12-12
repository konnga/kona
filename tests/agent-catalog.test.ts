import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, chmod, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACP_ALIGNED_AGENTS, AGENT_IDS } from '../src/shared/protocol.ts'
import { MODEL_CATALOG_AGENTS } from '../src/shared/agent-models.ts'
import { INSTALLABLE_AGENTS } from '../src/shared/agent-install.ts'
import { NATIVE_HISTORY_AGENTS } from '../src/shared/native-history.ts'
import { acpArgs, agentId, catalog } from '../src/service/agents/catalog.ts'
import { createDriver } from '../src/service/agents/factory.ts'
import { AcpHistory } from '../src/service/agents/acp-history.ts'
import { capabilityPolicy } from '../src/service/capability-scan.ts'
import { AgentInstaller } from '../src/service/agent-installer.ts'
import { agentCapabilitySummary } from '../src/shared/platform-governance.ts'
import { agentBrand, agentInitials } from '../src/renderer/src/brand-identity.ts'

test('agent catalog covers all AGENT_IDS and aligns all 18 Antumi/Orca ACP platforms', () => {
  assert.equal(new Set(catalog.map(a => a.id)).size, catalog.length)
  assert.deepEqual(new Set(catalog.map(a => a.id)), new Set(AGENT_IDS))

  for (const id of ACP_ALIGNED_AGENTS) {
    assert.equal(agentId(id), id)
    const entry = catalog.find(a => a.id === id)
    assert(entry, `catalog missing ${id}`)
    assert.equal(entry.supported, true)
    assert.equal(entry.transport, 'acp')
    assert(entry.commands.length >= 1, `${id} needs at least one CLI command`)
    assert(MODEL_CATALOG_AGENTS.includes(id), `${id} should be in MODEL_CATALOG_AGENTS`)
  }

  assert.deepEqual(acpArgs('cursor'), ['acp'])
  assert.deepEqual(acpArgs('opencode'), ['acp'])
  assert.deepEqual(acpArgs('gemini'), ['--acp'])
  assert.deepEqual(acpArgs('kimi'), ['acp'])
  assert.deepEqual(acpArgs('codebuddy'), ['--acp'])
  assert.deepEqual(acpArgs('trae'), ['acp', 'serve'])
  assert.deepEqual(acpArgs('qoder'), ['--acp'])
  assert.deepEqual(acpArgs('qoder-cn'), ['--acp'])
  assert.deepEqual(acpArgs('kiro'), ['acp', '--agent-engine=v3'])
  assert.deepEqual(acpArgs('omp'), ['acp'])
  assert.deepEqual(acpArgs('hermes'), ['acp'])
  assert.deepEqual(acpArgs('mcode'), ['acp'])
  assert.deepEqual(acpArgs('qwen-code'), ['--acp'])
  assert.deepEqual(acpArgs('copilot'), ['--acp'])
  assert.deepEqual(acpArgs('goose'), ['acp'])
  assert.deepEqual(acpArgs('kilo'), ['acp'])
  assert.deepEqual(acpArgs('cline'), ['--acp'])
  assert.deepEqual(acpArgs('auggie'), ['--acp'])
})

test('brand identity and capability policies cover aligned ACP platforms', () => {
  const branded = [
    'cursor', 'opencode', 'gemini', 'kimi', 'codebuddy', 'trae', 'qoder', 'qoder-cn',
    'kiro', 'hermes', 'mcode', 'qwen-code', 'copilot', 'goose', 'kilo', 'cline',
  ] as const
  for (const id of branded) assert(agentBrand(id), `expected LobeHub brand for ${id}`)
  assert.equal(agentBrand('omp'), undefined)
  assert.equal(agentInitials('omp'), 'OP')
  assert.equal(agentBrand('auggie'), undefined)

  for (const id of ['cursor', 'opencode', 'gemini', 'kimi', 'codebuddy', 'trae', 'omp', 'qwen-code', 'copilot'] as const) {
    assert.equal(capabilityPolicy(id).skills, 'native')
    assert.equal(capabilityPolicy(id).mcp, 'unknown')
    const summary = agentCapabilitySummary({ id, name: id, command: null, version: null, installed: false, supported: true, detail: '', probe: null, transport: 'acp' })
    assert.equal(summary.modelCatalog, true)
    assert.equal(summary.mcpSupport, true)
  }
  assert.equal(capabilityPolicy('kiro').skills, 'unknown')
  const qwenSummary = agentCapabilitySummary({ id: 'qwen-code', name: 'Qwen Code', command: null, version: null, installed: false, supported: true, detail: '', probe: null, transport: 'acp' })
  assert.equal(qwenSummary.nativeHistory, true)
})

test('createDriver and AcpHistory forward per-agent ACP args and tag native agentId', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kona-acp-catalog-'))
  const script = join(dir, 'fake-acp.mjs')
  await writeFile(script, `#!/usr/bin/env node
import { createInterface } from 'node:readline'
const args = process.argv.slice(2)
const send = frame => process.stdout.write(JSON.stringify(frame) + '\\n')
for await (const line of createInterface({ input: process.stdin })) {
  const req = JSON.parse(line)
  if (req.method === 'initialize') {
    send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { list: {}, resume: {}, close: {} } } } })
  } else if (req.method === 'session/new') {
    send({ jsonrpc: '2.0', id: req.id, result: { sessionId: 'sess:' + args.join(' '), models: { availableModels: [{ modelId: 'default-model', name: 'Default Model' }] } } })
  } else if (req.method === 'session/list') {
    send({ jsonrpc: '2.0', id: req.id, result: { sessions: [{ sessionId: 'hist:' + args.join(' '), cwd: req.params.cwd, title: 'Sample Session', updatedAt: '2026-12-12T00:00:00.000Z' }] } })
  } else if (req.method === 'session/close') {
    send({ jsonrpc: '2.0', id: req.id, result: {} })
  }
}
`)
  await chmod(script, 0o755)
  try {
    for (const [id, expected] of [
      ['gemini', '--acp'],
      ['trae', 'acp serve'],
      ['kiro', 'acp --agent-engine=v3'],
      ['cursor', 'acp'],
      ['qwen-code', '--acp'],
    ] as const) {
      const events: unknown[] = []
      const driver = createDriver(id, { command: script, cwd: dir, env: {}, model: '' }, event => events.push(event))
      try {
        await driver.ready()
        const models = await driver.models()
        assert.deepEqual(models, [{ id: 'default-model', name: 'Default Model' }])
        assert.deepEqual(events, [{ type: 'native', id: `sess:${expected}` }])
      } finally {
        driver.dispose()
      }
    }

    assert(NATIVE_HISTORY_AGENTS.includes('qwen-code'))
    const history = new AcpHistory(script, dir, {}, { agentId: 'qwen-code', args: acpArgs('qwen-code') })
    try {
      const page = await history.list()
      assert.equal(page.threads.length, 1)
      assert.equal(page.threads[0]!.agentId, 'qwen-code')
      assert.equal(page.threads[0]!.id, 'hist:--acp')
    } finally {
      await history.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('AgentInstaller prepares plans for verified npm-installable ACP agents', async () => {
  const home = await mkdtemp(join(tmpdir(), 'kona-installer-catalog-'))
  try {
    const installer = new AgentInstaller(home, async () => {}, () => {}, {
      async metadata(packageName) {
        return { name: packageName, version: '1.2.3', dist: { integrity: 'sha512-abc' } }
      },
    })
    for (const [id, expectedPkg] of [
      ['gemini', '@google/gemini-cli'],
      ['codebuddy', '@tencent-ai/codebuddy-code'],
      ['qwen-code', '@qwen-code/qwen-code'],
      ['copilot', '@github/copilot'],
      ['auggie', '@augmentcode/auggie'],
    ] as const) {
      assert(INSTALLABLE_AGENTS.includes(id))
      const plan = await installer.prepare(id)
      assert.equal(plan.packageName, expectedPkg)
      assert.equal(plan.version, '1.2.3')
    }
    await installer.close()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
