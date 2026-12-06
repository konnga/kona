// Real Codex app-server and request_permissions tool, deterministic local model.
// Per-process config overrides only; does not replace user config or credentials.
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, chmod, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const executable = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!executable) throw new Error('Installed Codex required')
const root = await realpath(await mkdtemp(join(tmpdir(), 'kona-codex-grants-fixture-'))), cwd = join(root, 'project'), target = join(root, 'read-target.txt'), command = join(root, 'codex-local-model')
await mkdir(cwd); await writeFile(target, 'KONA_PERMISSION_TEST')
let allowed = false, failure, requests = 0, approvals = 0, driver, timer, resultSeen = false
const report = { date: new Date().toISOString(), model: 'real Codex runtime with local Responses fixture; no cloud model', userConfigurationChanged: false, denied: false, allowed: false, passed: false }
const server = createServer(async (req, res) => {
  try {
    if (!req.url?.startsWith('/v1/responses')) { res.writeHead(404); res.end('{}'); return }
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    let bytes = Buffer.concat(chunks)
    if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes)
    const body = JSON.parse(bytes.toString()), result = body.input?.find(item => item.type === 'function_call_output')
    requests++
    if (!result) assert(body.tools?.some(tool => tool.name === 'request_permissions'), 'Native request_permissions tool must be advertised')
    const item = result
      ? { type: 'message', id: 'msg_fixture', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'PERMISSION_RESULT_RECEIVED', annotations: [] }] }
      : { type: 'function_call', id: 'fc_fixture', call_id: 'call_fixture', name: 'request_permissions', arguments: JSON.stringify({ reason: 'Read the single integration-test file for this turn', permissions: { file_system: { read: [target] } } }) }
    if (result) {
      const output = typeof result.output === 'string' ? JSON.parse(result.output) : result.output
      // Inspect only the synthetic tool's structured grant, not any model prompt.
      assert.equal(output.scope, 'turn')
      const paths = output.permissions?.file_system?.read ?? output.permissions?.fileSystem?.read ?? []
      if (allowed) assert(paths.includes(target)); else assert.equal(paths.length, 0)
      resultSeen = true
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
    event({ type: 'response.created', response: { id: 'resp_fixture', object: 'response', status: 'in_progress', output: [] } })
    event({ type: 'response.output_item.added', output_index: 0, item: result ? { ...item, content: [] } : { ...item, arguments: '' } })
    if (result) event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: 'PERMISSION_RESULT_RECEIVED' })
    else event({ type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: item.arguments })
    event({ type: 'response.output_item.done', output_index: 0, item })
    event({ type: 'response.completed', response: { id: 'resp_fixture', object: 'response', status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 } } })
    res.end()
  } catch (error) { failure = error; res.writeHead(500); res.end('{}') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
const config = [
  'features.request_permissions_tool=true', 'mcp_servers={}',
  'model="kona-local-permissions"', 'model_provider="kona-local"',
  'model_providers.kona-local.name="Kona local fixture"',
  `model_providers.kona-local.base_url="http://127.0.0.1:${server.address().port}/v1"`,
  'model_providers.kona-local.wire_api="responses"',
  'model_providers.kona-local.requires_openai_auth=false',
  'model_providers.kona-local.request_max_retries=0',
  'model_providers.kona-local.stream_max_retries=0',
]
await writeFile(command, '#!/bin/sh\nexec ' + quote(executable) + ' ' + config.map(value => '-c ' + quote(value)).join(' ') + ' "$@"\n'); await chmod(command, 0o755)
try {
  for (const permit of [false, true]) {
    allowed = permit; resultSeen = false; const before = approvals
    driver = new CodexDriver({ command, cwd, nativeId: null, model: 'kona-local-permissions', probe: true }, event => {
      if (event.type !== 'item' || event.item.state !== 'pending') return
      approvals++
      const exact = event.item.approval?.duration === 'turn' && event.item.approval.permissions.length === 1 && event.item.approval.permissions[0] === `读取：${JSON.stringify(target)}`
      if (!exact) failure = new Error('Unexpected permission scope')
      driver.answer({ sessionId: 'test', requestId: event.item.requestId, allowed: permit && exact })
    })
    timer = setTimeout(() => driver.dispose(), 30000)
    try { await driver.ready(); await driver.prompt('Local protocol fixture: request the prepared read-only permission once.'); if (failure) throw failure; assert.equal(approvals - before, 1); assert(resultSeen); if (permit) report.allowed = true; else report.denied = true }
    finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
  }
  report.passed = true
  console.log('PASS: real Codex request_permissions tool consumes turn-scoped read grants and empty denials through local model fixture.')
} catch (error) { console.log(JSON.stringify({ requests, approvals, modelFixtureError: failure?.message, resultSeen })); throw error }
finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/codex-extra-permissions-fixture.json', JSON.stringify({ ...report, requests, approvals }, null, 2))
  await rm(root, { recursive: true, force: true })
}
