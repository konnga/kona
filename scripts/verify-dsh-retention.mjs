// Real DSH via Manager in native-history mode. The local model emits synthetic
// replies. Checks history immediately at idle, without first stopping the Agent.
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, chmod, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const binary = await findExecutable(process.env.KONA_DSH_BINARY || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')
if (!binary) throw new Error('Installed DeepSeek Harness required')
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-dsh-retention-'))), projectPath = join(home, 'project'), data = join(home, 'kona'), nativeHome = join(home, 'dsh')
await mkdir(projectPath)
let manager, requests = 0, serverFailure
const report = { date: new Date().toISOString(), environment: 'real DSH CLI through Kona Manager; local Messages model fixture; no cloud model', firstHistoryAtIdle: false, secondHistoryAtIdle: false, sameNativeId: false, zeroPersistedItems: false, contextPassedToModel: false, historyAfterRestart: false, passed: false }
const server = createServer(async (req, res) => {
  try {
    if (req.url !== '/v1/messages') { res.writeHead(404); res.end('{}'); return }
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    assert.equal(req.headers['x-api-key'], 'SYNTHETIC_DSH_RETENTION_KEY')
    requests++
    if (requests === 2) { assert(JSON.stringify(body.messages).includes('DSH_FIRST_DURABLE')); report.contextPassedToModel = true }
    const reply = requests === 1 ? 'DSH_FIRST_DURABLE' : 'DSH_SECOND_DURABLE'
    const message = { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
    event({ type: 'message_start', message })
    event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: reply } })
    event({ type: 'content_block_stop', index: 0 })
    event({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 8 } })
    event({ type: 'message_stop' }); res.end()
  } catch (error) { serverFailure = error; res.writeHead(500); res.end('{}') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const command = join(home, 'dsh-fixture'), quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
await writeFile(command, '#!/bin/sh\nexport DSH_HOME=' + quote(nativeHome) + '\nexport DEEPSEEK_API_KEY=SYNTHETIC_DSH_RETENTION_KEY\nexport DEEPSEEK_BASE_URL=' + quote(`http://127.0.0.1:${server.address().port}`) + '\nexec ' + quote(binary) + ' "$@"\n')
await chmod(command, 0o755)
async function settled(id) {
  const end = Date.now() + 30000
  while (Date.now() < end) {
    const detail = manager.detail(id)
    if (detail.session.state === 'error') throw new Error('DSH run failed before native history inspection')
    if (detail.session.state === 'idle') return detail
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('DSH run did not reach idle within the test deadline')
}
async function history(input) {
  let page = await manager.nativeHistory(input), items = [...page.items]
  while (page.nextCursor) { page = await manager.nativeHistory({ ...input, cursor: page.nextCursor }); items.unshift(...page.items) }
  return items
}
try {
  manager = new Manager(new Store(data), () => {})
  await manager.configureAgent('dsh', command)
  const project = await manager.addProject(projectPath), session = await manager.createSession({ projectId: project.id, agentId: 'dsh', historyMode: 'native' })
  manager.send(session.id, 'Local fixture: return the prepared first response.')
  const first = await settled(session.id), nativeId = first.session.nativeId
  assert(nativeId); assert(first.items.some(item => item.kind === 'assistant' && item.text === 'DSH_FIRST_DURABLE'))
  const input = { projectId: project.id, agentId: 'dsh', nativeId }
  assert((await history(input)).some(item => item.kind === 'assistant' && item.text === 'DSH_FIRST_DURABLE'), 'First reply missing from native history at idle')
  report.firstHistoryAtIdle = true
  manager.send(session.id, 'Local fixture: continue and return the prepared second response.')
  const second = await settled(session.id)
  assert.equal(second.session.nativeId, nativeId); report.sameNativeId = true
  const current = await history(input)
  for (const text of ['DSH_FIRST_DURABLE', 'DSH_SECOND_DURABLE']) assert(current.some(item => item.kind === 'assistant' && item.text === text), `${text} missing from native history at idle`)
  report.secondHistoryAtIdle = true
  const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true })
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(session.id).n, 0); report.zeroPersistedItems = true } finally { db.close() }
  await manager.close(); manager = new Manager(new Store(data), () => {}); await manager.refreshAgents()
  assert((await history(input)).some(item => item.kind === 'assistant' && item.text === 'DSH_SECOND_DURABLE')); report.historyAfterRestart = true
  if (serverFailure) throw serverFailure
  assert.equal(requests, 2); report.passed = true
  console.log('PASS: native-mode DSH replies are readable at idle, preserve context, store zero bodies in Kona and survive backend restart.')
} finally {
  await manager?.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/dsh-retention-immediate.json', JSON.stringify({ ...report, requests }, null, 2))
  await rm(home, { recursive: true, force: true })
}
