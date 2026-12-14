// Installed desktop Codex CLI and real thread ownership, isolated local Responses fixture.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { zstdDecompressSync } from 'node:zlib'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { Manager } from '../src/service/manager.ts'
import { Store } from '../src/service/store.ts'

const cli = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const home = mkdtempSync('/private/tmp/kona-share-'), cwd = join(home, 'project'), data = join(home, 'kona')
mkdirSync(cwd)
for (const name of Object.keys(process.env)) {
  if (/^(?:CODEX_|OPENAI_|KONA_)/.test(name)) delete process.env[name]
}
Object.assign(process.env, { CODEX_HOME: home, KONA_TEST_MODE: '1', KONA_LOCAL_TEST: 'local-only' })
const calls = []
const fixture = createServer(async (req, res) => {
  if (req.url !== '/v1/responses') return res.writeHead(404).end('{}')
  const parts = []
  for await (const chunk of req) parts.push(chunk)
  const body = Buffer.concat(parts)
  calls.push((req.headers['content-encoding'] === 'zstd' ? zstdDecompressSync(body) : body).toString())
  const text = `LOCAL_REPLY_${calls.length}`, id = randomUUID()
  const item = { id: randomUUID(), type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const event = data => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`)
  event({ type: 'response.created', response: { id, object: 'response', status: 'in_progress', output: [] } })
  event({ type: 'response.output_item.added', output_index: 0, item: { ...item, content: [] } })
  event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: text })
  event({ type: 'response.output_item.done', output_index: 0, item })
  event({ type: 'response.completed', response: { id, object: 'response', status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } })
  res.end()
})
await new Promise(done => fixture.listen(0, '127.0.0.1', done))
writeFileSync(join(home, 'config.toml'), `model = "gpt-5.4"
model_provider = "local-test"
analytics.enabled = false
[model_providers.local-test]
name = "Local test"
base_url = "http://127.0.0.1:${fixture.address().port}/v1"
wire_api = "responses"
env_key = "KONA_LOCAL_TEST"
request_max_retries = 0
stream_max_retries = 0
`)
function openManager() {
  const store = new Store(data)
  store.setSetting('agent.codex.command', cli)
  for (const id of ['claude', 'pi', 'dsh', 'antigravity', 'zcode', 'workbuddy', 'workbuddy-ai']) store.setSetting(`agent.${id}.command`, join(home, 'missing'))
  return new Manager(store, () => {})
}
let manager = openManager(), source
async function send(id, text) {
  const runId = manager.send(id, text)
  for (let i = 0; i < 600; i++) {
    const detail = manager.detail(id)
    const end = detail.items.find(item => item.runId === runId && item.presentation === 'turn-end')
    if (end) return end
    await delay(50)
  }
  throw new Error('No run completion')
}
try {
  await manager.refreshAgents()
  const project = await manager.addProject(cwd)
  for (const shared of [false, true]) {
    const command = shared ? resolve('scripts/codex-shared.mjs') : cli
    source = new CodexDriver({ command, nativeId: null, cwd, model: '' }, () => {})
    const completed = []
    source.process.on('frame', frame => {
      if (frame.method === 'turn/completed') completed.push(frame.params)
    })
    await source.ready()
    await source.prompt('FIRST_TURN')
    const nativeId = source.threadState.id
    const linked = await manager.linkNativeSession({ projectId: project.id, agentId: 'codex', nativeId })
    const count = calls.length
    if (!shared) {
      const blocked = await send(linked.id, 'NOT_DELIVERED')
      assert.equal(blocked.turn.codexResumeBlock, 'occupied', blocked.text)
      assert.equal(calls.length, count)
      await manager.close()
      manager = openManager()
      await manager.refreshAgents()
      const recovered = manager.detail(linked.id).items
      assert.equal(recovered.at(-1).turn.codexResumeBlock, 'occupied')
      assert(!JSON.stringify(recovered).includes('NOT_DELIVERED'))
      source.dispose(); await source.process.closed
    }
    const end = await send(linked.id, 'SECOND_TURN')
    assert.equal(end.turn.status, 'completed', end.text)
    assert.equal(calls.length, count + 1)
    assert.match(calls.at(-1), /SECOND_TURN/)
    assert.match(calls.at(-1), new RegExp(`LOCAL_REPLY_${count}`))
    assert.doesNotMatch(calls.at(-1), /NOT_DELIVERED/)
    assert.equal(manager.detail(linked.id).session.nativeId, nativeId)
    if (shared) {
      const turn = manager.store.runResults.report(end.runId).nativeTurnId
      for (let i = 0; i < 50 && completed.length < 2; i++) await delay(50)
      assert(completed.some(event => event.threadId === nativeId && event.turn.id === turn && event.turn.status === 'completed'))
    }
    console.log(shared ? 'PASS shared: original client observed same thread and turn' : 'PASS private: blocked before send, restored status after restart, continued once after release')
    source.dispose(); await source.process.closed
  }
} finally {
  source?.dispose()
  await source?.process.closed
  await manager.close()
  fixture.close()
  rmSync(home, { recursive: true, force: true })
}
