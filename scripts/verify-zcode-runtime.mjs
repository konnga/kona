// Real ZCode runtime through the selected launcher; deterministic local model.
// Native configuration, credentials, storage and all file effects use temp paths.
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { ZcodeDriver } from '../src/service/agents/zcode.ts'
import { ZcodeHistory } from '../src/service/agents/zcode-history.ts'
import { ZcodeFrames } from '../src/service/agents/zcode-frames.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { verifyNativeRetention } from './verification/native-retention.mjs'

const command = await findExecutable(process.env.KONA_ZCODE_BINARY || resolve('.verification/runtimes/node_modules/.bin/zcode'))
if (!command) throw new Error('An installed ZCode runtime is required')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-zcode-runtime-'))), cwd = join(home, 'project'), config = join(home, 'config')
mkdirSync(cwd); mkdirSync(config)
const report = { date: new Date().toISOString(), runtime: 'real ZCode via selected launcher; community distribution by default', model: 'local deterministic Chat Completions fixture; no cloud model', blocks: false, nativeResume: false, nativeHistory: false, deniedWrite: false, allowedWrite: false, stoppedPermission: false, requests: 0, approvals: 0, stage: '', serverFailed: false, updates: [], passed: false }
let mode = 'blocks', allowed = false, file = '', nativeId = '', driver, reader, timer, failure, items = new Map(), pendingId = ''
const server = createServer(async (req, res) => {
  try {
    if (req.url !== '/v1/chat/completions') { res.writeHead(404); res.end('{}'); return }
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString()), conversation = body.messages ?? []
    report.requests++; assert.equal(body.model, 'fixture-model')
    assert.equal(req.headers.authorization, 'Bearer SYNTHETIC_ZCODE_LOCAL_KEY')
    const hasTool = conversation.some(message => message.role === 'tool')
    let output, tool
    if (mode === 'blocks') output = ['FIRST_ZCODE_BLOCK', '\nSECOND_ZCODE_BLOCK']
    else if (mode === 'resume') output = [JSON.stringify(conversation).includes('remember ZCODE_FIXTURE_TOKEN') ? 'ZCODE_FIXTURE_TOKEN' : 'MISSING_CONTEXT']
    else if (hasTool) output = ['ZCODE_WRITE_FINISHED']
    else {
      tool = body.tools?.map(tool => tool.function).find(tool => /^(write|write_file)$/i.test(tool.name))
      assert(tool, 'The real write tool must be advertised')
      const properties = tool.parameters?.properties ?? {}, pathKey = 'file_path' in properties ? 'file_path' : 'path'
      assert(pathKey in properties && 'content' in properties, 'Expected native write arguments')
      tool = { name: tool.name, arguments: JSON.stringify({ [pathKey]: file, content: 'REAL_ZCODE_TOOL' }) }
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: 'kona-fixture-completion', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason }], ...(finish_reason ? { usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } } : {}) })}\n\n`)
    event({ role: 'assistant', content: '' })
    if (tool) event({ tool_calls: [{ index: 0, id: 'call_zcode_write', type: 'function', function: tool }] })
    else for (const text of output) event({ content: text })
    event({}, tool ? 'tool_calls' : 'stop'); res.end('data: [DONE]\n\n')
  } catch (error) { failure = error; report.serverFailed = true; res.writeHead(500); res.end('{}') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const provider = { schemaVersion: 1, config: {
  providerConfigRules: { providerRules: [{ providerId: 'kona-fixture', providerName: 'Kona local fixture', enabled: true, config: { group: 'standard-personal', access: { type: 'api-key', apiKey: 'SYNTHETIC_ZCODE_LOCAL_KEY' }, api: { type: 'openai-chat-completions', baseUrl: `http://127.0.0.1:${server.address().port}/v1` }, personalModelIds: ['fixture-model'] } }] },
  modelConfigRules: { providerModelRules: [{ providerId: 'kona-fixture', modelId: 'fixture-model', config: { enabled: true, properties: { contextWindow: 200000, inputFormat: { supportsText: true, supportsImage: false, supportsVideo: false, supportsAudio: false, supportsPdf: false }, outputFormat: { supportsText: true }, supportsToolCall: true, supportsJsonSchemaOutput: false, supportsNativeWebSearch: false, supportsMidConversationSystem: false, requiresMfjsToolSchema: false }, optionSpecs: { maxOutputTokens: { max: 4096, map: '{"max_tokens": maxOutputTokens}' }, reasoningLevel: { values: ['disabled'], map: '{}' } } } }], manualProviderModelRules: [] },
  defaultModelSelection: { providerId: 'kona-fixture', modelId: 'fixture-model', options: { reasoningLevel: 'disabled' } },
} }
const env = { ZCODE_DATA_BASE_DIR: join(home, 'data'), ZCODE_CLI_SETTINGS_FILE: join(config, 'setting.json'), ZCODE_CLI_CREDENTIALS_FILE: join(config, 'credentials.json'), ZCODE_SESSION_DB_PATH: join(config, 'sessions.sqlite'), ZCODE_PERSONAL_PROVIDER_CONFIG_FILE: join(config, 'providers.json'), ZCODE_MODEL_RETRY_MAX_RETRIES: '0' }
writeFileSync(env.ZCODE_PERSONAL_PROVIDER_CONFIG_FILE, JSON.stringify(provider))
writeFileSync(env.ZCODE_CLI_SETTINGS_FILE, JSON.stringify({ permission: { mode: 'build', allowedTools: [], disallowedTools: [], autoApproveHighRisk: false }, storage: { dir: join(home, 'data'), sessionDbPath: env.ZCODE_SESSION_DB_PATH }, mcp: { servers: {} }, hooks: { enabled: false }, memory: { autoConsolidate: false } }))
async function run(text, resume = null) {
  items = new Map(); pendingId = ''; report.stage = mode
  driver = new ZcodeDriver({ command, cwd, nativeId: resume, model: 'kona-fixture/fixture-model', env }, event => {
    if (event.type === 'native') nativeId = event.id
    else {
      items.set(event.item.key, event.item)
      if (event.item.state === 'pending') {
        report.approvals++; pendingId = event.item.requestId
        if (mode === 'stop') void driver.stop().catch(error => { failure = error; driver.dispose() })
        else driver.answer({ sessionId: 'verification', requestId: pendingId, allowed: allowed && event.item.kind === 'approval' })
      }
    }
  })
  const frames = new ZcodeFrames()
  driver.process.on('frame', value => {
    if (value.method !== 'v4/conversation/frame') return
    const frame = frames.take(value.params)
    if (!frame) return
    for (const delta of frame.payload?.deltas ?? []) {
      report.updates.push({ op: delta.op, rowId: delta.row?.rowId, rowKind: delta.row?.kind, state: delta.row?.state, phase: delta.patch?.control?.phase })
      if (report.updates.length > 20) report.updates.shift()
    }
  })
  timer = setTimeout(() => driver.dispose(), 30000)
  try { await driver.ready(); await driver.prompt(text); if (failure) throw failure }
  catch (error) { console.log(JSON.stringify({ stage: report.stage, requests: report.requests, serverFailed: report.serverFailed, items: [...items.values()].map(item => ({ kind: item.kind, state: item.state, bytes: item.text.length })), updates: report.updates })); throw error }
  finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
}
try {
  await run('Protocol fixture: remember ZCODE_FIXTURE_TOKEN and return the two prepared blocks.')
  const text = [...items.values()].filter(item => item.kind === 'assistant').map(item => item.text).join('\n')
  assert(text.includes('FIRST_ZCODE_BLOCK') && text.includes('SECOND_ZCODE_BLOCK')); report.blocks = true
  const original = nativeId; mode = 'resume'; await run('Return the token from the earlier conversation.', original)
  assert.equal(nativeId, original); assert([...items.values()].some(item => item.text === 'ZCODE_FIXTURE_TOKEN')); report.nativeResume = true
  reader = new ZcodeHistory(command, cwd, env)
  const page = await reader.read(nativeId)
  assert(page.items.some(item => item.kind === 'assistant' && item.text.includes('FIRST_ZCODE_BLOCK')))
  assert(page.items.some(item => item.kind === 'assistant' && item.text === 'ZCODE_FIXTURE_TOKEN')); report.nativeHistory = true
  await reader.close(); reader = null
  mode = 'write'; allowed = false; file = join(cwd, 'denied.txt')
  await run('Protocol fixture: request one write and finish after its result.'); assert(pendingId); assert(!existsSync(file)); report.deniedWrite = true
  allowed = true; file = join(cwd, 'allowed.txt')
  await run('Protocol fixture: request one write and finish after its result.'); assert(pendingId); assert.equal(readFileSync(file, 'utf8'), 'REAL_ZCODE_TOOL'); report.allowedWrite = true
  mode = 'stop'; file = join(cwd, 'stopped.txt')
  await run('Protocol fixture: request one write; Kona will stop while permission is pending.'); assert(pendingId); assert(!existsSync(file))
  assert.throws(() => driver.answer({ sessionId: 'verification', requestId: pendingId, allowed: true }), /过期/); report.stoppedPermission = true
  assert.equal(report.approvals, 3)
  report.retention = await verifyNativeRetention({ command, cwd, home: join(home, 'kona'), agentId: 'zcode', model: 'kona-fixture/fixture-model', env, turns: [
    { prepare: () => { mode = 'blocks' }, prompt: 'Protocol fixture: remember ZCODE_FIXTURE_TOKEN and return the two prepared blocks.', expected: ['FIRST_ZCODE_BLOCK', 'SECOND_ZCODE_BLOCK'] },
    { prepare: () => { mode = 'resume' }, prompt: 'Return the token from the earlier conversation.', expected: ['ZCODE_FIXTURE_TOKEN'] },
  ] })
  if (failure) throw failure
  report.passed = true
  console.log('PASS: real ZCode with local model fixture, native resume/history, actual write denial/allow and stopped permission. No cloud model called.')
} finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed; await reader?.close()
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/zcode-runtime-fixture.json', JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
