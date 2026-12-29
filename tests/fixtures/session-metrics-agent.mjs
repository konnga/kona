#!/usr/bin/env node
// Synthetic protocol source used only to verify usage scoping and buffering.
import { createInterface } from 'node:readline'
const send = value => process.stdout.write(JSON.stringify(value) + '\n')
const codex = process.argv.includes('app-server')
const update = (value, foreign = false, old = false) => codex
  ? send({ method: 'thread/tokenUsage/updated', params: { threadId: foreign ? 'foreign' : 'native', turnId: old ? 'old-turn' : 'turn', tokenUsage: { total: { inputTokens: value, outputTokens: 10, totalTokens: value + 10 }, last: { totalTokens: value, outputTokens: 10, reasoningOutputTokens: 3 }, modelContextWindow: 1000 } } })
  : send({ method: 'session/update', params: { sessionId: foreign ? 'foreign' : 'native', update: { sessionUpdate: 'usage_update', used: value, size: 1000 } } })
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), reply = result => send({ id: frame.id, result })
  if (frame.method === 'initialize') reply(codex ? {} : { protocolVersion: 1, agentCapabilities: {} })
  else if (frame.method === 'thread/start' || frame.method === 'session/new') { reply(codex ? { thread: { id: 'native' } } : { sessionId: 'native' }); update(999) }
  else if (frame.method === 'turn/start' || frame.method === 'session/prompt') {
    if (codex) {
      send({ method: 'item/agentMessage/delta', params: { threadId: 'native', turnId: 'turn', itemId: 'message', delta: 'hi' } })
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    update(888, true); if (codex) update(777, false, true); update(100)
    if (codex) { reply({ turn: { id: 'turn' } }); send({ method: 'turn/completed', params: { threadId: 'native', turn: { id: 'turn', status: 'completed' } } }) }
    else reply({ stopReason: 'end_turn' })
    setTimeout(() => update(666), 15)
  }
}
