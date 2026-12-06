import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { JsonProcess } from '../src/service/agents/json-process.ts'
import { DshHistory } from '../src/service/agents/dsh-history.ts'
import { AcpDriver } from '../src/service/agents/acp.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const command = process.env.KONA_DSH_BINARY || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const folder = await mkdtemp(join(tmpdir(), 'kona-dsh-native-')), project = join(folder, 'project'), nativeHome = join(folder, 'native')
const env = { DSH_HOME: nativeHome }, patch = join(folder, 'seed.yml')
let seed, reader, driver, manager, store
async function sessionHashes() {
  const hashes = {}
  async function walk(directory) { for (const entry of await readdir(directory, { withFileTypes: true })) { const path = join(directory, entry.name); if (entry.isDirectory()) await walk(path); else if (entry.isFile()) hashes[path] = createHash('sha256').update(await readFile(path)).digest('hex') } }
  await walk(join(nativeHome, 'sessions')); return hashes
}
try {
  await mkdir(join(project, 'foreign'), { recursive: true })
  await writeFile(patch, JSON.stringify([{ id: 'acp', disabled: true }, { insert: [{ id: 'seed', name: join(root, 'tests/fixtures/dsh-seed-plugin.mjs') }] }]))
  seed = new JsonProcess(command, ['--profile', 'acp', '--patch', patch], project, env); seed.on('fault', () => seed.kill())
  const seeded = await seed.request('seed'); assert.equal(seeded.seeded, 4); assert(seeded.location.path.startsWith(nativeHome + '/')); seed.kill(); await seed.closed
  const before = await sessionHashes()
  reader = new DshHistory(command, project, env)
  const list = await reader.list(); assert.deepEqual(list.threads.map(t => t.id).sort(), ['kona-dsh-interrupted', 'kona-dsh-native'])
  assert.equal((await reader.list(undefined, 'DeepSeek')).threads[0]?.id, 'kona-dsh-native')
  const last = await reader.read('kona-dsh-native'); assert.equal(last.items.length, 50); assert(last.nextCursor)
  const first = await reader.read('kona-dsh-native', last.nextCursor); assert.equal(first.items.length, 15); assert.equal(first.items[0].text, '合成原生记录 0'); assert.equal(last.items.at(-1).text, '合成原生记录 64')
  for (const id of ['kona-dsh-foreign', 'kona-dsh-child', 'missing']) await assert.rejects(() => reader.read(id), /不存在|所选目录/)
  const interrupted = await reader.read('kona-dsh-interrupted'); assert(interrupted.items.some(item => item.kind === 'notice'))
  await reader.close(); reader = null
  assert.deepEqual(await sessionHashes(), before)

  // An actual ACP restore verifies the native id can be resumed. No prompt is
  // sent; this is not a live model or conversation-quality acceptance test.
  let nativeId = ''
  driver = new AcpDriver({ command, cwd: project, nativeId: 'kona-dsh-native', model: '', env }, event => { if (event.type === 'native') nativeId = event.id })
  await driver.ready(); assert.equal(nativeId, 'kona-dsh-native'); driver.dispose(); await driver.process.closed; driver = null
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'", wrapper = join(folder, 'dsh-wrapper')
  await writeFile(wrapper, '#!/bin/sh\nexport DSH_HOME=' + quote(nativeHome) + '\nexec ' + quote(command) + ' "$@"\n'); await chmod(wrapper, 0o755)
  store = new Store(join(folder, 'kona')); manager = new Manager(store, () => {})
  await manager.configureAgent('dsh', wrapper); const p = await manager.addProject(project)
  const linked = await manager.linkNativeSession({ projectId: p.id, agentId: 'dsh', nativeId })
  assert.equal(linked.historyMode, 'native'); assert.equal(store.items(linked.id).length, 0)
  const history = await manager.nativeHistory({ projectId: p.id, agentId: 'dsh', nativeId }); assert.equal(history.items.at(-1).text, '合成原生记录 64')
  await manager.close(); manager = null; store = null
  store = new Store(join(folder, 'kona')); manager = new Manager(store, () => {}); await manager.refreshAgents()
  assert.equal(store.items(linked.id).length, 0); assert.equal((await manager.nativeHistory({ projectId: p.id, agentId: 'dsh', nativeId })).items.at(-1).text, '合成原生记录 64')
  await mkdir(join(root, '.verification'), { recursive: true })
  await writeFile(join(root, '.verification/dsh-native-history.json'), JSON.stringify({ date: new Date().toISOString(), passed: true, environment: 'real DSH CLI and native Session/persistence/query APIs; synthetic transcript; no model requests', checks: ['project and subagent filtering', 'native title search', 'native compressed history pagination', 'interrupted-turn balancing only in memory', 'native session files unchanged by reads', 'ACP resume exact native id without prompting', 'Kona metadata-only link', 'backend restart reloads native history'] }, null, 2))
  console.log('PASS: real DSH native persistence/query, read-only history, exact-id ACP resume and metadata-only link. Synthetic messages; no model called.')
} finally {
  seed?.kill(); if (seed) await seed.closed
  await reader?.close(); driver?.dispose(); if (driver) await driver.process.closed
  if (manager) await manager.close(); else store?.close()
  await rm(folder, { recursive: true, force: true })
}
