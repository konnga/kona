// Uses the selected real ZCode app-server against a separate session database.
// Provider failure is retained as evidence, never counted as model success.
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { ZcodeDriver } from '../src/service/agents/zcode.ts'
import { ZcodeHistory } from '../src/service/agents/zcode-history.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

if (!process.env.KONA_ZCODE_BINARY) throw new Error('Set KONA_ZCODE_BINARY to the installed ZCode app-server executable.')
const command = resolve(process.env.KONA_ZCODE_BINARY), root = process.cwd(), home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-zcode-native-'))), cwd = join(home, 'project')
mkdirSync(cwd)
const previous = process.env.ZCODE_SESSION_DB_PATH; process.env.ZCODE_SESSION_DB_PATH = join(home, 'native.db')
const prompt = 'Kona native history verification. Reply only HISTORY_READY; do not use tools.'
let nativeId = '', driver, reader, manager, timer
const report = { date: new Date().toISOString(), modelCompleted: false, nativeIdRestored: false, listed: false, historyRead: false, metadataOnly: false, passed: false }
try {
  driver = new ZcodeDriver({ command, cwd, nativeId: null, model: '' }, event => { if (event.type === 'native') nativeId = event.id; if (event.type === 'item' && event.item.requestId && event.item.state === 'pending') driver.answer({ sessionId: '', requestId: event.item.requestId, allowed: false }) })
  timer = setTimeout(() => driver.dispose(), 45000)
  await driver.ready(); try { await driver.prompt(prompt); report.modelCompleted = true } catch { /* Expected on environments without credits. */ }
  clearTimeout(timer); driver.dispose(); await driver.process.closed
  reader = new ZcodeHistory(command, cwd); const list = await reader.list(); assert(list.threads.some(thread => thread.id === nativeId)); report.listed = true
  const history = await reader.read(nativeId); assert(history.items.some(item => item.kind === 'user' && item.text === prompt)); report.historyRead = true
  if (!report.modelCompleted) assert(history.items.some(item => item.state === 'error'))
  await reader.close(); reader = undefined
  manager = new Manager(new Store(join(home, 'kona')), () => {}); await manager.configureAgent('zcode', command)
  const project = await manager.addProject(cwd), linked = await manager.linkNativeSession({ projectId: project.id, agentId: 'zcode', nativeId })
  assert.equal(manager.detail(linked.id).items.length, 0); report.metadataOnly = true
  await manager.close(); manager = undefined
  driver = new ZcodeDriver({ command, cwd, nativeId, model: '' }, event => { if (event.type === 'native') { assert.equal(event.id, nativeId); report.nativeIdRestored = true } })
  timer = setTimeout(() => driver.dispose(), 30000); await driver.ready(); clearTimeout(timer); report.passed = report.nativeIdRestored
  console.log(JSON.stringify(report))
} finally {
  clearTimeout(timer); driver?.dispose(); await driver?.process.closed; await reader?.close(); await manager?.close()
  mkdirSync(join(root, '.verification'), { recursive: true }); writeFileSync(join(root, '.verification/zcode-native-history.json'), JSON.stringify(report, null, 2))
  if (previous === undefined) delete process.env.ZCODE_SESSION_DB_PATH; else process.env.ZCODE_SESSION_DB_PATH = previous
  rmSync(home, { recursive: true, force: true })
}
