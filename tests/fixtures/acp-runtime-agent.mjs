#!/usr/bin/env node
// ACP protocol fixture only. Captures permissions and returns synthetic updates.
import { createInterface } from 'node:readline'
import { readFileSync, appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
if (process.argv.includes('--version')) { console.log('acp-runtime-fixture'); process.exit(0) }
const config = JSON.parse(readFileSync(join(process.cwd(), '.acp-runtime-fixture.json'), 'utf8'))
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
const sessionId = 'native-test'
let promptId
const permission = (id, target = sessionId, path = 'first.txt') => ({ jsonrpc: '2.0', id, method: 'session/request_permission', params: { sessionId: target, toolCall: { toolCallId: 'write-1', title: 'Write file', rawInput: { path } }, options: [{ optionId: 'yes', kind: 'allow_once', name: 'Allow' }, { optionId: 'no', kind: 'reject_once', name: 'Deny' }] } })
for await (const line of createInterface({ input: process.stdin })) {
  const f = JSON.parse(line), p = f.params ?? {}
  appendFileSync(join(process.cwd(), '.acp-runtime-calls.jsonl'), JSON.stringify(f) + '\n')
  const reply = result => send({ jsonrpc: '2.0', id: f.id, result })
  if (!f.method) {
    if (config.scenario === 'approve' && f.id === 'perm') {
      send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: f.result?.outcome?.optionId === 'yes' ? 'allowed' : 'denied' } } } })
      send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn' } })
    }
    continue
  }
  if (f.method === 'initialize') reply({ protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {}, ...(config.close ? { close: {} } : {}) }, loadSession: true } })
  else if (['session/new', 'session/resume', 'session/load'].includes(f.method)) {
    if (config.scenario === 'outside') send(permission('before-turn'))
    reply({ sessionId, ...(config.opened ?? {}) })
  } else if (f.method === 'session/set_config_option') reply({ configOptions: config.noConfirm ? [] : [{ id: p.configId, currentValue: p.value }] })
  else if (f.method === 'session/set_model') reply({})
  else if (f.method === 'session/close') {
    if (config.close !== 'never') setTimeout(() => { writeFileSync(join(process.cwd(), '.native-flushed'), 'persisted'); reply({}) }, 150)
  }
  else if (f.method === 'session/prompt') {
    promptId = f.id
    if (config.scenario === 'approve') { send(permission('perm')); send(permission('perm')) }
    else if (config.scenario === 'withdraw') {
      send(permission('perm'))
      setTimeout(() => send({ jsonrpc: '2.0', method: '$/cancel_request', params: { requestId: 'perm' } }), 25)
    } else if (config.scenario === 'changed') { send(permission('perm')); send(permission('perm', sessionId, 'changed.txt')) }
    else if (config.scenario === 'outside') {
      send(permission('other-turn', 'foreign')); setTimeout(() => reply({ stopReason: 'end_turn' }), 25)
    } else if (config.scenario === 'tool') {
      for (const update of [
        { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read file', rawInput: { path: 'a.txt' }, status: 'in_progress' },
        { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed', rawOutput: 'file contents' },
        { sessionUpdate: 'tool_call_update', toolCallId: 't1', title: 'Read completed' },
      ]) send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } })
      reply({ stopReason: 'end_turn' })
    } else if (config.scenario === 'message-boundaries') {
      for (const update of [
        { sessionUpdate: 'agent_message_chunk', messageId: 'one', content: { type: 'text', text: 'Progress' } },
        { sessionUpdate: 'agent_message_chunk', messageId: 'two', content: { type: 'text', text: 'Final ' } },
        { sessionUpdate: 'agent_message_chunk', messageId: 'two', content: { type: 'text', text: 'answer' } },
      ]) send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } })
      reply({ stopReason: 'end_turn' })
    } else if (config.scenario === 'activity') {
      send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: {
        sessionUpdate: 'tool_call', toolCallId: 'overview-tool', title: '读取 src/navigation.ts',
        status: 'in_progress', rawInput: { path: 'src/navigation.ts', content: 'PRIVATE_TOOL_BODY' },
      } } })
    } else if (config.scenario !== 'hold') reply({ stopReason: config.stopReason ?? 'end_turn' })
  } else if (f.method === 'session/cancel') send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'cancelled' } })
  else send({ jsonrpc: '2.0', id: f.id, error: { code: -32601, message: 'Unexpected fixture request' } })
}
