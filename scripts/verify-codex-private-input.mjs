// Real installed Codex + local Responses fixture. Synthetic values only; no cloud model.
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, chmod, rm, realpath, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const root = fileURLToPath(new URL('..', import.meta.url)), executable = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!executable) throw new Error('Installed Codex required')
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-private-input-'))), cwd = join(home, 'project'), command = join(home, 'codex-local')
await mkdir(cwd); await mkdir(join(home, 'codex-home'))
const secret = '  KONA_SYNTHETIC_PRIVATE_测试  '
let manager, failure, requests = 0, received, turn = 0
const report = { date: new Date().toISOString(), environment: 'real Codex runtime + local Responses fixture; synthetic private input, no cloud model', accepted: false, declined: false, stopped: false, noKonaPersistence: false, passed: false }
const server = createServer(async (req, res) => {
  try {
    if (!req.url?.startsWith('/v1/responses')) { res.writeHead(404); res.end('{}'); return }
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    let bytes = Buffer.concat(chunks); if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes)
    const body = JSON.parse(bytes.toString()); requests++
    const output = body.input?.find(item => item.type === 'function_call_output')
    if (output) received = typeof output.output === 'string' ? output.output : JSON.stringify(output.output)
    const namespace = body.tools?.find(tool => tool.type === 'namespace' && tool.tools?.some(t => t.name === 'request_user_input'))
    const tool = namespace?.tools.find(t => t.name === 'request_user_input') ?? body.tools?.find(t => t.name === 'request_user_input')
    if (!output) assert(tool, 'Native request_user_input tool must be available')
    const args = JSON.stringify({ questions: [{ id: 'password', header: 'Private', question: 'Enter the synthetic private test value.', isSecret: true, options: [{ label: 'Continue', description: 'Use the synthetic test value.' }, { label: 'Skip', description: 'Do not provide an answer.' }] }] })
    const item = output ? { type: 'message', id: 'msg_private', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'PRIVATE_INPUT_HANDLED', annotations: [] }] } : { type: 'function_call', id: 'fc_private', call_id: `call_private_${turn}`, name: tool.name, ...(namespace ? { namespace: namespace.name } : {}), arguments: args }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
    event({ type: 'response.created', response: { id: 'resp_private', object: 'response', status: 'in_progress', output: [] } })
    event({ type: 'response.output_item.added', output_index: 0, item: output ? { ...item, content: [] } : { ...item, arguments: '' } })
    if (output) event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: 'PRIVATE_INPUT_HANDLED' })
    else event({ type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: args })
    event({ type: 'response.output_item.done', output_index: 0, item })
    event({ type: 'response.completed', response: { id: 'resp_private', object: 'response', status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 } } }); res.end()
  } catch (error) { failure = error; res.writeHead(500); res.end('{}') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
const config = [
  'model="kona-private-fixture"', 'model_provider="kona-local"',
  'model_providers.kona-local.name="Kona private input fixture"',
  `model_providers.kona-local.base_url="http://127.0.0.1:${server.address().port}/v1"`,
  'model_providers.kona-local.wire_api="responses"', 'model_providers.kona-local.requires_openai_auth=false',
  'model_providers.kona-local.request_max_retries=0', 'model_providers.kona-local.stream_max_retries=0',
  'features.default_mode_request_user_input=true',
]
await writeFile(command, '#!/bin/sh\nexport CODEX_HOME=' + quote(join(home, 'codex-home')) + '\nexec ' + quote(executable) + ' ' + config.map(value => '-c ' + quote(value)).join(' ') + ' "$@"\n'); await chmod(command, 0o755)
async function until(predicate) {
  for (let i = 0; i < 600; i++) { if (failure) throw failure; if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 50)) }
  throw new Error('Private input runtime verification timed out')
}
try {
  const store = new Store(join(home, 'kona'))
  manager = new Manager(store, () => {})
  await manager.configureAgent('codex', command)
  report.version = manager.snapshot().agents.find(agent => agent.id === 'codex')?.version
  const project = await manager.addProject(cwd)
  for (const action of ['accept', 'decline', 'stop']) {
    turn++; received = undefined
    const session = store.createSession(project.id, 'codex', 'kona-private-fixture', undefined, 'local')
    manager.send(session.id, 'Request the synthetic private test input once, then finish without quoting it.')
    await until(() => manager.detail(session.id).items.some(item => item.kind === 'question' && item.state === 'pending') || store.session(session.id).state === 'error')
    const question = manager.detail(session.id).items.find(item => item.kind === 'question' && item.state === 'pending')
    assert(question, JSON.stringify(manager.detail(session.id).items))
    assert.equal(question.questions[0].secret, true)
    assert.equal(question.questions[0].options.length, 0)
    if (action === 'stop') await manager.stop(session.id)
    else manager.answer({ sessionId: session.id, requestId: question.requestId, allowed: action === 'accept', answers: { password: secret } }, true)
    await until(() => store.session(session.id).state === 'idle' || store.session(session.id).state === 'error')
    assert.equal(store.session(session.id).state, 'idle', JSON.stringify(manager.detail(session.id).items))
    const items = manager.detail(session.id).items
    assert(!JSON.stringify(items).includes(secret))
    if (action !== 'stop') {
      assert.equal(items.find(item => item.kind === 'assistant')?.text, 'PRIVATE_INPUT_HANDLED')
      const parsed = JSON.parse(received)
      assert.deepEqual(parsed.answers.password.answers, action === 'accept' ? [secret] : [])
      report[action === 'accept' ? 'accepted' : 'declined'] = true
    } else { assert(items.some(item => item.kind === 'question' && item.state === 'expired')); report.stopped = true }
  }
  await manager.close(); manager = undefined
  for (const name of ['kona.sqlite', 'kona.sqlite-wal']) {
    const bytes = await readFile(join(home, 'kona', name)).catch(error => { if (error.code === 'ENOENT') return Buffer.alloc(0); throw error })
    assert(!bytes.includes(Buffer.from(secret)))
  }
  report.noKonaPersistence = true; report.passed = true
  console.log('PASS: real Codex private request/accept/decline/stop; synthetic answer not stored in Kona SQLite.')
} finally {
  await manager?.close()
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  await mkdir(join(root, '.verification'), { recursive: true })
  await writeFile(join(root, '.verification/codex-private-input-fixture.json'), JSON.stringify({ ...report, requests, fixtureError: failure?.message }, null, 2))
  await rm(home, { recursive: true, force: true })
}
