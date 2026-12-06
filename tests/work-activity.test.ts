import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import type { ChatItem, Snapshot } from '../src/shared/protocol.ts'
import { RunActivity } from '../src/service/work-activity.ts'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
import { canHandoff, workEntries } from '../src/renderer/src/work-overview.ts'

function item(key: string, fields: Partial<ChatItem> = {}): ChatItem {
  return { id: `run:${key}`, sessionId: 'session', runId: 'run', kind: 'tool', state: 'running', title: 'Read', text: '{"path":"/project/src/app.ts","content":"PRIVATE_CONTENT"}', createdAt: 1, ...fields }
}

test('activity follows live events, drops completed tools and requests, and never summarizes output or reasoning', () => {
  const activity = new RunActivity('session', 'run', '/project')
  activity.item('old', item('old', { runId: 'old-run' }))
  assert.equal(activity.current(), null)
  activity.item('read', item('read'))
  assert.equal(activity.current()?.label, '正在执行 · Read · src/app.ts')
  assert(!JSON.stringify(activity.current()).includes('PRIVATE_CONTENT'))
  activity.item('command', item('command', { title: 'Bash', text: '{"command":"pnpm check"}' }))
  assert.equal(activity.current()?.label, '正在执行 · pnpm check')
  activity.item('question', item('question', { kind: 'question', state: 'pending', title: '需要你补充', text: 'PRIVATE_PAYLOAD', requestId: 'request', questions: [{ id: 'q', text: '选择哪个项目？', options: [] }] }))
  assert.equal(activity.current()?.requestId, 'request')
  assert.equal(activity.current()?.label, '选择哪个项目？')
  activity.item('question', item('question', { kind: 'question', state: 'expired' }))
  assert.equal(activity.current()?.kind, 'tool')
  activity.item('command', item('command', { state: 'error', title: '', text: 'PRIVATE_ERROR_OUTPUT' }))
  assert.equal(activity.current()?.label, '正在执行 · Read · src/app.ts')
  activity.item('read', item('read', { state: 'done', text: 'PRIVATE_FILE_CONTENT' }))
  activity.item('thinking', item('thinking', { kind: 'thinking', text: 'PRIVATE_REASONING' }))
  assert.equal(activity.current(), null)
  activity.item('api-retry', item('api-retry', { kind: 'notice', title: '正在重试模型请求', text: '第 2 次重试；HTTP 429', state: 'done' }))
  assert.equal(activity.current()?.kind, 'retry')
  activity.item('reply', item('reply', { kind: 'assistant', text: 'PRIVATE_ANSWER' }))
  assert.equal(activity.current()?.label, '正在生成回复')
  activity.item('reply', item('reply', { kind: 'assistant', state: 'done' }))
  assert.equal(activity.current(), null)
})

test('structured file evidence and private interactions retain their boundaries', () => {
  const activity = new RunActivity('session', 'run', '/project')
  activity.item('file', item('file', { title: '文件改动', text: 'PRIVATE_DIFF' }))
  activity.evidence('file', { kind: 'file', paths: ['src/app.ts'], state: 'running' })
  assert.equal(activity.current()?.label, '正在修改文件 · src/app.ts')
  activity.evidence('file', { kind: 'file', paths: ['src/app.ts'], state: 'failed' })
  assert.equal(activity.current(), null)
  activity.item('secret', item('secret', { kind: 'question', state: 'pending', requestId: 'secret', questions: [{ id: 'q', text: 'PRIVATE_LABEL', secret: true, options: [] }] }))
  assert(!JSON.stringify(activity.current()).includes('PRIVATE'))
  activity.item('secret', item('secret', { kind: 'question', state: 'approved' }))
  activity.item('echo', item('echo', { title: 'echo PRIVATE_VALUE' }))
  assert.equal(activity.current()?.label, '正在处理当前请求')
  assert(!activity.failure('PRIVATE_ERROR').label.includes('PRIVATE'))
  const other = new RunActivity('session', 'run', '/project')
  assert(!other.failure('API_KEY=PRIVATE_TOKEN https://user:PRIVATE_PASSWORD@example.invalid error').label.includes('PRIVATE'))
})

async function until(predicate: () => boolean) {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.fail('Timed out waiting for runtime activity')
}

test('manager snapshots isolate concurrent activity, stop and failed runs without persisting native summaries', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-activity-')), data = join(home, 'data')
  let store = new Store(data), manager = new Manager(store, () => {})
  try {
    const command = join(home, 'acp')
    copyFileSync(fileURLToPath(new URL('./fixtures/acp-runtime-agent.mjs', import.meta.url)), command); chmodSync(command, 0o755)
    await manager.configureAgent('antigravity', command)
    const sessions = []
    for (const [name, config] of [['first', { scenario: 'activity' }], ['second', { stopReason: 'unexpected' }]] as const) {
      const path = join(home, name); mkdirSync(path); writeFileSync(join(path, '.acp-runtime-fixture.json'), JSON.stringify(config))
      const project = await manager.addProject(path)
      // Seed the native index directly: this protocol fixture has no history-list endpoint.
      sessions.push(store.createSession(project.id, 'antigravity', '', undefined, 'native'))
    }
    const [first, second] = sessions
    manager.send(first!.id, 'run'); manager.send(second!.id, 'fail')
    await until(() => manager.snapshot().workActivities?.length === 2)
    const snapshot = manager.snapshot()
    assert.equal(snapshot.workActivities!.find(activity => activity.sessionId === first!.id)?.label, '正在执行 · 读取 src/navigation.ts')
    assert.equal(snapshot.workActivities!.find(activity => activity.sessionId === second!.id)?.kind, 'failure')
    assert(!JSON.stringify(snapshot.workActivities).includes('PRIVATE_TOOL_BODY'))
    assert.equal(workEntries(snapshot).find(entry => entry.session.id === second!.id)?.activity?.kind, 'failure')
    await manager.stop(first!.id)
    assert(!manager.snapshot().workActivities!.some(activity => activity.sessionId === first!.id))
    await until(() => store.session(first!.id).state === 'idle')
    assert.equal(store.session(second!.id).state, 'error')
    // A fresh run must immediately clear the previous failure summary.
    manager.send(second!.id, 'retry')
    assert(!manager.snapshot().workActivities!.some(activity => activity.sessionId === second!.id))
    await until(() => store.session(second!.id).state === 'error')
    const db = new DatabaseSync(join(data, 'kona.sqlite'), { readOnly: true })
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get()!.n, 0); db.close()
    await manager.close(); store = new Store(data); manager = new Manager(store, () => {})
    assert.deepEqual(manager.snapshot().workActivities, [])
    assert.equal(workEntries(manager.snapshot()).find(entry => entry.session.id === second!.id)?.state, '运行失败')
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('stale activity and unavailable handoffs do not become actionable', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-activity-ui-')), store = new Store(home)
  try {
    const project = store.addProject(home), session = store.createSession(project.id, 'claude')
    const snapshot: Snapshot = { projects: store.projects(), sessions: [session], agents: [
      { id: 'codex', name: 'Codex', command: '/codex', installed: true, supported: true, accountConnected: true, version: null, detail: '', probe: null, transport: 'codex' },
    ], latestRuns: [{ id: 'new', sessionId: session.id, status: 'running', startedAt: 1, endedAt: null }], workActivities: [
      { sessionId: session.id, runId: 'old', kind: 'tool', label: 'Old command' },
    ] }
    session.state = 'running'
    assert.equal(workEntries(snapshot)[0]!.activity, null)
    assert.equal(canHandoff(snapshot, session), false)
    session.state = 'idle'
    assert.equal(canHandoff(snapshot, session), true)
    snapshot.sessions.push({ ...session, id: 'competing', state: 'awaiting' })
    assert.equal(canHandoff(snapshot, session), false)
    snapshot.sessions.pop(); session.historyMode = 'native'
    assert.equal(canHandoff(snapshot, session), false)
    session.nativeId = 'native'
    assert.equal(canHandoff(snapshot, session), true)
    snapshot.agents[0]!.accountConnected = false
    assert.equal(canHandoff(snapshot, session), false)
    session.state = 'awaiting'; snapshot.workActivities![0] = { sessionId: session.id, runId: 'new', kind: 'request', label: 'Expired', requestId: 'old', itemId: 'old' }
    snapshot.pending = []
    assert.equal(workEntries(snapshot)[0]!.activity, null)
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})
