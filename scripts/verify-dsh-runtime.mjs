// Real installed DeepSeek Harness with a local Messages-compatible model fixture.
// Uses an isolated DSH_HOME and temporary project; no cloud model or user secrets.
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, existsSync, readFileSync, realpathSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { AcpDriver } from '../src/service/agents/acp.ts'
import { DshHistory } from '../src/service/agents/dsh-history.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const command = await findExecutable(process.env.KONA_DSH_BINARY || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')
if (!command) throw new Error('Installed DeepSeek Harness is required')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-runtime-'))), cwd = join(home, 'project'), outside = join(home, 'outside'), nativeHome = join(home, 'native')
mkdirSync(cwd); mkdirSync(outside)
const report = { date: new Date().toISOString(), cli: 'real installed DeepSeek Harness', model: 'local deterministic Messages fixture, not cloud model', blocks: false, nativeResume: false, deniedWrite: false, allowedWrite: false, stoppedApproval: false, nativeHistory: false, requests: 0, approvals: 0, passed: false }
let mode = 'blocks', allowed = false, nativeId = '', driver, timer, history, failure, replies = new Map(), approvedRequest = '', proof = ''
const server = createServer(async (req, res) => {
  try {
    if (req.url !== '/v1/messages') { res.writeHead(404); res.end('{}'); return }
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString()), messages = body.messages ?? []
    report.requests++
    assert.equal(req.headers['x-api-key'], 'fixture-only-not-a-real-key')
    const hasTool = messages.some(message => Array.isArray(message.content) && message.content.some(block => block.type === 'tool_result'))
    const content = mode === 'blocks' ? [{ type: 'text', text: 'FIRST_DSH_BLOCK' }, { type: 'text', text: 'SECOND_DSH_BLOCK' }]
      : mode === 'resume' ? [{ type: 'text', text: JSON.stringify(messages).includes('remember DSH_FIXTURE_TOKEN') ? 'DSH_FIXTURE_TOKEN' : 'MISSING_CONTEXT' }]
      : hasTool ? [{ type: 'text', text: 'DSH_WRITE_FINISHED' }]
      : [{ type: 'tool_use', id: 'toolu_dsh_fixture', name: 'write', input: { file_path: proof, content: 'REAL_DSH_TOOL', sandbox_permissions: 'danger-full-access', justification: '允许测试在临时项目外写入验证文件。' } }]
    if (content[0]?.type === 'tool_use') assert(body.tools?.some(tool => tool.name === 'write'), 'Real DSH write tool must be advertised')
    const stopReason = content[0]?.type === 'tool_use' ? 'tool_use' : 'end_turn'
    const message = { id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
    event({ type: 'message_start', message })
    content.forEach((block, index) => {
      event({ type: 'content_block_start', index, content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} } })
      event({ type: 'content_block_delta', index, delta: block.type === 'text' ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
      event({ type: 'content_block_stop', index })
    })
    event({ type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } }); event({ type: 'message_stop' }); res.end()
  } catch (error) { failure = error; res.writeHead(500); res.end('{}') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const env = { DSH_HOME: nativeHome, DEEPSEEK_API_KEY: 'fixture-only-not-a-real-key', DEEPSEEK_BASE_URL: `http://127.0.0.1:${server.address().port}` }
async function run(text, resume = null) {
  replies = new Map(); approvedRequest = ''
  driver = new AcpDriver({ command, cwd, nativeId: resume, model: '', env }, event => {
    if (event.type === 'native') nativeId = event.id
    if (event.type !== 'item') return
    replies.set(event.item.key, event.item)
    if (event.item.kind === 'approval' && event.item.state === 'pending') {
      report.approvals++; approvedRequest = event.item.requestId
      if (mode === 'stop') void driver.stop().catch(error => { failure = error; driver.dispose() })
      else driver.answer({ sessionId: 'test', requestId: approvedRequest, allowed })
    }
  })
  timer = setTimeout(() => driver.dispose(), 30000)
  try { await driver.ready(); await driver.prompt(text); if (failure) throw failure }
  finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
}
try {
  await run('Protocol fixture: remember DSH_FIXTURE_TOKEN; return the prepared two blocks.')
  const blockText = [...replies.values()].filter(item => item.kind === 'assistant').map(item => item.text).join('\n')
  assert(blockText.includes('FIRST_DSH_BLOCK') && blockText.includes('SECOND_DSH_BLOCK')); report.blocks = true
  const previousId = nativeId
  mode = 'resume'; await run('Return the token from the earlier conversation.', previousId)
  assert.equal(nativeId, previousId); assert([...replies.values()].some(item => item.text === 'DSH_FIXTURE_TOKEN')); report.nativeResume = true
  history = new DshHistory(command, cwd, env)
  let page = await history.read(nativeId), items = [...page.items]
  while (page.nextCursor) { page = await history.read(nativeId, page.nextCursor); items.unshift(...page.items) }
  assert(items.some(item => item.text.includes('DSH_FIXTURE_TOKEN'))); assert(items.some(item => item.text.includes('FIRST_DSH_BLOCK'))); report.nativeHistory = true
  await history.close(); history = null
  mode = 'write'; proof = join(outside, 'denied.txt'); allowed = false
  await run('Protocol fixture: request one write outside the workspace and stop after its result.')
  assert(approvedRequest); assert(!existsSync(proof)); report.deniedWrite = true
  proof = join(outside, 'allowed.txt'); allowed = true
  await run('Protocol fixture: request one write outside the workspace and stop after its result.')
  assert(approvedRequest); assert.equal(readFileSync(proof, 'utf8'), 'REAL_DSH_TOOL'); report.allowedWrite = true
  mode = 'stop'; proof = join(outside, 'stopped.txt')
  await run('Protocol fixture: request one write; Kona will stop while permission is pending.')
  assert(approvedRequest); assert(!existsSync(proof)); assert([...replies.values()].some(item => item.kind === 'approval' && item.state === 'expired'))
  assert.throws(() => driver.answer({ sessionId: 'test', requestId: approvedRequest, allowed: true }), /过期/); report.stoppedApproval = true
  assert.equal(report.approvals, 3); report.passed = true
  console.log('PASS: real DSH CLI, local model fixture, native context/history, actual write denial/allow and stopped permission. No cloud model called.')
} finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed; await history?.close()
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/dsh-runtime-fixture.json', JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
