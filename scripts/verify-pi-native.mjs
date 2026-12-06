// Real Pi CLI + its installed official SDK; deterministic local model fixture.
// This proves native state restoration, not a successful cloud model call.
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { PiDriver } from '../src/service/agents/pi.ts'
import { PiHistory } from '../src/service/agents/pi-history.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

if (!process.env.KONA_PI_BINARY) throw new Error('Set KONA_PI_BINARY to an npm-installed Pi 1.7+ executable.')
const command = resolve(process.env.KONA_PI_BINARY), root = process.cwd(), home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-pi-native-')))
const cwd = join(home, 'project'), config = join(home, 'pi-config'); mkdirSync(cwd); mkdirSync(config)
const token = `PI_NATIVE_${randomBytes(4).toString('hex')}`
let requests = 0, restoredContextSeen = false, nativeId = '', driver, reader, manager, timer
const previousConfig = process.env.PI_CODING_AGENT_DIR, previousOffline = process.env.PI_OFFLINE
process.env.PI_CODING_AGENT_DIR = config; process.env.PI_OFFLINE = '1'
const report = { date: new Date().toISOString(), runtime: 'real Pi and its SDK', model: 'local deterministic fixture, not a cloud model', listed: false, historyRead: false, fileUnchanged: false, metadataOnly: false, resumedContext: false, runtimeBodiesNotPersisted: false, historyAtIdle: false, passed: false }
const server = createServer(async (req, res) => {
  const chunks = []; for await (const chunk of req) chunks.push(chunk)
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8')); requests++
  const serialized = JSON.stringify(body.messages ?? []), resumed = serialized.includes('Recall the earlier token')
  if (resumed) restoredContextSeen = serialized.includes(token)
  const reply = resumed ? restoredContextSeen ? token : 'CONTEXT_MISSING' : 'SAVED'
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const frame of [{ choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null }] }, { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }]) res.write('data: ' + JSON.stringify({ id: 'pi-native-fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture', ...frame }) + '\n\n')
  res.end('data: [DONE]\n\n')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
writeFileSync(join(config, 'models.json'), JSON.stringify({ providers: { 'kona-native': { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, api: 'openai-completions', apiKey: 'fixture-only', models: [{ id: 'fixture', name: 'Native history fixture', reasoning: false, input: ['text'], contextWindow: 32000, maxTokens: 1024 }] } } }))
try {
  driver = new PiDriver({ command, cwd, nativeId: null, model: 'kona-native/fixture' }, event => { if (event.type === 'native') nativeId = event.id; if (event.type === 'item' && event.item.requestId && event.item.state === 'pending') driver.answer({ sessionId: '', requestId: event.item.requestId, allowed: false }) })
  timer = setTimeout(() => driver.dispose(), 30000)
  await driver.ready(); await driver.prompt(`Remember ${token}. Reply only SAVED.`); clearTimeout(timer); driver.dispose(); await driver.process.closed
  const hash = () => createHash('sha256').update(readFileSync(nativeId)).digest('hex'), before = hash()
  reader = new PiHistory(command, cwd)
  const list = await reader.list(); assert(list.threads.some(thread => thread.id === nativeId)); report.listed = true
  const history = await reader.read(nativeId); assert(history.items.some(item => item.kind === 'user' && item.text.includes(token))); assert(history.items.some(item => item.kind === 'assistant' && item.text === 'SAVED')); report.historyRead = true
  assert.equal(hash(), before); report.fileUnchanged = true; await reader.close(); reader = undefined
  manager = new Manager(new Store(join(home, 'kona')), () => {}); await manager.configureAgent('pi', command)
  const project = await manager.addProject(cwd), linked = await manager.linkNativeSession({ projectId: project.id, agentId: 'pi', nativeId })
  assert.equal(manager.detail(linked.id).items.length, 0); report.metadataOnly = true
  await manager.close(); manager = new Manager(new Store(join(home, 'kona')), () => {}); await manager.refreshAgents()
  manager.send(linked.id, 'Recall the earlier token and reply only that token.')
  const until = Date.now() + 30000
  while (Date.now() < until && !['idle', 'error'].includes(manager.detail(linked.id).session.state)) await new Promise(resolve => setTimeout(resolve, 100))
  const detail = manager.detail(linked.id); assert.equal(detail.session.state, 'idle'); assert.equal(detail.session.nativeId, nativeId)
  assert(restoredContextSeen); assert(detail.items.some(item => item.kind === 'assistant' && item.text === token)); report.resumedContext = true
  const db = new DatabaseSync(join(home, 'kona/kona.sqlite'), { readOnly: true }); assert.equal(db.prepare('SELECT count(*) AS n FROM items').get().n, 0); db.close(); report.runtimeBodiesNotPersisted = true
  const idleHistory = await manager.nativeHistory({ projectId: project.id, agentId: 'pi', nativeId })
  assert(idleHistory.items.some(item => item.kind === 'assistant' && item.text === token)); report.historyAtIdle = true
  await manager.close(); manager = new Manager(new Store(join(home, 'kona')), () => {}); await manager.refreshAgents()
  assert(manager.detail(linked.id).items.every(item => item.kind === 'notice'))
  assert((await manager.nativeHistory({ projectId: project.id, agentId: 'pi', nativeId })).items.some(item => item.text === token))
  report.passed = true
  console.log(JSON.stringify({ ...report, requests }))
} finally {
  clearTimeout(timer); driver?.dispose(); await driver?.process.closed; await reader?.close(); await manager?.close()
  await new Promise(resolve => server.close(resolve)); mkdirSync(join(root, '.verification'), { recursive: true }); writeFileSync(join(root, '.verification/pi-native-history.json'), JSON.stringify({ ...report, requests }, null, 2))
  if (previousConfig === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousConfig
  if (previousOffline === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = previousOffline
  rmSync(home, { recursive: true, force: true })
}
