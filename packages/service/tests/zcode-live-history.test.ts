import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { ZcodeHistory, zcodeSessionDatabase, zcodeTurnActivity } from '@kona/service/agents/zcode-history'
import { Manager } from '@kona/service/manager'
import { Store } from '@kona/service/store'

function fixture(home: string) {
  const cwd = join(home, 'project'), command = join(home, 'fixture')
  mkdirSync(cwd, { recursive: true }); copyFileSync(new URL('../../../tests/fixtures/zcode-history-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  const summary = { sessionId: 'source', title: 'Source', createdAt: 1, updatedAt: 2, status: 'idle', sessionKind: 'interactive', workspace: { workspacePath: cwd } }
  const user = (id: string, created: number, text: string) => ({ info: { messageId: id, sessionId: 'source', role: 'user', time: { created }, semantics: { uiVisibility: 'visible' } }, parts: [{ type: 'text', partId: `p${id}`, sessionId: 'source', text }] })
  const write = (messages: unknown[]) => writeFileSync(join(cwd, '.zcode-history-fixture.json'), JSON.stringify({ sessions: [summary], messages: { source: messages } }))
  return { cwd, command, write, user }
}

test('a ZCode turn still open in the vendor record reads as running work with its latest activity, and names the session database to watch', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-zcode-live-'))), f = fixture(home), now = Date.now(), database = join(home, 'sessions.db')
  t.after(() => rmSync(home, { recursive: true, force: true }))
  f.write([
    f.user('u1', now - 60000, 'first'),
    { info: { messageId: 'a1', sessionId: 'source', role: 'assistant', time: { created: now - 59000, completed: now - 58000 }, tokens: { output: 120 } },
      parts: [{ type: 'text', partId: 'pa1', sessionId: 'source', text: 'done', time: { start: now - 59000, end: now - 58100 } }] },
    f.user('u2', now - 10000, 'second'),
    { info: { messageId: 'a2', sessionId: 'source', role: 'assistant', time: { created: now - 9000 }, tokens: { output: 300 } },
      parts: [
        { type: 'reasoning', partId: 'ra2', sessionId: 'source', text: 'thinking about it\nstill thinking', time: { start: now - 9000 } },
        { type: 'tool', partId: 'ta2', sessionId: 'source', tool: 'Bash', state: { status: 'running', input: { command: 'ls' }, startedAt: now - 5000 } },
      ] },
  ])
  const reader = new ZcodeHistory(f.command, f.cwd, { ZCODE_SESSION_DB_PATH: database })
  t.after(() => reader.close())
  const observed: string[][] = []
  const page = await reader.read('source', undefined, paths => { observed.push([...paths]) })
  assert.equal(page.thread.active, true, 'open work is the evidence: a cold app-server itself reports idle')
  const { observedAt, ...activity } = page.activity!
  assert.deepEqual(activity, { turnId: 'native:u2:pu2', state: 'running', startedAt: now - 10000, updatedAt: now - 5000, completedTurns: 1 })
  assert.equal(observedAt >= now, true)
  assert.deepEqual(page.currentWork?.latestActivity, { itemId: 'native:a2:ta2', kind: 'tool', text: 'Bash', active: true, category: 'command' })
  assert.equal(page.currentWork?.outputTokens, 300)
  assert.equal(page.currentWork?.coverage, 'complete')
  const byId = new Map(page.items.map(item => [item.id, item]))
  assert.equal(byId.get('native:a2:ra2')?.state, 'running'); assert.equal(byId.get('native:a2:ta2')?.state, 'running'); assert.equal(byId.get('native:a2:ta2')?.tool?.status, 'running')
  assert.equal(byId.get('native:a1:pa1')?.state, 'done')
  assert.deepEqual(byId.get('native:a1:pa1')?.timing, { startedAt: now - 59000, completedAt: now - 58100, durationMs: 900 })
  assert.deepEqual(observed, [[database, `${database}-wal`]])

  f.write([
    f.user('u1', now - 60000, 'first'), f.user('u2', now - 10000, 'second'),
    { info: { messageId: 'a2', sessionId: 'source', role: 'assistant', time: { created: now - 9000, completed: now - 4000 }, tokens: { output: 300 } },
      parts: [
        { type: 'reasoning', partId: 'ra2', sessionId: 'source', text: 'thinking about it', time: { start: now - 9000, end: now - 8000 } },
        { type: 'tool', partId: 'ta2', sessionId: 'source', tool: 'Read', state: { status: 'completed', input: { path: 'a.ts' }, output: 'content', startedAt: now - 7000, completedAt: now - 6500 } },
        { type: 'text', partId: 'xa2', sessionId: 'source', text: 'finished', time: { start: now - 6000, end: now - 4000 } },
      ] },
  ])
  const done = await reader.read('source')
  assert.equal(done.thread.active, false)
  assert.deepEqual(done.activity, { turnId: 'native:u2:pu2', state: 'completed', startedAt: now - 10000, endedAt: now - 4000, updatedAt: now - 4000, observedAt: done.activity!.observedAt, completedTurns: 1 })
  assert.deepEqual(done.items.at(-1)?.id, 'native:a2:xa2')
  assert.equal(done.items.find(item => item.id === 'native:a2:ta2')?.state, 'done')
  assert.deepEqual(done.items.find(item => item.id === 'native:a2:ta2')?.timing, { startedAt: now - 7000, completedAt: now - 6500, durationMs: 500 })
  assert.equal(done.items.find(item => item.id === 'native:a2:ta2')?.tool?.category, 'file')
  assert.equal(done.currentWork?.latestActivity?.active, false)
})

test('open work that stopped being written two minutes ago is no longer presented as active, and the database location follows the vendor environment', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-zcode-stale-'))), f = fixture(home), now = Date.now()
  t.after(() => rmSync(home, { recursive: true, force: true }))
  f.write([f.user('u1', now - 600000, 'first'), { info: { messageId: 'a1', sessionId: 'source', role: 'assistant', time: { created: now - 590000 } },
    parts: [{ type: 'tool', partId: 'ta1', sessionId: 'source', tool: 'Bash', state: { status: 'running', input: { command: 'sleep' }, startedAt: now - 590000 } }] }])
  const reader = new ZcodeHistory(f.command, f.cwd)
  t.after(() => reader.close())
  const page = await reader.read('source')
  assert.equal(page.thread.active, false)
  assert.equal(page.activity?.state, 'unconfirmed')
  assert.equal(zcodeTurnActivity(page.thread, page.items, now - 590000 + 60000, true).state, 'running')
  assert.equal(zcodeTurnActivity(page.thread, page.items, now, false)?.state, 'unconfirmed', 'a stale running part alone does not claim active work')
  const file = join(homedir(), '.zcode/cli/db/db.sqlite')
  assert.deepEqual(zcodeSessionDatabase({}), [file, `${file}-wal`])
  assert.deepEqual(zcodeSessionDatabase({ ZCODE_HOME: '~/zcode-home' }), [join(homedir(), 'zcode-home/cli/db/db.sqlite'), join(homedir(), 'zcode-home/cli/db/db.sqlite-wal')])
  assert.deepEqual(zcodeSessionDatabase({ ZCODE_SESSION_DB_PATH: '/tmp/sessions.db' }), ['/tmp/sessions.db', '/tmp/sessions.db-wal'])
})

test('reading a linked ZCode session watches its session database and reports a change as the rollout signal', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-zcode-watch-'))), f = fixture(home), database = join(home, 'native.db')
  const previous = process.env.ZCODE_SESSION_DB_PATH; process.env.ZCODE_SESSION_DB_PATH = database
  f.write([f.user('u1', 1, 'hello')])
  writeFileSync(database, 'sqlite format 3\0')
  const signals: string[] = []
  const manager = new Manager(new Store(join(home, 'kona')), notice => { if (notice.reason === 'native-rollout') signals.push(notice.sessionId) })
  t.after(async () => { await manager.close(); if (previous === undefined) delete process.env.ZCODE_SESSION_DB_PATH; else process.env.ZCODE_SESSION_DB_PATH = previous; rmSync(home, { recursive: true, force: true }) })
  await manager.configureAgent('zcode', f.command)
  const project = await manager.addProject(f.cwd)
  const linked = await manager.linkNativeSession({ projectId: project.id, agentId: 'zcode', nativeId: 'source' })
  const page = await manager.nativeHistory({ projectId: project.id, agentId: 'zcode', nativeId: 'source', sessionId: linked.id })
  assert.equal(page.thread.agentId, 'zcode'); assert.equal(page.thread.active, false)
  await new Promise(resolve => setTimeout(resolve, 300))
  writeFileSync(database, 'changed')
  const deadline = Date.now() + 5000
  while (!signals.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual(signals, [linked.id])
})
