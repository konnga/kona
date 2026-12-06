#!/usr/bin/env node
// Real file/command execution behind a synthetic Codex protocol, with history outside the workspace.
import { createInterface } from 'node:readline'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'

if (process.argv.includes('--version')) { console.log('run-result-fixture 1.0'); process.exit(0) }
const home = process.env.KONA_RUN_FIXTURE_HOME
if (!home) throw new Error('KONA_RUN_FIXTURE_HOME required')
mkdirSync(home, { recursive: true })
const send = frame => process.stdout.write(JSON.stringify(frame) + '\n')
let thread, active
const save = () => writeFileSync(join(home, `${thread.id}.json`), JSON.stringify(thread))
const read = id => JSON.parse(readFileSync(join(home, `${id}.json`), 'utf8'))
function item(turnId, value, stage = 'completed') {
  const old = thread.items.findIndex(entry => entry.turnId === turnId && entry.item.id === value.id)
  const entry = { turnId, item: value, startedAtMs: Date.now() }
  if (old >= 0) thread.items[old] = entry; else thread.items.push(entry)
  save(); send({ method: `item/${stage}`, params: { threadId: thread.id, turnId, item: value } })
}
function command(turnId, id, code) {
  const text = `${process.execPath} -e ${JSON.stringify(code)}`
  item(turnId, { id, type: 'commandExecution', command: text, status: 'inProgress', exitCode: null }, 'started')
  const started = Date.now(), result = spawnSync(process.execPath, ['-e', code], { cwd: process.cwd(), encoding: 'utf8' })
  item(turnId, { id, type: 'commandExecution', command: text, status: result.status === 0 ? 'completed' : 'failed', aggregatedOutput: result.stdout + result.stderr, exitCode: result.status, durationMs: Date.now() - started })
}
for await (const line of createInterface({ input: process.stdin })) {
  const frame = JSON.parse(line), p = frame.params ?? {}
  const reply = result => send({ jsonrpc: '2.0', id: frame.id, result })
  if (!frame.method) continue
  if (frame.method === 'initialize') reply({})
  else if (frame.method === 'thread/start' || frame.method === 'thread/resume') {
    thread = p.threadId && existsSync(join(home, `${p.threadId}.json`)) ? read(p.threadId) : { id: randomUUID(), cwd: process.cwd(), items: [], createdAt: Math.floor(Date.now() / 1000), updatedAt: Math.floor(Date.now() / 1000) }
    save(); reply({ thread: { id: thread.id } })
  } else if (frame.method === 'thread/list') reply({ data: [], nextCursor: null })
  else if (frame.method === 'thread/read') {
    const data = read(p.threadId)
    reply({ thread: { ...data, preview: 'Result fixture', name: 'Result fixture', status: { type: 'idle' } } })
  } else if (frame.method === 'thread/items/list') {
    const data = read(p.threadId), offset = Number(p.cursor ?? 0), items = [...data.items].reverse()
    reply({ data: items.slice(offset, offset + 50), nextCursor: offset + 50 < items.length ? String(offset + 50) : null })
  } else if (frame.method === 'turn/start') {
    const turnId = randomUUID(), scenario = p.input[0].text
    active = turnId; reply({ turn: { id: turnId, status: 'inProgress' } })
    send({ method: 'turn/started', params: { threadId: thread.id, turn: { id: turnId } } })
    if (scenario === 'hold') {
      item(turnId, { id: 'pending-command', type: 'commandExecution', command: 'pending verification', status: 'inProgress', exitCode: null }, 'started')
      send({ jsonrpc: '2.0', id: 'approval', method: 'item/commandExecution/requestApproval', params: { threadId: thread.id, turnId, itemId: 'pending-command', command: 'pending verification', availableDecisions: ['accept', 'decline'] } })
      continue
    }
    if (scenario !== 'fail') {
      const text = scenario.includes('second') ? '# Report\n\nversion-two\n' : '# Report\n\nversion-one\n'
      command(turnId, 'write', `require('node:fs').writeFileSync('report.md', ${JSON.stringify(text)})`)
      const paths = [join(process.cwd(), 'report.md')]
      if (scenario.includes('second')) { command(turnId, 'binary', `require('node:fs').writeFileSync('bundle.bin', Buffer.alloc(6 * 1024 * 1024, 42))`); paths.push(join(process.cwd(), 'bundle.bin')) }
      item(turnId, { id: 'files', type: 'fileChange', status: 'completed', changes: paths.map(path => ({ path, kind: 'update' })) })
      command(turnId, 'check', `if (!require('node:fs').readFileSync('report.md','utf8').includes(${JSON.stringify(text.includes('two') ? 'version-two' : 'version-one')})) process.exit(9); console.log('VERIFIED')`)
    } else command(turnId, 'check', `console.log('CHECK_FAILED'); process.exit(7)`)
    item(turnId, { id: 'answer', type: 'agentMessage', text: `PRIVATE_REPLY_${scenario}` })
    send({ method: 'turn/completed', params: { threadId: thread.id, turn: { id: turnId, status: 'completed' } } }); active = null
  } else if (frame.method === 'turn/interrupt') {
    reply({}); if (active) send({ method: 'turn/completed', params: { threadId: thread.id, turn: { id: active, status: 'interrupted' } } }); active = null
  }
}
