import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../src/service/store.ts'
import { workEntries } from '../src/renderer/src/work-overview.ts'
import type { Snapshot } from '../src/shared/protocol.ts'
import type { Task } from '../src/shared/tasks.ts'

test('overview follows independent sessions, hides archived work and retains only native run metadata across restart', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-overview-'))
  let store = new Store(home)
  try {
    const project = store.addProject(home)
    const one = store.createSession(project.id, 'claude', '', undefined, 'native')
    const two = store.createSession(project.id, 'codex', '', undefined, 'native')
    const archived = store.createSession(project.id, 'codex')
    store.rename(one.id, '检查接口'); store.rename(two.id, '实现导航')
    const first = store.startRun(one.id, 'PRIVATE_PROMPT')
    store.state(one.id, 'awaiting')
    const second = store.startRun(two.id, 'PRIVATE_PROMPT')
    store.state(two.id, 'running')
    store.startRun(archived.id, 'old')
    store.archive(archived.id, true)
    const snapshot = (): Snapshot => ({ projects: store.projects(), agents: [], sessions: store.sessions(), latestRuns: store.latestRuns(), pending: [] })
    assert.equal(workEntries(snapshot()).find(entry => entry.session.id === one.id)?.group, 'attention')
    assert.equal(workEntries(snapshot()).find(entry => entry.session.id === two.id)?.group, 'running')
    assert.equal(store.latestRuns().length, 2)
    store.endRun(first, 'completed'); store.state(one.id, 'idle')
    store.endRun(second, 'cancelled'); store.state(two.id, 'idle')
    const replacement = store.startRun(one.id, 'PRIVATE_RETRY')
    store.endRun(replacement, 'failed', 'PRIVATE_ERROR'); store.state(one.id, 'error')
    store.close(); store = new Store(home)
    assert.equal(store.latestRuns().find(run => run.sessionId === one.id)?.id, replacement)
    const entries = workEntries(snapshot())
    assert.equal(entries.length, 2)
    assert.equal(entries.find(entry => entry.session.id === one.id)?.state, '运行失败')
    assert.equal(entries.find(entry => entry.session.id === two.id)?.state, '已停止')
    assert(!JSON.stringify(snapshot().latestRuns).includes('PRIVATE'))
    const db = new DatabaseSync(join(home, 'kona.sqlite'), { readOnly: true })
    try { assert.equal(db.prepare('SELECT count(*) AS n FROM items WHERE session_id IN (?,?)').get(one.id, two.id)?.n, 0) }
    finally { db.close() }
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('overview shows queue waiting state without replacing a live approval or retaining an old failed run', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-overview-queue-')), store = new Store(home)
  try {
    const project = store.addProject(home), session = store.createSession(project.id, 'codex')
    const snapshot: Snapshot = {
      projects: store.projects(), sessions: store.sessions(), agents: [],
      queueWork: [{ sessionId: session.id, taskId: 'child', parentId: 'parent', state: 'queued', batchState: 'paused', reason: '等待前置任务', runId: null }],
    }
    assert.equal(workEntries(snapshot)[0]?.group, 'queued')
    assert.equal(workEntries(snapshot)[0]?.state, '队列已暂停')
    snapshot.sessions[0]!.state = 'awaiting'
    assert.equal(workEntries(snapshot)[0]?.state, '等待确认')
    snapshot.sessions[0]!.state = 'idle'
    snapshot.queueWork![0] = { ...snapshot.queueWork![0]!, state: 'failed', runId: 'old-run' }
    snapshot.latestRuns = [{ id: 'new-run', sessionId: session.id, status: 'completed', startedAt: 1, endedAt: 2 }]
    assert.equal(workEntries(snapshot)[0]?.state, '本轮已结束')
    assert.equal(workEntries(snapshot)[0]?.queue, null)
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('completed work asks for a result check without accepting a task or attributing acceptance to a past session', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-overview-results-')), store = new Store(home)
  try {
    const project = store.addProject(home), previous = store.createSession(project.id, 'claude'), current = store.createSession(project.id, 'codex')
    for (const session of [previous, current]) { store.endRun(store.startRun(session.id, 'work'), 'completed'); store.state(session.id, 'idle') }
    const task: Task = { id: 'task', projectId: project.id, title: '目标', goal: '验收要求', plan: '', status: 'in_progress', revision: 1, sessionIds: [previous.id, current.id], currentSessionId: current.id, createdAt: 1, updatedAt: 2, acceptedAt: null, reviewRunId: null, reviewRevision: null, latestRun: store.latestRuns().find(run => run.sessionId === current.id)! }
    const snapshot: Snapshot = { projects: store.projects(), sessions: store.sessions(), agents: [], tasks: [task], latestRuns: store.latestRuns(), pending: [] }
    let entries = workEntries(snapshot)
    assert.equal(entries.find(entry => entry.session.id === current.id)?.state, '待检查结果')
    assert.equal(entries.find(entry => entry.session.id === current.id)?.group, 'attention')
    assert.equal(task.status, 'in_progress')
    task.status = 'accepted'
    entries = workEntries(snapshot)
    assert.equal(entries.find(entry => entry.session.id === current.id)?.state, '已接受')
    assert.equal(entries.find(entry => entry.session.id === previous.id)?.state, '本轮已结束')
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})
