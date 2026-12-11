import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChatItem } from '../src/shared/protocol.ts'
import { conversationEntries, conversationSearchText } from '../src/renderer/src/conversation-presentation.ts'
import { historyTurns } from '../src/service/agents/native-history.ts'
import { dshHistoryItems } from '../src/service/agents/dsh-history.ts'
import { claudeHistoryItems } from '../src/service/agents/claude-history.ts'
import { piHistoryItems } from '../src/service/agents/pi-history.ts'
import { codexHistoryItem } from '../src/service/agents/codex-history.ts'
import { AcpReplay } from '../src/service/agents/acp-history.ts'

const source = { id: 'session', agentId: 'dsh' as const, cwd: '/project', title: '', createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null }
const item = (id: string, kind: ChatItem['kind'], extra: Partial<ChatItem> = {}): ChatItem => ({ id, sessionId: source.id, runId: '', kind, title: id, text: id, state: 'done', createdAt: 1, ...extra })
const call = (id: string, key: string, extra: Partial<ChatItem> = {}) => item(id, 'tool', { state: 'pending', tool: { id: key, phase: 'call' }, ...extra })
const result = (id: string, key: string, extra: Partial<ChatItem> = {}) => item(id, 'tool', { tool: { id: key, phase: 'result' }, ...extra })

test('presentation pairs interleaved tool results by identity and counts calls without counting thoughts or replies', () => {
  const records = [item('thought', 'thinking'), call('read', 'a'), call('check', 'b'), result('check-result', 'b'), result('read-result', 'a')]
  const original = JSON.stringify(records), entries = conversationEntries(records)
  assert.equal(entries.length, 1)
  const group = entries[0]!
  assert('process' in group)
  assert.equal(group.calls, 2)
  assert.deepEqual(group.process.map(row => row.records.map(record => record.id)), [['thought'], ['read', 'read-result'], ['check', 'check-result']])
  assert.equal(JSON.stringify(records), original, 'display projection cannot mutate raw records')
  const raw = conversationEntries(records, true)
  assert.deepEqual(raw.map(entry => entry.id), records.map(record => record.id))
  assert(raw.every(entry => 'item' in entry && entry.records.length === 1))
})

test('pairing never crosses user/prose/context/permission or session/run boundaries; missing results are not successful calls', () => {
  for (const boundary of [item('new', 'user'), item('reply', 'assistant'), item('context', 'notice', { presentation: 'context' }), item('permission', 'approval', { state: 'pending', requestId: 'r' })]) {
    const entries = conversationEntries([call('a', 'same'), boundary, result('b', 'same')])
    assert.equal(entries.length, 3)
    assert(entries.every(entry => 'item' in entry && entry.records.length === 1))
    assert.equal('item' in entries[0]! && entries[0]!.item.state, 'pending')
  }
  for (const extra of [{ runId: 'another' }, { turnId: 'another' }, { sessionId: 'another' }]) {
    assert.equal(conversationEntries([call('a', 'same'), result('b', 'same', extra)]).length, 2)
  }
  assert.equal(conversationEntries([call('a', 'first'), result('b', 'different')]).length, 2)
})

test('failed paired calls and active work remain visible with complete source output; repeated IDs match oldest pending calls', () => {
  const records = [call('a', 'same'), result('b', 'same', { state: 'error', text: 'error\nfull details' }), item('live', 'tool', { state: 'running' }), item('done', 'tool')]
  const entries = conversationEntries(records)
  assert.equal(entries.length, 3)
  assert('item' in entries[0]! && entries[0]!.item.state === 'error')
  assert.equal('item' in entries[0]! && entries[0]!.records[1]?.text, 'error\nfull details')
  const repeat = conversationEntries([call('a', 'same'), call('b', 'same'), result('c', 'same'), result('d', 'same')])[0]!
  assert('process' in repeat)
  assert.deepEqual(repeat.process.map(row => row.records.map(item => item.id)), [['a', 'c'], ['b', 'd']])
})

test('history turn boundaries are assigned before paging and stable when additional history arrives', () => {
  const values = [item('user-a', 'user'), call('call', 'c'), result('result', 'c'), item('end', 'notice', { presentation: 'turn-end' }), item('unknown', 'tool'), item('user-b', 'user'), item('reply', 'assistant')]
  const all = historyTurns(values)
  assert.deepEqual(all.map(item => item.turnId), ['user-a', 'user-a', 'user-a', 'user-a', undefined, 'user-b', 'user-b'])
  assert.deepEqual(historyTurns([...values, item('last', 'assistant')]).slice(0, values.length), all)
  assert.deepEqual(conversationEntries(all.slice(1, 3))[0], conversationEntries(all)[1])
})

test('DSH, Claude and Pi expose tool identity, keep context text and never recreate historical approvals', () => {
  const dsh = [
    ...dshHistoryItems(source, { seq: 1, time: 1, type: 'user/message', source: 'context', content: [{ type: 'text', text: 'Time sampled: exact original' }] }),
    ...dshHistoryItems(source, { seq: 2, time: 1, type: 'assistant/message', content: [{ type: 'tool-call', id: 'c', name: 'Read', arguments: { path: 'a.ts' } }] }),
    ...dshHistoryItems(source, { seq: 3, time: 1, type: 'tool/result', callId: 'c', content: [{ type: 'text', text: 'body' }] }),
    ...dshHistoryItems(source, { seq: 4, time: 1, type: 'turn/end', reason: 'interrupted' }),
  ]
  assert.equal(dsh[0]?.presentation, 'context'); assert.equal(dsh[0]?.text, 'Time sampled: exact original')
  assert.equal(dsh.at(-1)?.title, '原生历史尚未记录轮次结束'); assert.equal(dsh.at(-1)?.text, 'interrupted')
  const claude = [
    ...claudeHistoryItems(source, { uuid: 'a', type: 'assistant', message: { content: [{ type: 'tool_use', id: 'c', name: 'Read', input: { path: 'a.ts' } }] } }),
    ...claudeHistoryItems(source, { uuid: 'b', type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'c', content: 'body' }] } }),
  ]
  const pi = [
    ...piHistoryItems(source, { sourceIndex: 1, type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'c', name: 'Read', arguments: { path: 'a.ts' } }] } }),
    ...piHistoryItems(source, { sourceIndex: 2, type: 'message', message: { role: 'toolResult', toolCallId: 'c', content: [{ type: 'text', text: 'body' }] } }),
  ]
  for (const values of [dsh.slice(1, 3), claude, pi]) {
    const row = conversationEntries(values)[0]!
    assert('item' in row); assert.equal(row.records.length, 2); assert.equal(row.item.state, 'done')
    assert(values.every(value => !value.requestId))
  }
})

test('Codex and ACP preserve input alongside output and search can find either without hiding failures', () => {
  const codex = codexHistoryItem('s', 'turn', { id: 'a', type: 'commandExecution', command: 'pnpm check', aggregatedOutput: 'details', exitCode: 1, status: 'completed' }, 1)
  assert.equal(codex.state, 'error'); assert.deepEqual(codex.tool, { id: 'a', phase: 'complete', input: 'pnpm check', output: 'details', status: 'error', exitCode: 1, category: 'command', summary: 'pnpm check' })
  const replay = new AcpReplay('s')
  replay.accept({ sessionUpdate: 'tool_call', toolCallId: 'a', rawInput: { path: 'unique.ts' } })
  replay.accept({ sessionUpdate: 'tool_call_update', toolCallId: 'a', rawOutput: 'original result', status: 'failed' })
  replay.accept({ sessionUpdate: 'tool_call_update', toolCallId: 'a', title: 'Read' })
  const [value] = replay.items(1)
  assert(value); assert.equal(value.state, 'error'); assert(value.tool?.input?.includes('unique.ts')); assert(value.tool?.output?.includes('original result'))
  assert(conversationSearchText(value).includes('unique.ts')); assert(conversationSearchText(value).includes('original result'))
})

test('explicit completed turns fold work and progress while preserving final replies, permissions and all failed operations', () => {
  const values = [item('u', 'user'), item('progress', 'assistant'), item('read', 'tool'), item('fail', 'tool', { state: 'error' }), item('approval', 'approval', { state: 'expired' }), item('reply', 'assistant'), item('end', 'notice', { presentation: 'turn-end', turn: { status: 'completed' } })].map(value => ({ ...value, runId: 'run' }))
  const entries = conversationEntries(values)
  assert.equal(entries.length, 2)
  const turn = entries[1]!
  assert('turn' in turn); assert.equal(turn.calls, 2)
  assert.deepEqual(turn.work.map(row => row.id), ['progress', 'read', 'fail'])
  assert.deepEqual(turn.visible.map(row => row.id), ['approval', 'reply'])
  for (const status of ['failed', 'cancelled', 'unknown'] as const) {
    const failed = conversationEntries([...values.slice(0, -1), { ...values.at(-1)!, turn: { status } }])
    assert(failed.every(entry => !('turn' in entry)))
  }
  assert.deepEqual(conversationEntries(values, true).map(row => row.id), values.map(row => row.id))
  assert(!conversationEntries(values.slice(0, -1)).some(entry => 'turn' in entry))
})

test('standalone Codex browser UI directives stay in record view rather than the conversation body', () => {
  const directive: ChatItem = { id: 'directive', nativeItemId: 'native', sessionId: 'session', runId: 'turn', kind: 'assistant', title: '', text: '::browser-complete{title="Checked conversation"}', state: 'done', createdAt: 1 }
  assert.equal(conversationEntries([directive]).length, 0)
  assert.equal(conversationEntries([directive], true).length, 1)
  assert.equal(conversationEntries([{ ...directive, kind: 'user' }]).length, 1)
  assert.equal(conversationEntries([{ ...directive, text: 'Example: ' + directive.text }]).length, 1)
})

test('live Codex work stays between its progress messages and retains failed tool records', () => {
  const items = [
    item('progress1', 'assistant'), item('ok', 'tool'), item('failed', 'tool', { state: 'error' }),
    item('progress2', 'assistant'), item('pending', 'tool', { state: 'running' }),
  ].map(row => ({ ...row, turnId: 'working', nativeType: row.kind === 'tool' ? 'commandExecution' : 'agentMessage' }))
  const rows = conversationEntries(items, false, 'working')
  assert.deepEqual(rows.map(r => r.id), ['progress1', 'ok', 'progress2', 'pending'])
  const group = rows[1]!
  assert('process' in group && group.process.some(r => r.item.id === 'failed' && r.item.state === 'error'))
  assert.deepEqual(conversationEntries(items, true, 'working').map(r => r.id), items.map(i => i.id))
})
