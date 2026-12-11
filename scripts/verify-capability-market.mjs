import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { after, test } from 'node:test'

const sandbox = await realpath(await mkdtemp(join(tmpdir(), 'kona-capability-market-')))
process.env.HOME = join(sandbox, 'home')
process.env.CODEX_HOME = join(process.env.HOME, '.codex')
await mkdir(process.env.CODEX_HOME, { recursive: true })
const project = join(sandbox, 'project'),
  data = join(sandbox, 'data')
await mkdir(project, { recursive: true })
await mkdir(data, { recursive: true })
const { searchSkillMarket, searchMcpMarket, fetchMcpMarketCandidates } =
  await import('../src/service/capability-market.ts')
const { AgentCapabilities } = await import('../src/service/agent-capabilities.ts')
const { CapabilityManagement } = await import('../src/service/capability-management.ts')
const { codecFor } = await import('../src/service/capability-patch.ts')
const capabilities = new AgentCapabilities(data),
  management = new CapabilityManagement(data, capabilities)
const session = { id: randomUUID(), agentId: 'codex', cwd: project, archived: false }
after(async () => {
  await management.close()
  await capabilities.close()
  await rm(sandbox, { recursive: true, force: true })
})

async function verifySkillInstall(item) {
  const { bundle } = await capabilities.inspectMarketSkill(item)
  assert.ok(bundle, 'the isolated worker returned the selected Skill')
  assert.match(bundle.text, /^---|[\s\S]+/)
  assert.ok(bundle.files.length <= 128)
  const report = await capabilities.inspect(session, false)
  const target = report.targets.find(
    (candidate) => candidate.kind === 'skill' && candidate.scope === 'project',
  )
  assert.ok(target, 'temporary project exposes a writable Skill target')
  const mutation = {
    kind: 'skill',
    action: 'create',
    targetId: target.id,
    itemId: null,
    name: bundle.name,
    text: bundle.text,
    files: bundle.files,
  }
  const plan = await management.prepare(session, randomUUID(), report.revision, mutation)
  const skillPath = join(target.path, bundle.name)
  await assert.rejects(stat(skillPath), { code: 'ENOENT' })
  const applied = await management.apply(session, management.take(session, plan.id))
  assert.equal(applied.status, 'applied')
  assert.equal(await readFile(join(skillPath, 'SKILL.md'), 'utf8'), bundle.text)
  for (const file of bundle.files)
    assert.deepEqual(await readFile(join(skillPath, file.path)), Buffer.from(file.data, 'base64'))
  const records = await management.recoveries(session)
  const recovery = records.find((record) => record.id === applied.recoveryId)
  assert.ok(recovery, 'applied market import receives a persistent recovery receipt')
  const restorePlan = await management.prepareRecovery(session, randomUUID(), recovery.id)
  const restored = await management.apply(session, management.take(session, restorePlan.id))
  assert.equal(restored.status, 'restored')
  await assert.rejects(stat(skillPath), { code: 'ENOENT' })
}

test('skills.sh: discover, inspect, install with resources and restore', async () => {
  const results = await searchSkillMarket('skills-sh', 'git', 1)
  assert.ok(results.items.length > 0, 'real skills.sh search returns results')
  await verifySkillInstall(results.items[0])
})

test('SkillHub: select a published Skill, download from its storage, install and undo', async () => {
  const results = await searchSkillMarket('skillhub', 'dev-expert', 1)
  const item = results.items.find(row => row.namespace === 'user_814dbe54' && row.slug === 'dev-expert')
  assert.ok(item, 'the selected SkillHub package is present in the live catalog')
  await verifySkillInstall(item)
})

test('ModelScope: import the filesystem MCP template, verify its native arguments and undo', async () => {
  const search = await searchMcpMarket('filesystem', 1)
  const server = search.items.find((row) => row.id === '@modelcontextprotocol/filesystem')
  assert.ok(server, 'the filesystem MCP appears in the live catalog')
  const candidate = (await fetchMcpMarketCandidates(server)).find((c) => c.input.transport === 'stdio')
  assert.ok(candidate, 'the catalog supplies a stdio template')
  const report = await capabilities.inspect(session, false)
  const mcp = report.targets.find((t) => t.kind === 'mcp' && t.scope === 'project')
  assert.ok(mcp)
  const add = await management.prepare(session, randomUUID(), report.revision, {
    kind: 'mcp',
    action: 'create',
    targetId: mcp.id,
    itemId: null,
    definition: candidate.input,
  })
  await assert.rejects(stat(mcp.path), { code: 'ENOENT' })
  const saved = await management.apply(session, management.take(session, add.id))
  assert.equal(saved.status, 'applied')
  const servers = codecFor(mcp).readServers(await readFile(mcp.path, 'utf8'), mcp.nodePath)
  assert.equal(servers[candidate.input.name].command, candidate.input.command)
  assert.deepEqual(servers[candidate.input.name].args ?? [], candidate.input.args)
  const undo = await management.prepareRecovery(session, randomUUID(), saved.recoveryId)
  assert.equal((await management.apply(session, management.take(session, undo.id))).status, 'restored')
  await assert.rejects(stat(mcp.path), { code: 'ENOENT' })
})
