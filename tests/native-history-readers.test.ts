import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, copyFileSync, chmodSync, writeFileSync, appendFileSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ClaudeHistory } from '../src/service/agents/claude-history.ts'
import { AcpHistory, AcpReplay } from '../src/service/agents/acp-history.ts'
import { AcpDriver } from '../src/service/agents/acp.ts'

test('official Claude SDK reads a scoped transcript in a separate worker; snapshot cursors reject history changes', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'kona-claude-history-'))), cwd = join(root, 'project'), config = join(root, 'config'), id = randomUUID()
  mkdirSync(cwd); const projectDir = join(config, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-')); mkdirSync(projectDir, { recursive: true })
  const path = join(projectDir, `${id}.jsonl`), entries: unknown[] = []; let parentUuid: string | null = null
  for (let index = 0; index < 62; index++) {
    const uuid = randomUUID(), type = index % 2 ? 'assistant' : 'user'
    entries.push({ type, sessionId: id, cwd, uuid, parentUuid, timestamp: new Date(1796227200000 + index * 1000).toISOString(), message: { role: type, content: [{ type: 'text', text: `Native history ${index}` }] } }); parentUuid = uuid
    if (index === 5) {
      const sysUuid = randomUUID()
      entries.push({ type: 'system', subtype: 'turn_duration', durationMs: 1200, sessionId: id, cwd, uuid: sysUuid, parentUuid, timestamp: new Date(1796227200000 + index * 1000 + 500).toISOString() })
      parentUuid = sysUuid
    }
  }
  writeFileSync(path, entries.map(value => JSON.stringify(value)).join('\n') + '\n')
  const reader = new ClaudeHistory(cwd, { CLAUDE_CONFIG_DIR: config })
  try {
    const list = await reader.list(); assert.equal(list.threads.length, 1); assert.equal(list.threads[0]?.id, id)
    const page = await reader.read(id); assert.equal(page.items.length, 50); assert.equal(page.items.at(-1)?.text, 'Native history 61')
    const older = await reader.read(id, page.nextCursor!); assert.equal(older.items.length, 13); assert.equal(older.items[0]?.text, 'Native history 0')
    assert.equal(older.items.find(item => item.presentation === 'turn-end')?.turn?.durationMs, 1200)
    await assert.rejects(() => reader.read(randomUUID()), /不存在|不属于/)
    appendFileSync(path, JSON.stringify({ type: 'user', sessionId: id, cwd, uuid: randomUUID(), parentUuid, timestamp: new Date().toISOString(), message: { role: 'user', content: 'New external message' } }) + '\n')
    await assert.rejects(() => reader.read(id, page.nextCursor!), /历史已变化/)
    assert.equal((await reader.read(id)).items.at(-1)?.text, 'New external message')
    assert.equal((await reader.list(undefined, 'does not match')).threads.length, 0)
  } finally { await reader.close(); rmSync(root, { recursive: true, force: true }) }
})

test('ACP reader checks capability, filters cwd, replays text without prompting and rejects permission requests', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'kona-acp-history-'))), cwd = join(root, 'project'), elsewhere = join(root, 'other'), command = join(root, 'fixture')
  mkdirSync(cwd); mkdirSync(elsewhere); copyFileSync(join(process.cwd(), 'tests/fixtures/acp-history-agent.mjs'), command); chmodSync(command, 0o755)
  const source = { sessions: [{ sessionId: 'native', cwd, title: 'Source', updatedAt: '2026-12-03T00:00:00Z' }, { sessionId: 'outside', cwd: elsewhere, title: 'Other' }], updates: Array.from({ length: 62 }, (_, i) => ({ sessionUpdate: i % 2 ? 'agent_message_chunk' : 'user_message_chunk', messageId: `m${i}`, content: { type: 'text', text: `ACP ${i}` } })) }
  writeFileSync(join(cwd, '.acp-history-fixture.json'), JSON.stringify(source))
  let reader = new AcpHistory(command, cwd)
  try {
    assert.deepEqual((await reader.list()).threads.map(thread => thread.id), ['native'])
    await assert.rejects(() => reader.thread('outside'), /不属于/)
    const page = await reader.read('native'); assert.equal(page.items.length, 50); assert.equal(page.items.at(-1)?.text, 'ACP 61')
    assert.equal((await reader.read('native', page.nextCursor!)).items[0]?.text, 'ACP 0')
    assert.equal(page.items.some(item => item.text === 'must not appear'), false)
    const calls = readFileSync(join(cwd, '.acp-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(calls.some(call => ['session/prompt', 'session/new'].includes(call.method)), false)
    assert(calls.some(call => call.id === 'old-permission' && call.result?.outcome?.outcome === 'cancelled'))
    await reader.close(); writeFileSync(join(cwd, '.acp-history-fixture.json'), JSON.stringify({ ...source, noLoad: true }))
    reader = new AcpHistory(command, cwd); await assert.rejects(() => reader.read('native'), /未声明/)
  } finally { await reader.close(); rmSync(root, { recursive: true, force: true }) }
})

test('ACP replay merges chunks and tool updates, never revives approval, enforces memory limits', () => {
  const replay = new AcpReplay('session')
  for (const text of ['你', '好']) replay.accept({ sessionUpdate: 'agent_message_chunk', messageId: 'm', content: { type: 'text', text } })
  replay.accept({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'read', rawInput: { path: 'x' } })
  replay.accept({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'failed', rawOutput: 'missing' })
  replay.accept({ sessionUpdate: 'tool_call_update', toolCallId: 't', title: 'read failed' })
  const items = replay.items(0); assert.equal(items[0]?.text, '你好'); assert.equal(items[1]?.text, '"missing"'); assert.equal(items[1]?.state, 'error')
  assert.throws(() => replay.accept({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x'.repeat(9 * 1024 * 1024) } }), /读取上限/)
})

test('ACP execution resumes without replay when advertised, and refuses a changed native ID', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-acp-resume-')), command = join(cwd, 'fixture')
  copyFileSync(join(process.cwd(), 'tests/fixtures/acp-history-agent.mjs'), command); chmodSync(command, 0o755)
  writeFileSync(join(cwd, '.acp-history-fixture.json'), JSON.stringify({ noLoad: true, resume: true }))
  let driver = new AcpDriver({ command, cwd, nativeId: 'original', model: '' }, () => {})
  try {
    await driver.ready(); await driver.dispose(); await driver.process.closed
    const calls = readFileSync(join(cwd, '.acp-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert(calls.some(call => call.method === 'session/resume' && call.params.sessionId === 'original'))
    assert.equal(calls.some(call => call.method === 'session/load' || call.method === 'session/new' || call.method === 'session/prompt'), false)
    writeFileSync(join(cwd, '.acp-history-fixture.json'), JSON.stringify({ noLoad: true, resume: true, resumedId: 'other' }))
    driver = new AcpDriver({ command, cwd, nativeId: 'original', model: '' }, () => {})
    await assert.rejects(() => driver.ready(), /不同的原生会话/)
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})
