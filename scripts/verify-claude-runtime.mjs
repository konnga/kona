// Real installed Claude Code; a local Anthropic-compatible model fixture.
// No cloud model is called and no user credential/configuration is changed.
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, existsSync, readFileSync, realpathSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { ClaudeDriver } from '../src/service/agents/claude.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { verifyNativeRetention } from './verification/native-retention.mjs'

const command = await findExecutable(process.env.KONA_CLAUDE_BINARY || 'claude')
if (!command) throw new Error('Installed Claude Code required')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-claude-runtime-'))), cwd = join(home, 'project'), config = join(home, 'config'), proof = join(cwd, 'proof.txt')
mkdirSync(cwd); mkdirSync(config)
const report = { date: new Date().toISOString(), cli: 'real installed Claude Code', model: 'local deterministic fixture, not cloud model', multiBlock: false, deniedWrite: false, allowedWrite: false, nativeResume: false, requests: 0, approvals: 0, passed: false }
let mode = 'blocks', savedNativeId = '', driver, timer, allow = false, replies = new Map()
const server = createServer(async (req, res) => {
  const chunks = []; for await (const chunk of req) chunks.push(chunk)
  if (req.url?.includes('count_tokens')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ input_tokens: 10 })); return }
  if (!req.url?.startsWith('/v1/messages')) { res.writeHead(404); res.end('{}'); return }
  report.requests++
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8')), conversation = body.messages ?? [], serialized = JSON.stringify(conversation)
  const results = conversation.some(message => Array.isArray(message.content) && message.content.some(block => block.type === 'tool_result'))
  const content = mode === 'blocks' ? [{ type: 'text', text: 'FIRST_BLOCK' }, { type: 'text', text: 'SECOND_BLOCK' }] : mode === 'resume' ? [{ type: 'text', text: serialized.includes('remember FIXTURE_TOKEN') ? 'FIXTURE_TOKEN' : 'MISSING_CONTEXT' }] : results ? [{ type: 'text', text: 'WRITE_FINISHED' }] : [{ type: 'tool_use', id: 'toolu_kona_fixture', name: 'Write', input: { file_path: proof, content: 'REAL_CLAUDE_TOOL' } }]
  const stop = content[0]?.type === 'tool_use' ? 'tool_use' : 'end_turn'
  const message = { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
  if (!body.stream) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ...message, content, stop_reason: stop })); return }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
  event({ type: 'message_start', message })
  content.forEach((block, index) => {
    event({ type: 'content_block_start', index, content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} } })
    event({ type: 'content_block_delta', index, delta: block.type === 'text' ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
    event({ type: 'content_block_stop', index })
  })
  event({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } }); event({ type: 'message_stop' }); res.end()
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const env = { CLAUDE_CONFIG_DIR: config, ANTHROPIC_API_KEY: 'fixture-only-not-a-real-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_AUTH_TOKEN: '', CLAUDE_CODE_OAUTH_TOKEN: '', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' }
async function run(text, nativeId = null) {
  replies = new Map()
  driver = new ClaudeDriver({ command, cwd, nativeId, model: 'claude-sonnet-4-5', env }, event => {
    if (event.type === 'native') savedNativeId = event.id
    if (event.type === 'item') {
      replies.set(event.item.key, event.item)
      if (event.item.kind === 'approval' && event.item.state === 'pending') { report.approvals++; driver.answer({ sessionId: 'test', requestId: event.item.requestId, allowed: allow }) }
    }
  })
  timer = setTimeout(() => driver.dispose(), 30000)
  try { await driver.ready(); await driver.prompt(text) } finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
}
try {
  await run('Protocol fixture: remember FIXTURE_TOKEN; return the prepared two blocks.')
  assert.deepEqual([...replies.values()].filter(item => item.kind === 'assistant').map(item => item.text), ['FIRST_BLOCK', 'SECOND_BLOCK']); report.multiBlock = true
  mode = 'resume'; await run('Return the token from our earlier conversation.', savedNativeId)
  assert([...replies.values()].some(item => item.text === 'FIXTURE_TOKEN')); report.nativeResume = true
  mode = 'write'; allow = false; await run('Protocol fixture: request writing proof.txt once.'); assert(!existsSync(proof)); report.deniedWrite = true
  allow = true; await run('Protocol fixture: request writing proof.txt once.'); assert.equal(readFileSync(proof, 'utf8'), 'REAL_CLAUDE_TOOL'); report.allowedWrite = true
  assert.equal(report.approvals, 2)
  report.retention = await verifyNativeRetention({ command, cwd, home: join(home, 'kona'), agentId: 'claude', model: 'claude-sonnet-4-5', env, turns: [
    { prepare: () => { mode = 'blocks' }, prompt: 'Protocol fixture: remember FIXTURE_TOKEN; return the prepared two blocks.', expected: ['FIRST_BLOCK', 'SECOND_BLOCK'] },
    { prepare: () => { mode = 'resume' }, prompt: 'Return the token from our earlier conversation.', expected: ['FIXTURE_TOKEN'] },
  ] })
  report.passed = true
  console.log(JSON.stringify(report))
} finally {
  clearTimeout(timer); driver?.dispose(); await driver?.process.closed; await new Promise(resolve => server.close(resolve))
  mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/claude-runtime-fixture.json', JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
