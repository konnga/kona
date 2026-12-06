#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { readFileSync, appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
if (process.argv.includes('--version')) { console.log('1.0.0'); process.exit(0) }
const root = dirname(process.argv[1]), mode = () => existsSync(join(root, 'mode')) ? readFileSync(join(root, 'mode'), 'utf8') : 'success'
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line)
  appendFileSync(join(root, 'calls.jsonl'), JSON.stringify({ frame, args: process.argv.slice(2), cwd: process.cwd() }) + '\n')
  if (frame.type === 'control_request' && frame.request?.subtype === 'initialize') {
    if (mode() === 'init-fail') { send({ type: 'control_response', response: { subtype: 'error', request_id: frame.request_id, error: 'SYNTHETIC_CREDENTIAL_MUST_NOT_LEAK' } }); continue }
    send({ type: 'control_response', response: { subtype: 'success', request_id: frame.request_id, response: {} } })
  }
  if (frame.type === 'control_response') {
    if (frame.response?.response?.behavior === 'allow') writeFileSync(join(root, 'unauthorized'), 'bad')
    continue
  }
  if (frame.type !== 'user') continue
  const current = mode()
  if (current === 'hold') continue
  if (current === 'tool') {
    send({ type: 'control_request', request_id: 'write', request: { subtype: 'can_use_tool', tool_name: 'Write', input: { file_path: 'never.txt', content: 'do not write' } } }); continue
  }
  const expected = /KONA_CHECK_[a-f0-9]+/.exec(frame.message.content)?.[0]
  const text = current === 'success' ? expected : current === 'error' ? 'SYNTHETIC_CREDENTIAL_MUST_NOT_LEAK' : 'wrong response'
  send({ type: 'assistant', message: { id: 'answer', content: [{ type: 'text', text }] } })
  if (current === 'partial') continue
  send({ type: 'result', is_error: current === 'error', result: text })
}
