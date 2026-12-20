#!/usr/bin/env node
// Edge-case stream-json fixture, never a vendor/model substitute in reporting.
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
if (process.argv.includes('--version')) { console.log('claude-protocol-fixture'); process.exit(0) }
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
const permission = (id, path) => ({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: 'Write', input: { file_path: path, content: 'fixture' } } })
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line)
  if (frame.type === 'control_request') send({ type: 'control_response', response: { subtype: 'success', request_id: frame.request_id, response: {} } })
  if (frame.type === 'control_response') appendFileSync(join(process.cwd(), 'decisions.jsonl'), JSON.stringify(frame) + '\n')
  if (frame.type !== 'user') continue
  const text = frame.message.content
  if (text === 'withdraw') {
    send(permission('native-request', 'first.txt')); send(permission('native-request', 'first.txt'))
    setTimeout(() => { send({ type: 'control_cancel_request', request_id: 'native-request' }); send(permission('native-request', 'first.txt')); send({ type: 'system', subtype: 'api_retry', attempt: 1, retry_delay_ms: 1000, error_status: null, error: 'secret-not-for-logs' }) }, 25)
  } else if (text === 'changed') {
    send(permission('reused', 'one.txt'))
    setTimeout(() => send(permission('reused', 'changed.txt')), 25)
  } else if (text === 'done') {
    send(permission('last-request', 'last.txt'))
    setTimeout(() => send({ type: 'result', is_error: false, result: 'DONE' }), 25)
  } else if (text === 'identity') {
    send({ type: 'system', subtype: 'init', session_id: 'original' })
    send({ type: 'assistant', parent_tool_use_id: 'child', session_id: 'child-session', message: { id: 'child-message', content: [{ type: 'text', text: 'Child output' }] } })
    send({ type: 'result', session_id: 'original', is_error: false, result: 'DONE' })
  } else if (text === 'wrong-identity') {
    send({ type: 'system', subtype: 'init', session_id: 'unexpected-other' })
  } else if (text === 'context-long' || text === 'context-short') {
    const model = text === 'context-long' ? 'gateway[1m]' : 'gateway'
    send({ type: 'system', subtype: 'init', model })
    send({ type: 'assistant', message: {
      id: 'gateway-message', model: 'provider-deployment',
      usage: { input_tokens: 6, cache_read_input_tokens: 940, output_tokens: 5 },
      content: [{ type: 'text', text: 'Gateway reply' }],
    } })
    send({ type: 'result', is_error: false, modelUsage: {
      'gateway[1m]': { contextWindow: 1_000_000 },
      gateway: { contextWindow: 640_000 },
    } })
  } else if (text === 'context-single-alias') {
    send({ type: 'system', subtype: 'init', model: 'custom-alias' })
    send({ type: 'assistant', message: {
      id: 'alias-message', model: 'provider-deployment',
      usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 5 },
      content: [{ type: 'text', text: 'Alias reply' }],
    } })
    send({ type: 'result', is_error: false, modelUsage: {
      'normalized-provider-id': { contextWindow: 512_000 },
    } })
  }
}
