import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, copyFileSync, chmodSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DshHistory, dshHistoryItems } from '@kona/service/agents/dsh-history'
import type { NativeThread } from '@kona/shared/native-history'

test('DSH missing tool outcomes remain unknown instead of execution failures', () => {
  const source: NativeThread = { id: 's', agentId: 'dsh', cwd: '/project', title: '', createdAt: 1, updatedAt: 2, active: false, linkedSessionId: null }
  for (const errorCode of ['TOOL_OUTCOME_UNKNOWN', 'TOOL_NOT_STARTED']) {
    const [item] = dshHistoryItems(source, { seq: 1, time: 2, type: 'tool/result', callId: 'c', isError: true, errorCode, content: [{ type: 'text', text: 'original recovery guidance' }] })
    assert.equal(item?.state, 'pending'); assert.equal(item?.tool?.status, 'unknown'); assert.equal(item?.text, 'original recovery guidance')
  }
  const [end] = dshHistoryItems(source, { seq: 3, time: 4, type: 'turn/end', turnId: 'native:turn:1', reason: 'interrupted', fileChangesUnavailable: true })
  assert.equal(end?.turn?.status, 'unknown'); assert.equal(end?.title, '原生历史尚未记录轮次结束'); assert.equal(end?.turn?.fileChangesUnavailable, true)
})

test('DSH temporary plugin scopes native history, rejects corrupt/large records and never invokes execution', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-test-'))), cwd = join(home, 'project'), other = join(home, 'other'), command = join(home, 'dsh')
  mkdirSync(cwd); mkdirSync(other); copyFileSync(new URL('../../../tests/fixtures/dsh-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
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
  assert.equal(user[0]?.kind, 'user'); assert.equal(injected[0]?.kind, 'notice'); assert.equal(injected[0]?.presentation, 'context'); assert.equal(injected[0]?.text, 'instructions')
  assert.deepEqual(output.map(item => item.kind), ['thinking', 'assistant', 'tool']); assert(output.every(item => !item.requestId))
  assert.equal(output[2]?.state, 'pending'); assert.deepEqual(output[2]?.tool, { id: 'tool', phase: 'call' })
  assert.equal(dshHistoryItems(source, { seq: 3, time: 3, type: 'tool/result', isError: true, content: [{ type: 'text', text: 'denied' }] })[0]?.state, 'error')
})

test('DSH native query retains explicit turn boundaries and completion without inventing an outcome from assistant text', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-turn-'))), cwd = join(home, 'project'), command = join(home, 'dsh')
  mkdirSync(cwd); copyFileSync(new URL('../../../tests/fixtures/dsh-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const summary = { header: { id: 'source', cwd, createdAt: 1 }, title: 'turn', persisted: true, live: false, sizeBytes: 100 }
  writeFileSync(join(cwd, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [summary], events: { source: [
    { seq: 0, time: 1, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'request' }] } },
    { seq: 1, time: 2, type: 'turn/start', data: { turn: 1 } },
    { seq: 2, time: 3, type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'answer' }] } } },
    { seq: 3, time: 4, type: 'tool/result', data: { error: { code: 'TOOL_OUTCOME_UNKNOWN' }, message: { toolCallId: 'c', isError: true, content: [{ type: 'text', text: 'original recovery guidance' }] } } },
    { seq: 4, time: 42, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { seq: 5, time: 43, type: 'workspace/changes', data: { turn: 1 } },
  ] } }))
  const reader = new DshHistory(command, cwd)
  try {
    const history = await reader.read('source'), answer = history.items.find(item => item.kind === 'assistant'), end = history.items.at(-1)!
    assert.equal(answer?.turnId, 'native:turn:1')
    assert.equal(end.turnId, answer?.turnId); assert.deepEqual(end.turn, { status: 'completed', durationMs: 40, endedAt: 42, fileChangesUnavailable: true }); assert.equal(end.title, '本轮完成')
    const tool = history.items.find(item => item.kind === 'tool')
    assert.equal(tool?.state, 'pending'); assert.equal(tool?.tool?.status, 'unknown'); assert.equal(tool?.text, 'original recovery guidance')
  } finally { await reader.close(); rmSync(home, { recursive: true, force: true }) }
})

test('DSH history list hides blank and side sessions, recovers untitled titles from first user message, and paginates cleanly across blanks', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-blank-'))), cwd = join(home, 'project'), command = join(home, 'dsh')
  mkdirSync(cwd); copyFileSync(new URL('../../../tests/fixtures/dsh-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const make = (id: string, extra: Record<string, unknown> = {}) => ({ header: { id, cwd, createdAt: 10 }, persisted: true, live: false, sizeBytes: 320, ...extra })
  const blanks = Array.from({ length: 32 }, (_, i) => make(`blank-${i}`))
  const side = { ...make('side-1', { title: '侧边对话' }), header: { id: 'side-1', cwd, createdAt: 10, origin: 'side' } }
  const untitledReal = make('untitled-real')
  const titledReals = Array.from({ length: 34 }, (_, i) => make(`real-${i}`, { title: `真实会话 ${i}` }))
  const events: Record<string, unknown[]> = {
    'untitled-real': [
      { seq: 0, time: 11, type: 'permission/preset', data: { preset: 'workspace-write' } },
      { seq: 1, time: 12, type: 'user/message', data: { source: { kind: 'context' }, content: [{ type: 'text', text: 'injected context' }] } },
      { seq: 2, time: 15, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '修复装修单\n附件预览' }] } },
      { seq: 3, time: 20, type: 'turn/start', data: { turn: 1 } },
      { seq: 4, time: 50, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ],
  }
  for (const blank of blanks) {
    events[blank.header.id] = [
      { seq: 0, time: 10, type: 'permission/preset', data: { preset: 'workspace-write' } },
      { seq: 1, time: 10, type: 'sandbox/mode', data: { mode: 'workspace-write' } },
      { seq: 2, time: 10, type: 'approval/policy', data: { policy: 'ask' } },
    ]
  }
  writeFileSync(join(cwd, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [...blanks, side, untitledReal, ...titledReals], events }))
  const reader = new DshHistory(command, cwd)
  try {
    const page1 = await reader.list()
    assert.equal(page1.threads.length, 30)
    assert.equal(page1.threads[0]?.id, 'untitled-real')
    assert.equal(page1.threads[0]?.title, '修复装修单 附件预览')
    assert.equal(page1.threads[0]?.updatedAt, 50)
    assert.ok(page1.nextCursor)
    const page2 = await reader.list(page1.nextCursor!)
    assert.equal(page2.threads.length, 5)
    assert.equal(page2.nextCursor, null)
    const ids = [...page1.threads, ...page2.threads].map(t => t.id)
    assert.equal(new Set(ids).size, 35)
    assert(!ids.some(id => id.startsWith('blank-') || id === 'side-1'))
    const searched = await reader.list(undefined, '装修单')
    assert.deepEqual(searched.threads.map(t => t.id), ['untitled-real'])
    await assert.rejects(() => reader.read('side-1'), /不存在|所选目录/)
  } finally { await reader.close(); rmSync(home, { recursive: true, force: true }) }
})

test('DSH pairs decode times with settled steps only, excluding tools, empty chunks and untimed output', async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-speed-'))), command = join(cwd, 'dsh')
  copyFileSync(new URL('../../../tests/fixtures/dsh-history-agent.mjs', import.meta.url), command)
  chmodSync(command, 0o755)
  const source = { header: { id: 'source', cwd, createdAt: 1 }, title: 'speed', persisted: true, live: true, sizeBytes: 100 }
  const events = [
    { time: 1, type: 'turn/start', data: { turn: 1 } },
    { time: 10, type: 'step/start', data: { turn: 1, step: 1 } },
    { time: 1200, type: 'assistant/message', data: { turn: 1, step: 1, usage: { inputTokens: 20, outputTokens: 10 }, stream: [{ type: 'text-chunks', texts: ['', 'first'], time0: 100, dt: [100] }] } },
    { time: 10000, type: 'step/start', data: { turn: 1, step: 2 } },
    { time: 13000, type: 'assistant/message', data: { turn: 1, step: 2, usage: { inputTokens: 100, outputTokens: 80 }, stream: [{ type: 'chunk', time: 11000, chunk: { type: 'reasoning-delta', text: 'second' } }] } },
    { time: 14000, type: 'step/start', data: { turn: 1, step: 3 } },
    { time: 16000, type: 'assistant/message', data: { turn: 1, step: 3, usage: { inputTokens: 100, outputTokens: 30 }, stream: [] } },
    { time: 16001, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ].map((event, seq) => ({ ...event, seq }))
  writeFileSync(join(cwd, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [source], events: { source: events } }))
  const reader = new DshHistory(command, cwd)
  try {
    const session = await reader.metrics('source'), turn = (await reader.turnMetrics('source')).last
    assert.equal(session?.tokens.output, 120)
    assert.deepEqual(session?.decode, { output: 90, durationMs: 3000 })
    assert.deepEqual(turn?.decode, session?.decode)
    assert.equal(turn?.durationMs, 16000)
  } finally { await reader.close(); rmSync(cwd, { recursive: true, force: true }) }
})

test('DSH firstToken skips malformed chunks and invalid time0 instead of aborting or poisoning step.first', async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'kona-dsh-malformed-'))), command = join(cwd, 'dsh')
  copyFileSync(new URL('../../../tests/fixtures/dsh-history-agent.mjs', import.meta.url), command)
  chmodSync(command, 0o755)
  const source = { header: { id: 'source', cwd, createdAt: 1 }, title: 'malformed', persisted: true, live: true, sizeBytes: 100 }
  const events = [
    { time: 1, type: 'turn/start', data: { turn: 1 } },
    { time: 10, type: 'step/start', data: { turn: 1, step: 1 } },
    { time: 500, type: 'assistant/attempt', data: { turn: 1, step: 1, stream: [
      { type: 'tool-call-chunks', time0: 'bad', args: ['ignored'] },
      { type: 'tool-call-chunks', time0: 50 },
      { type: 'text-chunks', texts: ['', 'ok'], time0: 200, dt: [50] },
    ] } },
    { time: 1250, type: 'assistant/message', data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 20 }, stream: [] } },
    { time: 1251, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ].map((event, seq) => ({ ...event, seq }))
  writeFileSync(join(cwd, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [source], events: { source: events } }))
  const reader = new DshHistory(command, cwd)
  try {
    const session = await reader.metrics('source')
    assert.deepEqual(session?.decode, { output: 20, durationMs: 1000 })
  } finally { await reader.close(); rmSync(cwd, { recursive: true, force: true }) }
})
