import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session, Snapshot } from '../src/shared/protocol.ts'
import type { Task } from '../src/shared/tasks.ts'
import type { DelegationChild, DelegationDetail, TaskResult } from '../src/shared/delegations.ts'
import { collaborationRows } from '../src/renderer/src/task-collaboration.ts'

function task(id: string): Task { return { id, projectId: 'project', title: id, goal: 'goal', plan: '', status: 'todo', revision: 1, sessionIds: [id], currentSessionId: id, createdAt: 1, updatedAt: 1, acceptedAt: null, reviewRunId: null, reviewRevision: null, latestRun: null } }
function session(id: string): Session { return { id, projectId: 'project', agentId: 'codex', title: id, model: '', state: 'idle', nativeId: null, archived: false, createdAt: 1, updatedAt: 1, cwd: `/project/${id}`, baseCommit: null, worktree: true, handoffFrom: null, nativeLinked: false, historyMode: 'local' } }
function child(value: Task): DelegationChild { return { task: value, baseCommit: 'base', sourceSessionId: 'parent', result: null, stale: false } }
function result(value: Task): TaskResult { return { childId: value.id, parentId: 'parent', childRevision: value.revision, sessionId: value.currentSessionId, runId: 'run', summary: 'reviewed result', cwd: '/project/child', baseCommit: 'base', head: 'head', workspaceRevision: 'fingerprint', files: [], committedCount: 0, createdAt: 1 } }

test('collaboration differentiates execution, acceptance, return and stale results', () => {
  const first = task('first'), second = task('second'), relation: DelegationDetail = { parent: null, children: [child(first), child(second)], result: null }
  const snapshot: Snapshot = { agents: [], projects: [], sessions: [session('first'), session('second')], tasks: [first, second], pending: [] }
  const rows = () => collaborationRows(relation, snapshot, { second: ['first'] })
  assert.equal(rows()[1]!.state, '等待前置任务')
  assert.deepEqual(rows()[1]!.waiting, ['first'])
  first.status = 'in_progress'; first.latestRun = { id: 'run', sessionId: first.id, status: 'completed', startedAt: 1, endedAt: 2 }
  assert.equal(rows()[0]!.state, '待检查')
  first.status = 'review'; assert.equal(rows()[0]!.state, '待验收')
  first.status = 'accepted'; assert.equal(rows()[0]!.state, '待回传')
  relation.children[0]!.result = result(first)
  assert.equal(rows()[0]!.state, '已回传'); assert.deepEqual(rows()[1]!.waiting, [])
  // New snapshot arrives before the relation read: stale accepted data cannot remain usable.
  snapshot.tasks![0] = { ...first, revision: 2, status: 'in_progress' }
  assert.equal(rows()[0]!.state, '结果已过期'); assert.deepEqual(rows()[1]!.waiting, ['first'])
  snapshot.sessions[0]!.state = 'awaiting'
  snapshot.pending = [{ key: 'request', title: first.title, projectId: 'project', sessionId: first.id, taskId: first.id, kind: 'approval', request: { itemId: 'item', requestId: 'request', kind: 'approval', title: 'Write' } }]
  assert.equal(rows()[0]!.state, '等待确认'); assert.equal(rows()[0]!.pending[0]!.key, 'request')
})

test('collaboration follows a handed-off child and queue state instead of an old failed session', () => {
  const original = task('child'), current = { ...original, currentSessionId: 'replacement', sessionIds: ['child', 'replacement'], revision: 2 }
  const relation: DelegationDetail = { parent: null, children: [{ ...child(original), result: result(original) }], result: null }
  const snapshot: Snapshot = { agents: [], projects: [], tasks: [current], sessions: [{ ...session('child'), state: 'error' }, session('replacement')], queueWork: [{ sessionId: 'replacement', taskId: 'child', parentId: 'parent', state: 'queued', batchState: 'paused', reason: '等待前置验收', runId: null }] }
  const row = collaborationRows(relation, snapshot, {})[0]!
  assert.equal(row.entry?.session.id, 'replacement'); assert.equal(row.child.stale, true)
  assert.equal(row.state, '队列已暂停'); assert.equal(row.summary, '等待前置验收')
  relation.children[0]!.result = null; snapshot.queueWork = []
  current.latestRun = { id: 'old-run', sessionId: 'child', status: 'failed', startedAt: 1, endedAt: 2 }
  const fresh = collaborationRows(relation, snapshot, {})[0]!
  assert.equal(fresh.run, null); assert.equal(fresh.state, '待开始')
})
