// Real Codex, local MCP service and local Responses model. No cloud model or
// user account/config writes. Answers are predetermined synthetic test values.
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readFile, writeFile, chmod, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const root = fileURLToPath(new URL('..', import.meta.url)), executable = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!executable) throw new Error('Installed Codex required')
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-mcp-form-'))), cwd = join(home, 'project'), log = join(home, 'mcp-results.jsonl'), command = join(home, 'codex-local-mcp')
await mkdir(cwd)
let driver, timer, failure, requests = 0, forms = 0, allowed = false
const report = { date: new Date().toISOString(), environment: 'real Codex runtime + local stdio MCP service + local Responses model fixture; no cloud model', accepted: false, declined: false, passed: false }
const values = { name: 'Kona', count: 3, confirm: false, region: 'cn-south', formats: ['md', 'txt'], note: 'synthetic answer' }
const server = createServer(async (req, res) => {
  try {
    if (!req.url?.startsWith('/v1/responses')) { res.writeHead(404); res.end('{}'); return }
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    let bytes = Buffer.concat(chunks); if (req.headers['content-encoding'] === 'zstd') bytes = zstdDecompressSync(bytes)
    const body = JSON.parse(bytes.toString()), result = body.input?.some(item => item.type === 'function_call_output')
    requests++
    const namespace = body.tools?.find(tool => tool.type === 'namespace' && tool.name?.includes('kona_forms'))
    const tool = namespace?.tools?.find(tool => tool.name === 'collect_info') ?? body.tools?.find(tool => typeof tool.name === 'string' && tool.name.includes('collect_info'))
    if (!result) assert(tool, 'Test MCP tool must be advertised by the real runtime')
    const item = result ? { type: 'message', id: 'msg_form', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'FORM_RESULT_RECEIVED', annotations: [] }] } : { type: 'function_call', id: 'fc_form', call_id: 'call_form', name: tool.name, ...(namespace ? { namespace: namespace.name } : {}), arguments: '{}' }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = value => res.write(`event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`)
    event({ type: 'response.created', response: { id: 'resp_form', object: 'response', status: 'in_progress', output: [] } })
    event({ type: 'response.output_item.added', output_index: 0, item: result ? { ...item, content: [] } : { ...item, arguments: '' } })
    if (result) event({ type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: 'FORM_RESULT_RECEIVED' })
    else event({ type: 'response.function_call_arguments.delta', item_id: item.id, output_index: 0, delta: '{}' })
    event({ type: 'response.output_item.done', output_index: 0, item })
    event({ type: 'response.completed', response: { id: 'resp_form', object: 'response', status: 'completed', output: [item], usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 } } }); res.end()
  } catch (error) { failure = error; res.writeHead(500); res.end('{}') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
const config = [
  'model="kona-local-form"', 'model_provider="kona-local"',
  'model_providers.kona-local.name="Kona form fixture"',
  `model_providers.kona-local.base_url="http://127.0.0.1:${server.address().port}/v1"`,
  'model_providers.kona-local.wire_api="responses"', 'model_providers.kona-local.requires_openai_auth=false',
  'model_providers.kona-local.request_max_retries=0', 'model_providers.kona-local.stream_max_retries=0',
  `mcp_servers.kona_forms.command=${JSON.stringify(process.execPath)}`,
  `mcp_servers.kona_forms.args=${JSON.stringify([join(root, 'tests/fixtures/mcp-form-server.mjs')])}`,
  `mcp_servers.kona_forms.env={KONA_MCP_RESULT=${JSON.stringify(log)}}`,
  'mcp_servers.kona_forms.enabled=true', 'mcp_servers.computer-use.enabled=false',
]
await writeFile(command, '#!/bin/sh\nexec ' + quote(executable) + ' ' + config.map(value => '-c ' + quote(value)).join(' ') + ' "$@"\n'); await chmod(command, 0o755)
try {
  for (const permit of [true, false]) {
    allowed = permit; const before = forms; let reply = ''
    driver = new CodexDriver({ command, cwd, nativeId: null, model: 'kona-local-form', probe: true }, event => {
      if (event.type !== 'item') return
      if (event.item.kind === 'assistant') reply = event.item.text
      if (event.item.state !== 'pending') return
      if (!event.item.form) { driver.answer({ sessionId: 'test', requestId: event.item.requestId, allowed: false }); return }
      forms++
      if (event.item.form.server !== 'kona_forms') { failure = new Error('Unexpected MCP server'); driver.stop(); return }
      driver.answer({ sessionId: 'test', requestId: event.item.requestId, allowed, formValues: values })
    })
    timer = setTimeout(() => driver.dispose(), 30000)
    try {
      await driver.ready()
      const status = await driver.process.request('mcpServerStatus/list', { serverName: 'kona_forms' })
      assert(status.data?.some(server => server.name === 'kona_forms' && server.tools?.collect_info))
      await driver.prompt('Call the local collect_info test tool once, then finish.'); if (failure) throw failure
      assert.equal(forms - before, 1); assert.equal(reply, 'FORM_RESULT_RECEIVED')
      const result = JSON.parse((await readFile(log, 'utf8')).trim().split('\n').at(-1))
      assert.equal(result.action, permit ? 'accept' : 'decline')
      if (permit) { assert.deepEqual(result.content, values); report.accepted = true } else { assert(result.content == null); report.declined = true }
    } finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
  }
  report.passed = true
  console.log('PASS: real Codex forwards MCP form elicitation and returns typed accepted content or explicit decline to the local server.')
} catch (error) { console.log(JSON.stringify({ requests, forms, modelFixtureError: failure?.message })); throw error }
finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  await mkdir(join(root, '.verification'), { recursive: true }); await writeFile(join(root, '.verification/codex-mcp-form-fixture.json'), JSON.stringify({ ...report, requests, forms }, null, 2))
  await rm(home, { recursive: true, force: true })
}
