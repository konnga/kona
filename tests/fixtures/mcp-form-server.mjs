// Minimal local MCP server exercising elicitation through a real Codex runtime.
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
import { mcpFormSchema } from './mcp-form-schema.mjs'
const pending = new Map()
let counter = 0
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line)
  const reply = result => send({ jsonrpc: '2.0', id: frame.id, result })
  if (!frame.method) {
    const callId = pending.get(frame.id)
    if (callId !== undefined) {
      pending.delete(frame.id)
      const result = frame.result ?? { action: 'error' }
      appendFileSync(process.env.KONA_MCP_RESULT, JSON.stringify(result) + '\n')
      send({ jsonrpc: '2.0', id: callId, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } })
    }
  } else if (frame.method === 'initialize') reply({ protocolVersion: frame.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'kona-elicitation-fixture', version: '1.0.0' } })
  else if (frame.method === 'tools/list') reply({ tools: [{ name: 'collect_info', description: 'Local integration test form, no file or external effects.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } }] })
  else if (frame.method === 'tools/call') {
    const id = `elicitation-${++counter}`; pending.set(id, frame.id)
    send({ jsonrpc: '2.0', id, method: 'elicitation/create', params: { mode: 'form', message: 'Local integration test: provide the prepared structured values.', requestedSchema: mcpFormSchema } })
  } else if (frame.method === 'ping') reply({})
  else if (frame.id !== undefined) send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Not implemented by local MCP fixture' } })
}
