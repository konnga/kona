#!/usr/bin/env node
// Protocol/UI fixture only. No vendor account, model request or real tool execution.
import { createInterface } from 'node:readline'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
if (process.argv.includes('--version')) { console.log('conversation-stream-fixture 1'); process.exit(0) }
const acp = process.argv.includes('acp'), cwd = process.cwd(), saved = join(cwd, '.conversation-stream.json'), release = join(cwd, '.conversation-release')
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
const note = (method, params) => send({ jsonrpc: '2.0', method, params })
const config = () => { try { return JSON.parse(readFileSync(saved, 'utf8')) } catch { return { turns: [], count: 0 } } }
const store = value => writeFileSync(saved, JSON.stringify(value))
const thread = { id: 'stream-native', cwd, name: '流式会话', preview: '', createdAt: 1796572800, updatedAt: 1796572800, status: { type: 'idle' } }
let active, timer
function update(value) { note('session/update', { sessionId: thread.id, update: value }) }
function item(method, value) { note(method, { threadId: thread.id, turnId: active.id, item: value }) }
function complete(status) {
  clearInterval(timer)
  if (!active) return
  const run = active
  if (status === 'completed') {
    if (acp) {
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'read', status: 'completed', rawOutput: 'FIRST_OUTPUT\nFINAL_OUTPUT' })
      update({ sessionUpdate: 'agent_message_chunk', messageId: 'final', content: { type: 'text', text: 'FINAL_REPLY' } })
    } else {
      item('item/completed', { id: 'read', type: 'commandExecution', command: 'cat src/example.ts', aggregatedOutput: 'FIRST_OUTPUT\nFINAL_OUTPUT', status: 'completed', exitCode: 0 })
      item('item/completed', { id: 'final', type: 'agentMessage', text: 'FINAL_REPLY' })
    }
  }
  if (acp) send({ id: run.request, result: { stopReason: status === 'completed' ? 'end_turn' : status === 'cancelled' ? 'cancelled' : 'max_tokens' } })
  else note('turn/completed', { threadId: thread.id, turn: { id: run.id, status: status === 'cancelled' ? 'interrupted' : status, error: status === 'failed' ? { message: 'fixture failure' } : null } })
  const data = config(); data.turns.push({ id: run.id, prompt: run.prompt, status, at: Date.now() }); store(data)
  active = null
}
function begin(request, prompt) {
  const data = config(); data.count++; store(data)
  active = { id: `round-${data.count}`, request, prompt, at: Date.now() }
  const progress = Array.from({ length: 65 }, (_, i) => `进度第 ${i + 1} 行`).join('\n\n')
  if (!acp) { send({ id: request, result: { turn: { id: active.id, status: 'inProgress' } } }); note('turn/started', { threadId: thread.id, turn: { id: active.id } }) }
  if (acp) {
    update({ sessionUpdate: 'agent_message_chunk', messageId: 'progress', content: { type: 'text', text: progress } })
    update({ sessionUpdate: 'tool_call', toolCallId: 'read', title: 'cat src/example.ts', rawInput: { command: 'cat src/example.ts' }, status: 'in_progress' })
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'read', rawOutput: 'FIRST_OUTPUT' })
  } else {
    item('item/completed', { id: 'progress', type: 'agentMessage', text: progress })
    item('item/started', { id: 'read', type: 'commandExecution', command: 'cat src/example.ts', status: 'inProgress' })
    note('item/commandExecution/outputDelta', { threadId: thread.id, turnId: active.id, itemId: 'read', delta: 'FIRST_OUTPUT' })
  }
  timer = setInterval(() => {
    if (!active) return clearInterval(timer)
    if (!existsSync(release)) return
    const action = readFileSync(release, 'utf8')
    if (action === 'progress') {
      if (active.progressed) return; active.progressed = true
      if (acp) update({ sessionUpdate: 'tool_call_update', toolCallId: 'read', rawOutput: 'FIRST_OUTPUT\nMORE_OUTPUT' })
      else note('item/commandExecution/outputDelta', { threadId: thread.id, turnId: active.id, itemId: 'read', delta: '\nMORE_OUTPUT' })
    } else if (action === 'complete') complete('completed')
    else if (action === 'fail') complete('failed')
  }, 40)
}
function history() {
  return config().turns.flatMap(turn => [
    { turnId: turn.id, startedAtMs: turn.at, item: { id: `${turn.id}-user`, type: 'userMessage', content: [{ type: 'text', text: turn.prompt }] } },
    { turnId: turn.id, startedAtMs: turn.at, item: { id: 'progress', type: 'agentMessage', text: Array.from({ length: 65 }, (_, i) => `进度第 ${i + 1} 行`).join('\n\n') } },
    { turnId: turn.id, startedAtMs: turn.at, item: { id: 'read', type: 'commandExecution', command: 'cat src/example.ts', aggregatedOutput: 'FIRST_OUTPUT\nFINAL_OUTPUT', status: 'completed', exitCode: 0 } },
    { turnId: turn.id, startedAtMs: turn.at, item: { id: 'final', type: 'agentMessage', text: 'FINAL_REPLY' } },
  ])
}
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), p = frame.params ?? {}
  appendFileSync(join(cwd, '.conversation-calls.jsonl'), JSON.stringify(frame) + '\n')
  const reply = result => send({ id: frame.id, result })
  if (frame.method === 'initialize') reply(acp ? { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { list: {}, resume: {}, close: {} } } } : {})
  else if (frame.method === 'account/read') reply({ requiresOpenaiAuth: false, account: { type: 'apiKey' } })
  else if (frame.method === 'account/rateLimits/read') reply({ rateLimits: {} })
  else if (['thread/start', 'thread/resume'].includes(frame.method)) reply({ thread })
  else if (['session/new', 'session/resume'].includes(frame.method)) reply({ sessionId: thread.id })
  else if (frame.method === 'session/close') reply({})
  else if (frame.method === 'turn/start') begin(frame.id, p.input[0].text)
  else if (frame.method === 'session/prompt') begin(frame.id, p.prompt[0].text)
  else if (frame.method === 'turn/interrupt') { reply({}); complete('cancelled') }
  else if (frame.method === 'session/cancel') complete('cancelled')
  else if (frame.method === 'thread/list') reply({ data: [thread], nextCursor: null })
  else if (frame.method === 'thread/read') reply({ thread })
  else if (frame.method === 'thread/items/list') reply({ data: history().reverse(), nextCursor: null })
  else if (frame.method === 'session/list') reply({ sessions: [{ sessionId: thread.id, cwd, title: thread.name, updatedAt: new Date().toISOString() }], nextCursor: null })
  else if (frame.method === 'session/load') {
    for (const turn of config().turns) {
      update({ sessionUpdate: 'user_message_chunk', messageId: `${turn.id}-user`, content: { type: 'text', text: turn.prompt } })
      update({ sessionUpdate: 'tool_call', toolCallId: `${turn.id}-read`, title: 'cat src/example.ts', rawInput: { command: 'cat src/example.ts' } })
      update({ sessionUpdate: 'tool_call_update', toolCallId: `${turn.id}-read`, status: 'completed', rawOutput: 'FIRST_OUTPUT\nFINAL_OUTPUT' })
      update({ sessionUpdate: 'agent_message_chunk', messageId: `${turn.id}-final`, content: { type: 'text', text: 'FINAL_REPLY' } })
    }
    reply({})
  } else if (frame.id !== undefined) reply({})
}
