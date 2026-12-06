#!/usr/bin/env node
// Strict ZCode protocol fixture; separate from real-runtime validation.
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
if (process.argv.includes('--version')) { console.log('zcode fixture 0.18.0'); process.exit(0) }
const sessionId = 'sess_fixture', topic = `conversation/${sessionId}`
let sequence = 0, rowId = 0, pending = null
let currentModel = { providerId: 'fixture', modelId: 'model/one', options: { reasoningLevel: 'high' } }
const write = value => process.stdout.write(JSON.stringify(value) + '\n')
const topicFrame = payload => {
  const fromSeq = sequence; if (payload.kind === 'deltas') sequence++
  write({ method: 'v4/conversation/frame', params: { kind: 'complete', topic, logicalFrameId: String(sequence), frame: { topic, fromSeq, toSeq: sequence, payload } } })
}
function settle(error) {
  topicFrame({ kind: 'deltas', deltas: [
    { op: 'row.upserted', row: { rowId: pending.rowId, kind: 'turnHeader', state: error === 'cancelled' ? 'completedInterrupted' : error ? 'failed' : 'completedSuccess' } },
    { op: 'row.appended', row: { rowId: ++rowId, kind: 'assistantText', state: 'complete', text: error ? '' : '已确认' } },
    { op: 'state.updated', patch: { control: { phase: error === 'cancelled' ? 'completedInterrupted' : error ? 'error' : 'completedSuccess', lastError: error ? { message: error } : null } } },
  ] })
  pending = null
}
createInterface({ input: process.stdin }).on('line', line => {
  const frame = JSON.parse(line), p = frame.params ?? {}
  if (process.env.KONA_MODEL_FIXTURE_CALLS) appendFileSync(process.env.KONA_MODEL_FIXTURE_CALLS, JSON.stringify({ args: process.argv.slice(2), frame }) + '\n')
  if ('jsonrpc' in frame) { write({ id: frame.id, error: { code: -32600, message: 'unexpected jsonrpc' } }); return }
  const reply = result => write({ id: frame.id, result })
  if (frame.method === 'session/create' || frame.method === 'session/resume' || frame.method === 'session/read') reply({ session: { sessionId, mode: 'build' }, settings: { mode: { current: 'build' }, model: { current: currentModel, available: [
    { ref: { providerId: 'fixture', modelId: 'model/one' }, label: 'ZCode Fixture', providerLabel: 'Fixture Provider', reasoning: { levels: [{ value: 'high', label: 'High' }], defaultLevel: 'high' }, apiKey: 'SYNTHETIC_NOT_FOR_UI' },
    { ref: { providerId: 'fixture', modelId: 'disabled' }, label: 'Disabled', disabledReason: 'Unavailable in fixture' },
  ] } } })
  else if (frame.method === 'session/setMode') reply({ accepted: p.mode === 'build' })
  else if (frame.method === 'session/setModel') {
    if (p.model?.options?.reasoningLevel !== 'high') { write({ id: frame.id, error: { message: 'Reasoning level is required' } }); return }
    currentModel = process.env.KONA_ZCODE_IGNORE_MODEL ? { ...p.model, options: { reasoningLevel: 'low' } } : p.model
    reply({ accepted: true })
  }
  else if (frame.method === 'v4/conversation/subscribe') {
    rowId = 10
    topicFrame({ kind: 'snapshot', snapshot: { sessionId, config: { mode: 'build' }, control: { phase: 'completedSuccess' }, rows: { window: [{ rowId: 9, kind: 'assistantText', state: 'complete', text: '旧历史不得重放' }] } } })
    reply({ ack: { logEpoch: 'fixture' } })
  } else if (frame.method === 'session/send') {
    pending = { rowId: ++rowId, failure: p.content === 'fail' }
    topicFrame({ kind: 'deltas', deltas: [{ op: 'row.appended', row: { rowId, kind: 'turnHeader', state: 'running' } }, { op: 'state.updated', patch: { control: { phase: 'running' } } }] })
    if (p.content === 'late-ack') {
      settle(null)
      setTimeout(() => write({ id: frame.id, error: { message: 'late previous acknowledgement' } }), 80)
      return
    }
    reply({ accepted: true })
    if (pending.failure) { settle('fixture provider balance exhausted'); return }
    if (p.content === 'external-stop') { settle('cancelled'); return }
    if (p.content === 'split-end') {
      topicFrame({ kind: 'deltas', deltas: [{ op: 'row.upserted', row: { rowId: pending.rowId, kind: 'turnHeader', state: 'completedSuccess' } }] })
      setTimeout(() => {
        topicFrame({ kind: 'deltas', deltas: [
          { op: 'row.appended', row: { rowId: ++rowId, kind: 'assistantText', state: 'complete', text: 'final output before terminal control' } },
          { op: 'state.updated', patch: { control: { phase: 'completedSuccess' } } },
        ] }); pending = null
      }, 160)
      return
    }
    if (p.content === 'unknown-state') {
      topicFrame({ kind: 'deltas', deltas: [{ op: 'row.upserted', row: { rowId: pending.rowId, kind: 'turnHeader', state: 'unknown' } }] }); return
    }
    write({ id: 'permission', method: 'interaction/requestPermission', params: { sessionId, toolName: 'Write', toolCallId: 'write', input: { path: 'file.txt', content: 'new' }, options: [{ optionId: 'once', kind: 'allow_once', response: { decision: 'allow' } }] } })
  } else if (frame.method === 'session/stop') { reply({ accepted: true }); if (pending) settle('cancelled') }
  else if (frame.id === 'permission' && pending) settle(null)
})
