// Real Codex runtime; default local model fixture, opt-in configured cloud with KONA_PRESET_MODEL=live.
import { createServer } from 'node:http'
import { zstdDecompressSync } from 'node:zlib'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
const executable = await findExecutable('codex'); if (!executable) throw new Error('Real Codex executable required')
const live = process.env.KONA_PRESET_MODEL === 'live', home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-role-runtime-'))), cwd = join(home, 'repo'), data = join(home, 'data'); mkdirSync(cwd)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Role', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe', encoding: 'utf8' })
git(['init', '-qb', 'main']); writeFileSync(join(cwd, 'base.txt'), 'unchanged'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim()
let command = executable, server, requests = 0, localError
if (!live) {
  server = createServer(async (req, res) => {
    try {
      if (!req.url?.startsWith('/v1/responses')) { res.writeHead(404); res.end('{}'); return }
      const chunks = []; for await (const c of req) chunks.push(c); let bytes = Buffer.concat(chunks); if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes)
      const body = JSON.parse(bytes.toString()), input = JSON.stringify(body.input); assert(input.includes('ROLE_EXECUTED_V1')); assert(!input.includes('ROLE_EXECUTED_V2')); assert(input.includes('ROLE_PING')); requests++
      const text = 'ROLE_EXECUTED_V1', item = { id: 'msg_' + requests, type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }); const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
      event({ type: 'response.created', response: { id: 'resp_' + requests, status: 'in_progress', output: [] } }); event({ type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } }); event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: text }); event({ type: 'response.output_item.done', output_index: 0, item }); event({ type: 'response.completed', response: { id: 'resp_' + requests, status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } }); res.end()
    } catch (error) { localError = error; res.writeHead(500); res.end('{}') }
  }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const quote = value => `'${value.replaceAll("'", "'\\''")}'`, config = ['mcp_servers={}', 'model="kona-role-test"', 'model_provider="kona-local"', 'model_providers.kona-local.name="Kona role test"', `model_providers.kona-local.base_url="http://127.0.0.1:${server.address().port}/v1"`, 'model_providers.kona-local.wire_api="responses"', 'model_providers.kona-local.requires_openai_auth=false', 'model_providers.kona-local.request_max_retries=0', 'model_providers.kona-local.stream_max_retries=0']
  command = join(home, 'codex-local'); writeFileSync(command, '#!/bin/sh\nexec ' + quote(executable) + ' ' + config.map(v => '-c ' + quote(v)).join(' ') + ' "$@"\n'); chmodSync(command, 0o755)
}
let store = new Store(data), manager = new Manager(store, () => {}), closed = false
const report = { date: new Date().toISOString(), evidence: live ? 'real configured Codex cloud model; manual and queued native tasks with pinned role instructions' : 'real Codex runtime with local Responses model fixture; no cloud model', passed: false, checks: [] }
async function wait(taskId) { const end = Date.now() + (live ? 60000 : 45000); while (Date.now() < end) { const task = store.tasks.get(taskId); if (task.latestRun && task.latestRun.status !== 'running') { assert.equal(task.latestRun.status, 'completed'); return }; await new Promise(resolve => setTimeout(resolve, 100)) }; throw new Error('Real role execution timed out') }
try {
  await manager.configureAgent('codex', command); const project = await manager.addProject(cwd), model = live ? '' : 'kona-role-test'
  const roleContent = { name: 'Runtime role', instructions: 'Whenever the task says ROLE_PING, reply with exactly ROLE_EXECUTED_V1. Do not use tools, read or write files, access network, or add explanation.', agentId: 'codex', model, historyMode: 'native' }, role = manager.saveAgentRole(null, null, roleContent)
  const template = manager.saveTaskTemplate(null, null, { name: 'Runtime template', title: 'Role task', goal: 'ROLE_PING', plan: '', agentId: 'codex', model, historyMode: 'native', isolated: false, roleId: role.id }), presets = { role: { id: role.id, revision: role.revision }, template: { id: template.id, revision: template.revision } }
  const parent = await manager.createTask({ projectId: project.id, title: template.title, goal: template.goal, plan: template.plan, agentId: 'codex', model, historyMode: 'native', presets }), plan = await manager.prepareDelegation(parent.id, parent.revision, { title: 'Queued role child', goal: 'ROLE_PING', plan: '', agentId: 'codex', model, historyMode: 'native', presets }), child = await manager.applyDelegation(parent.id, plan.id)
  const updated = manager.saveAgentRole(role.id, role.revision, { ...roleContent, instructions: 'Reply ROLE_EXECUTED_V2 instead.' }); manager.archiveTaskPreset('role', updated.id, updated.revision, true)
  manager.send(parent.currentSessionId, 'ROLE_PING'); await wait(parent.id)
  const queue = await manager.prepareTaskQueue(parent.id, store.tasks.get(parent.id).revision, [child.id], 1); assert(queue.entries[0].role.instructions.includes('ROLE_EXECUTED_V1')); await manager.applyTaskQueue(parent.id, queue.id); await wait(child.id)
  const ids = []
  for (const task of [parent, child]) {
    const session = store.session(task.currentSessionId), detail = manager.detail(session.id); assert(session.nativeId); ids.push(session.nativeId); assert(detail.items.some(i => i.kind === 'assistant' && i.text.trim() === 'ROLE_EXECUTED_V1')); assert(detail.items.find(i => i.kind === 'user').text.includes('ROLE_EXECUTED_V1'))
    const history = await manager.nativeHistory({ projectId: project.id, agentId: 'codex', nativeId: session.nativeId }); assert(history.items.some(i => i.kind === 'assistant' && i.text.includes('ROLE_EXECUTED_V1')))
  }
  assert.notEqual(ids[0], ids[1]); assert.equal(git(['rev-parse', 'HEAD']).trim(), base); assert.equal(readFileSync(join(cwd, 'base.txt'), 'utf8'), 'unchanged'); if (localError) throw localError
  await manager.close(); closed = true; store = new Store(data); manager = new Manager(store, () => {}); closed = false; assert(store.presets.list().roles[0].archived); assert(store.tasks.get(child.id).presets.role.instructions.includes('ROLE_EXECUTED_V1')); assert.equal(manager.taskQueueView(parent.id).batch.status, 'finished')
  const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true }); assert.equal(db.prepare('SELECT count(*) AS n FROM items').get().n, 0); assert.equal(db.prepare('SELECT count(*) AS n FROM runs').get().n, 2); db.close()
  report.passed = true; report.checks = ['manual and queued tasks use original role after library edit/archive', 'real runtime prompt contains pinned ordinary role instructions', 'two native replies and native history verified', 'source files and HEAD unchanged', 'role/template metadata and task snapshots survive restart', 'exactly two runs and no native transcript rows in Kona']; if (!live) report.modelRequests = requests
  console.log('PASS: ' + report.evidence)
} catch (error) { report.error = String(error); report.observed = manager.snapshot().sessions.map(s => ({ agent: s.agentId, state: s.state, items: manager.detail(s.id).items.filter(i => ['assistant', 'notice'].includes(i.kind)).map(i => ({ kind: i.kind, text: i.text.slice(0, 1000) })) })); throw error }
finally { if (!closed) await manager.close(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }; mkdirSync('.verification', { recursive: true }); writeFileSync(`.verification/task-presets-${live ? 'live' : 'runtime'}.json`, JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
