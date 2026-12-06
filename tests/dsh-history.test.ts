import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, copyFileSync, chmodSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DshHistory, dshHistoryItems } from '../src/service/agents/dsh-history.ts'
import type { NativeThread } from '../src/shared/native-history'

test('DSH temporary plugin scopes native history, rejects corrupt/large records and never invokes execution', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-test-'))), cwd = join(home, 'project'), other = join(home, 'other'), command = join(home, 'dsh')
  mkdirSync(cwd); mkdirSync(other); copyFileSync('tests/fixtures/dsh-history-agent.mjs', command); chmodSync(command, 0o755)
  const summary = (id: string, path = cwd) => ({ header: { id, cwd: path, createdAt: 1 }, title: `会话 ${id}`, persisted: true, live: false, sizeBytes: 100 })
  const fixture = { sessions: [summary('source'), summary('foreign', other), { ...summary('child'), header: { ...summary('child').header, origin: 'subagent' } }], events: { source: Array.from({ length: 63 }, (_, seq) => ({ seq, time: seq, type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: `record ${seq}` }] } })) } }
  const path = join(cwd, '.dsh-history-fixture.json'); writeFileSync(path, JSON.stringify(fixture)); const reader = new DshHistory(command, cwd)
  let plugin = ''
  try {
    assert.deepEqual((await reader.list()).threads.map(t => t.id), ['source'])
    assert.equal((await reader.list(undefined, 'missing')).threads.length, 0)
    assert.equal((await reader.list(undefined, 'SOURCE')).threads[0]?.id, 'source')
    const latest = await reader.read('source'); assert.equal(latest.items.length, 50); assert.equal(latest.items.at(-1)?.text, 'record 62')
    const older = await reader.read('source', latest.nextCursor!); assert.equal(older.items.length, 13); assert.equal(older.items[0]?.text, 'record 0')
    for (const id of ['foreign', 'child', '../missing']) await assert.rejects(() => reader.read(id), /不存在|所选目录/)
    fixture.events.source[0]!.data.content[0]!.text = 'changed'; writeFileSync(path, JSON.stringify(fixture))
    await assert.rejects(() => reader.read('source', latest.nextCursor!), /已变化/)
    writeFileSync(path, JSON.stringify({ ...fixture, sessions: [{ ...summary('source'), sizeBytes: 40 * 1024 * 1024 }] }))
    await assert.rejects(() => reader.list(), /32 MB/); await assert.rejects(() => reader.read('source'), /32 MB/)
    writeFileSync(path, JSON.stringify({ ...fixture, sessions: [{ ...summary('source'), corrupt: true }] }))
    await assert.rejects(() => reader.read('source'), error => error instanceof Error && !error.message.includes('SYNTHETIC_SECRET') && error.message.includes('不兼容'))
    const calls = readFileSync(join(cwd, '.dsh-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert(calls.every(call => ['launch', 'stat', 'listSessions', 'readTitleSnapshots', 'readSession'].includes(call.method)))
    assert(calls.filter(call => call.method === 'readSession').every(call => call.params.id === 'source'))
    plugin = calls[0].params.plugin; assert(existsSync(plugin))
  } finally { await reader.close(); if (plugin) assert(!existsSync(plugin)); rmSync(home, { recursive: true, force: true }) }
})

test('DSH history retains human versus injected context and presents native tool records without live approvals', () => {
  const source: NativeThread = { id: 's', agentId: 'dsh', cwd: '/project', title: '', createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null }
  const user = dshHistoryItems(source, { seq: 0, time: 1, type: 'user/message', source: 'user', content: [{ type: 'text', text: 'task' }] })
  const injected = dshHistoryItems(source, { seq: 1, time: 1, type: 'user/message', source: 'context', content: [{ type: 'text', text: 'instructions' }] })
  const output = dshHistoryItems(source, { seq: 2, time: 2, type: 'assistant/message', content: [{ type: 'reasoning', text: 'thinking' }, { type: 'text', text: 'answer' }, { type: 'tool-call', id: 'tool', name: 'write', arguments: '{"path":"x"}' }] })
  assert.equal(user[0]?.kind, 'user'); assert.equal(injected[0]?.kind, 'notice')
  assert.deepEqual(output.map(item => item.kind), ['thinking', 'assistant', 'tool']); assert(output.every(item => item.state === 'done' && !item.requestId))
  assert.equal(dshHistoryItems(source, { seq: 3, time: 3, type: 'tool/result', isError: true, content: [{ type: 'text', text: 'denied' }] })[0]?.state, 'error')
})
