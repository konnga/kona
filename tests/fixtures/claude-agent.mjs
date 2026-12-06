#!/usr/bin/env node
// Protocol fixture only: no network or actual model. Never used by production discovery.
import { createInterface } from 'node:readline'
import { writeFileSync, appendFileSync } from 'node:fs'
if (process.argv.includes('--version')) { console.log('fixture-claude 1.0'); process.exit(0) }
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
let waiting = false
const result = () => send({ type: 'result', session_id: 'fixture-native', is_error: false, result: '你好，Kona' })
createInterface({ input: process.stdin }).on('line', line => {
  const frame = JSON.parse(line)
  if (process.env.KONA_MODEL_FIXTURE_CALLS) appendFileSync(process.env.KONA_MODEL_FIXTURE_CALLS, JSON.stringify({ args: process.argv.slice(2), frame }) + '\n')
  if (frame.type === 'control_request') {
    send({ type: 'control_response', response: { subtype: 'success', request_id: frame.request_id, response: frame.request.subtype === 'initialize' ? { models: [{ value: 'claude-fixture', displayName: 'Claude Fixture', description: '', token: 'SYNTHETIC_NOT_FOR_UI' }], account: { email: 'synthetic@example.invalid' } } : {} } })
    if (frame.request.subtype === 'interrupt') { waiting = false; result() }
  }
  if (frame.type === 'user') {
    send({ type: 'system', subtype: 'init', session_id: 'fixture-native' })
    waiting = true
    send({ type: 'control_request', request_id: 'native-permission', request: { subtype: 'can_use_tool', tool_name: 'Write', input: { path: 'approved.txt', content: 'approved' } } })
  }
  if (frame.type === 'control_response' && frame.response.request_id === 'native-permission' && waiting) {
    waiting = false
    if (frame.response.response.behavior === 'allow') writeFileSync('approved.txt', 'approved')
    send({ type: 'stream_event', event: { type: 'message_start', message: { id: 'message-1' } } })
    send({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } })
    const bytes = Buffer.from(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '你好，Kona' } } }) + '\n')
    const split = bytes.indexOf(Buffer.from('你')) + 1
    process.stdout.write(bytes.subarray(0, split))
    setTimeout(() => {
      process.stdout.write(bytes.subarray(split))
      send({ type: 'assistant', message: { id: 'message-1', content: [{ type: 'text', text: '你好，Kona' }] } })
      result()
    }, 5)
  }
})
