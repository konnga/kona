#!/usr/bin/env node
// Explicit ACP protocol fixture. No model or vendor session store.
import { createInterface } from 'node:readline'
import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
if (process.argv.includes('--version')) { console.log('acp-history-fixture'); process.exit(0) }
const config = JSON.parse(readFileSync(join(process.cwd(), '.acp-history-fixture.json'), 'utf8'))
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), params = frame.params ?? {}
  appendFileSync(join(process.cwd(), '.acp-history-calls.jsonl'), JSON.stringify(frame) + '\n')
  if (!frame.method || frame.id === undefined) continue
  const reply = result => send({ jsonrpc: '2.0', id: frame.id, result })
  if (frame.method === 'initialize') reply({ protocolVersion: 1, agentCapabilities: { loadSession: !config.noLoad, sessionCapabilities: { list: {}, ...(config.resume ? { resume: {} } : {}) } } })
  else if (frame.method === 'session/list') reply({ sessions: config.sessions, nextCursor: null })
  else if (frame.method === 'session/resume') reply({ sessionId: config.resumedId ?? params.sessionId })
  else if (frame.method === 'session/load') {
    for (const update of config.updates ?? []) send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: params.sessionId, update } })
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'unrelated', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'must not appear' } } } })
    send({ jsonrpc: '2.0', id: 'old-permission', method: 'session/request_permission', params: { sessionId: params.sessionId, options: [{ kind: 'allow_once', optionId: 'allow' }] } })
    setTimeout(() => reply({ sessionId: params.sessionId }), 20)
  } else send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Unexpected execution request' } })
}
