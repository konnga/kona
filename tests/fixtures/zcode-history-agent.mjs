#!/usr/bin/env node
// Strict ZCode cold-history protocol fixture. No execution or real session DB.
import { createInterface } from 'node:readline'
import { readFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
if (process.argv.includes('--version')) { console.log('zcode-history-fixture'); process.exit(0) }
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line)
  if ('jsonrpc' in frame) { process.exitCode = 4; break }
  appendFileSync(join(process.cwd(), '.zcode-history-calls.jsonl'), JSON.stringify(frame) + '\n')
  if (!frame.method || frame.id === undefined) continue
  const config = JSON.parse(readFileSync(join(process.cwd(), '.zcode-history-fixture.json'), 'utf8')), params = frame.params ?? {}
  if (frame.method === 'session/list') send({ id: frame.id, result: { sessions: params.sessionIds ? config.sessions.filter(s => params.sessionIds.includes(s.sessionId)) : config.sessions } })
  else if (frame.method === 'session/messages') {
    if (params.direction !== 'forward') { send({ id: frame.id, error: { code: -32602, message: 'Only cold forward reads are allowed' } }); continue }
    const messages = config.messages[params.sessionId] ?? [], start = params.afterMessageId ? messages.findIndex(m => m.info.messageId === params.afterMessageId) + 1 : 0
    send({ id: frame.id, result: { messages: messages.slice(config.repeat ? 0 : start, (config.repeat ? 0 : start) + params.limit) } })
  } else send({ id: frame.id, error: { code: -32601, message: 'Unexpected execution request' } })
}
