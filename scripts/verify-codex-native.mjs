// Explicit live verification: two short model requests against the user's configured Codex.
// All file work and Kona persistence use temporary directories. Only the test-created
// native thread is archived afterward; no existing conversation is opened or changed.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { CodexHistory } from '../src/service/agents/codex-history.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

const root = process.cwd(), home = mkdtempSync(join(tmpdir(), 'kona-native-live-')), projectPath = join(home, 'project')
mkdirSync(projectPath); mkdirSync(join(root, '.verification'), { recursive: true })
const command = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!command) throw new Error('Codex CLI is required')
const token = `KONA_NATIVE_${randomBytes(4).toString('hex')}`
let nativeId = '', source, manager, reader, deadline
const evidence = { date: new Date().toISOString(), agent: 'codex', model: 'real configured model', sourceCreated: false, listed: false, historyRead: false, metadataOnly: false, nativeResume: false, runtimeBodiesNotPersisted: false, firstHistoryAtIdle: false, secondHistoryAtIdle: false, historyAfterRestart: false, sourceArchived: false }
try {
  source = new CodexDriver({ command, cwd: projectPath, nativeId: null, model: '' }, event => {
    if (event.type === 'native') nativeId = event.id
    if (event.type === 'item' && event.item.state === 'pending' && event.item.requestId) source.answer({ sessionId: '', requestId: event.item.requestId, allowed: false })
  })
  deadline = setTimeout(() => source.dispose(), 90000)
  await source.ready(); await source.prompt(`Remember this token for our next turn: ${token}. Reply only SAVED. Do not use tools.`)
  reader = new CodexHistory(command, projectPath)
  assert((await reader.read(nativeId)).items.some(item => item.kind === 'assistant' && item.text.includes('SAVED')))
  evidence.firstHistoryAtIdle = true; await reader.close(); reader = undefined
  clearTimeout(deadline); source.dispose(); await source.process.closed; evidence.sourceCreated = true
  manager = new Manager(new Store(join(home, 'kona')), () => {})
  await manager.configureAgent('codex', command)
  const project = await manager.addProject(projectPath), input = { projectId: project.id, agentId: 'codex', nativeId }
  const list = await manager.nativeSessions(input)
  assert(list.threads.some(thread => thread.id === nativeId)); evidence.listed = true
  const history = await manager.nativeHistory(input)
  assert(history.items.some(item => item.kind === 'user' && item.text.includes(token)))
  assert(history.items.some(item => item.kind === 'assistant' && item.text.includes('SAVED'))); evidence.historyRead = true
  const linked = await manager.linkNativeSession(input)
  assert.equal(linked.nativeId, nativeId); assert.equal(manager.detail(linked.id).items.length, 0); evidence.metadataOnly = true
  // Prove that only the reference survives a Kona restart, while Codex restores context.
  await manager.close(); manager = new Manager(new Store(join(home, 'kona')), () => {}); await manager.refreshAgents()
  manager.send(linked.id, 'What token did I ask you to remember? Reply with only that token. Do not use tools.')
  const end = Date.now() + 90000
  while (Date.now() < end && !['idle', 'error'].includes(manager.detail(linked.id).session.state)) await new Promise(resolve => setTimeout(resolve, 200))
  const detail = manager.detail(linked.id)
  assert.equal(detail.session.state, 'idle')
  assert(detail.items.some(item => item.kind === 'assistant' && item.text.trim() === token)); evidence.nativeResume = true
  assert.equal(detail.session.historyMode, 'native')
  const database = new DatabaseSync(join(home, 'kona/kona.sqlite'), { readOnly: true })
  assert.equal(database.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(linked.id).n, 0); database.close(); evidence.runtimeBodiesNotPersisted = true
  const idleHistory = await manager.nativeHistory(input)
  assert(idleHistory.items.some(item => item.kind === 'assistant' && item.text.trim() === token)); evidence.secondHistoryAtIdle = true
  await manager.close(); manager = new Manager(new Store(join(home, 'kona')), () => {}); await manager.refreshAgents()
  assert(manager.detail(linked.id).items.every(item => item.kind === 'notice'))
  const durable = await manager.nativeHistory(input)
  assert(durable.items.some(item => item.kind === 'assistant' && item.text.trim() === token)); evidence.historyAfterRestart = true
  await manager.close(); manager = undefined
  reader = new CodexHistory(command, projectPath)
  const final = await reader.read(nativeId)
  assert(final.items.some(item => item.kind === 'assistant' && item.text.trim() === token))
  await reader.process.request('thread/archive', { threadId: nativeId }); evidence.sourceArchived = true
  console.log('PASS: real Codex native list/read, metadata-only link, Kona restart and native resume remember original context.')
} finally {
  if (deadline) clearTimeout(deadline)
  source?.dispose(); await source?.process.closed
  await manager?.close(); await reader?.close()
  if (nativeId && !evidence.sourceArchived) {
    const cleanup = new CodexHistory(command, projectPath)
    try { await cleanup.thread(nativeId); await cleanup.process.request('thread/archive', { threadId: nativeId }); evidence.sourceArchived = true }
    catch { /* A failed cleanup is recorded rather than broadening to another thread. */ }
    finally { await cleanup.close() }
  }
  writeFileSync(join(root, '.verification/codex-native-history-live.json'), JSON.stringify(evidence, null, 2))
  rmSync(home, { recursive: true, force: true })
}
