import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, realpathSync, readFileSync, writeFileSync, copyFileSync, chmodSync, symlinkSync, existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { piSdkEntry } from '@kona/service/agents/pi-sdk'
import { PiHistory } from '@kona/service/agents/pi-history'
import { ZcodeHistory } from '@kona/service/agents/zcode-history'

const localPi = process.env.KONA_PI_BINARY ?? resolve('.verification/runtimes/node_modules/.bin/pi')
test('Pi official SDK reads only the current branch, paginates old formats in memory, and leaves native files unchanged', { skip: !existsSync(localPi) }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-pi-read-'))), cwd = join(home, 'project'), config = join(home, 'config')
  mkdirSync(cwd)
  const directory = join(config, 'sessions', `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`); mkdirSync(directory, { recursive: true })
  const id = randomUUID(), path = join(directory, `test_${id}.jsonl`)
  const rows = [{ type: 'session', id, version: 2, cwd, timestamp: '2026-12-03T00:00:00Z' },
    { type: 'message', id: 'root', parentId: null, message: { role: 'user', content: 'original' } },
    { type: 'message', id: 'abandoned', parentId: 'root', message: { role: 'assistant', content: [{ type: 'text', text: 'must not appear' }] } },
    ...Array.from({ length: 62 }, (_, i) => ({ type: 'message', id: `m${i}`, parentId: i ? `m${i - 1}` : 'root', message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text: `branch ${i}` }] } })),
  ]
  const text = rows.map(row => JSON.stringify(row)).join('\n') + '\n'; writeFileSync(path, text)
  const legacyId = randomUUID(), legacyPath = join(directory, `legacy_${legacyId}.jsonl`)
  const legacyText = [{ type: 'session', version: 1, id: legacyId, cwd, timestamp: '2026-12-02T00:00:00Z' }, ...Array.from({ length: 60 }, (_, i) => ({ type: 'message', message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text: `legacy ${i}` }] } }))].map(row => JSON.stringify(row)).join('\n') + '\n'
  writeFileSync(legacyPath, legacyText)
  const reader = new PiHistory(localPi, cwd, { PI_CODING_AGENT_DIR: config, PI_OFFLINE: '1' })
  try {
    assert.equal((await reader.list()).threads.length, 2)
    const page = await reader.read(path); assert.equal(page.items.length, 50); assert.equal(page.items.at(-1)?.text, 'branch 61')
    const older = await reader.read(path, page.nextCursor!); assert.equal(older.items[0]?.text, 'original'); assert.equal([...older.items, ...page.items].some(item => item.text === 'must not appear'), false)
    const legacy = await reader.read(legacyPath); assert.equal(legacy.items.at(-1)?.text, 'legacy 59')
    assert.equal((await reader.read(legacyPath, legacy.nextCursor!)).items[0]?.text, 'legacy 0')
    assert.equal(readFileSync(path, 'utf8'), text); assert.equal(readFileSync(legacyPath, 'utf8'), legacyText)
    const outside = join(home, 'unrelated.jsonl'); writeFileSync(outside, text); symlinkSync(outside, join(directory, `alias_${randomUUID()}.jsonl`))
    await assert.rejects(() => reader.read(outside), /不属于/)
    writeFileSync(path, [{ type: 'session', id, version: 3, cwd }, { type: 'message', id: 'cycle', parentId: 'cycle', message: { role: 'user', content: 'cycle' } }].map(row => JSON.stringify(row)).join('\n'))
    await assert.rejects(() => reader.read(path), /循环|不完整/)
  } finally { await reader.close(); rmSync(home, { recursive: true, force: true }) }
})

test('Pi SDK discovery rejects arbitrary wrappers instead of loading an unrelated package', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-pi-sdk-')), script = join(home, 'pi')
  writeFileSync(script, '#!/bin/sh\nexit 0\n'); chmodSync(script, 0o755)
  try { await assert.rejects(() => piSdkEntry(script), /无法定位/) } finally { rmSync(home, { recursive: true, force: true }) }
})

test('ZCode cold reader scopes sessions, traverses forward history, preserves errors and never loads or resumes execution', async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-zcode-read-'))), cwd = join(home, 'project'), other = join(home, 'other'), command = join(home, 'fixture')
  mkdirSync(cwd); mkdirSync(other); copyFileSync(new URL('../../../tests/fixtures/zcode-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const summary = (id: string, path: string) => ({ sessionId: id, title: id, createdAt: 1, updatedAt: 2, status: 'idle', sessionKind: 'interactive', workspace: { workspacePath: path } })
  const messages = Array.from({ length: 151 }, (_, i) => ({ info: { messageId: `m${i}`, sessionId: 'source', role: i % 2 ? 'assistant' : 'user', time: { created: i }, semantics: { uiVisibility: i === 0 ? 'hidden' : 'visible' }, ...(i === 150 ? { error: { name: 'ProviderError', data: { message: 'Insufficient balance' } } } : {}) }, parts: [{ type: 'text', partId: `p${i}`, sessionId: 'source', text: `message ${i}` }] }))
  const fixture = { sessions: [summary('source', cwd), summary('outside', other)], messages: { source: messages }, repeat: false }, path = join(cwd, '.zcode-history-fixture.json')
  writeFileSync(path, JSON.stringify(fixture)); const reader = new ZcodeHistory(command, cwd)
  try {
    assert.deepEqual((await reader.list()).threads.map(t => t.id), ['source'])
    await assert.rejects(() => reader.read('outside'), /不属于/)
    const page = await reader.read('source'); assert.equal(page.items.at(-1)?.text, 'Insufficient balance'); assert.equal(page.items.at(-1)?.state, 'error')
    const older = await reader.read('source', page.nextCursor!); assert(older.items.length)
    const calls = readFileSync(join(cwd, '.zcode-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(calls.some(call => ['session/resume', 'session/create', 'session/read', 'session/send'].includes(call.method)), false)
    assert(calls.some(call => call.method === 'session/messages' && call.params.afterMessageId === 'm99'))
    writeFileSync(path, JSON.stringify({ ...fixture, repeat: true })); await assert.rejects(() => reader.read('source'), /重复/)
  } finally { await reader.close(); rmSync(home, { recursive: true, force: true }) }
})
