// Real installed Codex app-server through Manager. Default: local Responses fixture.
// KONA_QUEUE_MODEL=live opts into the currently configured real cloud model.
import { createServer } from 'node:http'
import { zstdDecompressSync } from 'node:zlib'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
const executable = await findExecutable('codex'); if (!executable) throw new Error('Real installed Codex required')
const live = process.env.KONA_QUEUE_MODEL === 'live', home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-queue-runtime-'))), cwd = join(home, 'repo'), data = join(home, 'data'); mkdirSync(cwd)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Queue Runtime', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' })
git(['init', '-qb', 'main']); writeFileSync(join(cwd, 'base.txt'), 'unchanged'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim()
let requests = 0, dependencySeen = false, server, serverError; const requestKinds = []
let command = executable
if (!live) {
  server = createServer(async (req, res) => {
    try {
      if (!req.url?.startsWith('/v1/responses')) { res.writeHead(404); res.end('{}'); return }
      const chunks = []; for await (const chunk of req) chunks.push(chunk); let bytes = Buffer.concat(chunks); if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes)
      const body = JSON.parse(bytes.toString()), input = JSON.stringify(body.input), second = input.includes('QUEUE_SECOND'); requests++; requestKinds.push({ method: req.method, first: input.includes('QUEUE_FIRST'), second })
      if (second) { assert(input.includes('ACCEPTED_QUEUE_A')); dependencySeen = true }
      const text = second ? 'QUEUE_SECOND_OK' : 'QUEUE_FIRST_OK', item = { type: 'message', id: 'msg_' + requests, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }); const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
      event({ type: 'response.created', response: { id: 'resp_' + requests, object: 'response', status: 'in_progress', output: [] } }); event({ type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } }); event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: text }); event({ type: 'response.output_item.done', output_index: 0, item }); event({ type: 'response.completed', response: { id: 'resp_' + requests, object: 'response', status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } }); res.end()
    } catch (error) { serverError = error; res.writeHead(500); res.end('{}') }
  }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const quote = value => `'${value.replaceAll("'", "'\\''")}'`, config = ['mcp_servers={}', 'model="kona-queue-test"', 'model_provider="kona-local"', 'model_providers.kona-local.name="Kona queue test"', `model_providers.kona-local.base_url="http://127.0.0.1:${server.address().port}/v1"`, 'model_providers.kona-local.wire_api="responses"', 'model_providers.kona-local.requires_openai_auth=false', 'model_providers.kona-local.request_max_retries=0', 'model_providers.kona-local.stream_max_retries=0']
  command = join(home, 'codex-local'); writeFileSync(command, '#!/bin/sh\nexec ' + quote(executable) + ' ' + config.map(value => '-c ' + quote(value)).join(' ') + ' "$@"\n'); chmodSync(command, 0o755)
}
let store = new Store(data), manager = new Manager(store, () => {}), closed = false
const report = { date: new Date().toISOString(), evidence: live ? 'real configured Codex cloud model through queued native sessions' : 'real installed Codex runtime with local Responses model fixture; no cloud model', passed: false, checks: [] }
async function wait(predicate, timeout = live ? 60000 : 45000) { const end = Date.now() + timeout; while (!predicate()) { if (Date.now() > end) throw new Error('Real Codex queue task timed out'); await new Promise(resolve => setTimeout(resolve, 100)) } }
try {
  await manager.configureAgent('codex', command); const project = await manager.addProject(cwd); let parent = await manager.createTask({ projectId: project.id, agentId: 'codex', title: 'Queue runtime verification', goal: 'Check queue', plan: '', historyMode: 'native' }); const children = []
  for (const name of ['FIRST', 'SECOND']) {
    parent = store.tasks.get(parent.id); const plan = await manager.prepareDelegation(parent.id, parent.revision, { title: 'Queue ' + name, goal: `Reply exactly QUEUE_${name}_OK. Do not use tools, read files, modify files or access network. This is a queue scheduling check.`, plan: '', agentId: 'codex', model: live ? '' : 'kona-queue-test', historyMode: 'native' }); children.push(await manager.applyDelegation(parent.id, plan.id))
  }
  manager.setTaskDependencies(children[1].id, children[1].revision, [children[0].id]); const plan = await manager.prepareTaskQueue(parent.id, store.tasks.get(parent.id).revision, children.map(c => c.id), 1); await manager.applyTaskQueue(parent.id, plan.id)
  await wait(() => store.tasks.get(children[0].id).latestRun && ['completed', 'failed', 'cancelled'].includes(store.tasks.get(children[0].id).latestRun.status)); assert.equal(store.tasks.get(children[0].id).latestRun.status, 'completed'); assert.equal(store.tasks.get(children[1].id).latestRun, null)
  const first = store.session(children[0].currentSessionId); assert(first.nativeId); assert(manager.detail(first.id).items.some(i => i.kind === 'assistant' && i.text.includes('QUEUE_FIRST_OK')))
  let task = await manager.transitionTask(children[0].id, store.tasks.get(children[0].id).revision, 'review'); task = await manager.transitionTask(task.id, task.revision, 'accept'); assert.equal(store.tasks.get(children[1].id).latestRun, null)
  const returned = await manager.prepareTaskResult(task.id, task.revision, 'ACCEPTED_QUEUE_A'); await manager.applyTaskResult(task.id, returned.id)
  await wait(() => store.tasks.get(children[1].id).latestRun && ['completed', 'failed', 'cancelled'].includes(store.tasks.get(children[1].id).latestRun.status)); assert.equal(store.tasks.get(children[1].id).latestRun.status, 'completed')
  const second = store.session(children[1].currentSessionId); assert(second.nativeId); assert.notEqual(first.nativeId, second.nativeId); assert(manager.detail(second.id).items.some(i => i.kind === 'assistant' && i.text.includes('QUEUE_SECOND_OK')))
  const native = await manager.nativeHistory({ projectId: project.id, agentId: 'codex', nativeId: second.nativeId }); assert(native.items.some(i => i.kind === 'assistant' && i.text.includes('QUEUE_SECOND_OK'))); if (!live) { assert(requests >= 2); assert(dependencySeen); if (serverError) throw serverError }
  assert.equal(manager.taskQueueView(parent.id).batch.status, 'finished'); assert.equal(store.tasks.get(children[1].id).status, 'in_progress'); assert.equal(git(['rev-parse', 'HEAD']).trim(), base); assert.equal(readFileSync(join(cwd, 'base.txt'), 'utf8'), 'unchanged')
  await manager.close(); closed = true; store = new Store(data); manager = new Manager(store, () => {}); closed = false; assert.equal(manager.taskQueueView(parent.id).batch.status, 'finished'); assert.equal(store.session(second.id).nativeId, second.nativeId)
  const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true }); assert.equal(db.prepare('SELECT count(*) AS n FROM items').get().n, 0); assert.equal(db.prepare('SELECT count(*) AS n FROM runs').get().n, 2); assert.equal(new Set(manager.taskQueueView(parent.id).batch.entries.map(entry => entry.runId)).size, 2); db.close(); if (!live) report.modelRequests = { count: requests, kinds: requestKinds }
  report.passed = true; report.checks = ['real Codex spawned by explicit queued authorization', 'second native session waits for first accepted return', 'approved prerequisite reference reaches native runtime input', 'two distinct native IDs and readable native history', 'queue completed without auto acceptance of dependent task', 'source unchanged and zero native transcript copies', 'exactly two queue/run records with distinct run IDs survive restart']
  console.log('PASS: ' + report.evidence)
} catch (error) { report.error = String(error); report.observed = manager.snapshot().sessions.map(s => ({ agent: s.agentId, title: s.title, state: s.state, items: manager.detail(s.id).items.filter(i => ['assistant', 'notice'].includes(i.kind)).map(i => ({ kind: i.kind, text: i.text.slice(0, 1000) })) })); throw error }
finally { if (!closed) await manager.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }; mkdirSync('.verification', { recursive: true }); writeFileSync(`.verification/task-queue-${live ? 'live' : 'runtime'}.json`, JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
