import test from 'node:test'
import assert from 'node:assert/strict'
import { computed, effectScope, ref, shallowRef } from 'vue'
import type { Session } from '../src/shared/protocol.ts'
import type { Task } from '../src/shared/tasks.ts'
import type { RunResultTarget } from '../src/shared/run-results.ts'
import type { ConversationReadingSnapshot } from '../src/renderer/src/use-conversation-reading.ts'
import { useCollaborationNavigation } from '../src/renderer/src/use-collaboration-navigation.ts'

function task(id: string): Task { return { id, projectId: 'project', title: id, goal: 'goal', plan: '', status: 'todo', revision: 1, sessionIds: [id], currentSessionId: id, createdAt: 1, updatedAt: 1, acceptedAt: null, reviewRunId: null, reviewRevision: null, latestRun: null } }
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done }); return { promise, resolve } }
function fixture(t: test.TestContext) {
  const scope = effectScope(), activeId = ref('parent'), tasks = [task('parent'), task('child')]
  const session = computed(() => ({ id: activeId.value } as Session)), sessionTask = computed(() => tasks.find(task => task.sessionIds.includes(activeId.value)))
  const workspace = { open: ref(true), view: ref('task'), result: shallowRef<RunResultTarget | null>({ sessionId: 'parent', runId: 'run' }) }, overviewReturn = ref('parent')
  const saved: ConversationReadingSnapshot = { sessionId: 'parent', source: 'native', nativeView: null, position: { top: 400 }, follow: false, search: { open: true, query: 'match', index: 2, origin: { position: { top: 300 }, follow: false } } }
  const calls: string[] = [], pending = new Map<string, Promise<void>>()
  let afterReading: Promise<void> | null = null
  async function select(id: string) {
    navigation.beforeSelect(id)
    activeId.value = id
    overviewReturn.value = ''
    await pending.get(id)
  }
  const navigation = scope.run(() => useCollaborationNavigation({
    activeId, session, sessionTask, tasks: () => tasks, active: () => true, select,
    execute: async task => { calls.push(`execute:${task.id}`); await select(task.currentSessionId) },
    revealConversation: () => { workspace.open.value = false },
    openWorkspace: view => { workspace.view.value = view; calls.push(`view:${view}`) },
    openResults: id => { calls.push(`results:${id}`) }, openRequest: async item => { calls.push(`request:${item.sessionId}`) },
    workspace, overviewReturn,
    reading: { capture: () => saved, clearSearch: () => {}, restore: async (view, valid) => { assert.equal(view, saved); await afterReading; if (!valid()) return false; calls.push('reading'); return true } },
    capturePosition: () => ({ taskId: 'parent', childId: 'child', top: 20, action: 'open' }),
    restorePosition: async (_position, valid) => { if (valid()) calls.push('focus') },
  }))!
  t.after(() => scope.stop())
  return { navigation, select, tasks, activeId, calls, workspace, overviewReturn, pending, delayReading: (value: Promise<void>) => { afterReading = value } }
}

test('child visit restores parent workspace, overview, reading state and collaboration focus', async t => {
  const f = fixture(t)
  await f.navigation.openCollaboration({ task: f.tasks[1]!, view: 'task' })
  assert.equal(f.activeId.value, 'child')
  f.workspace.view.value = 'files'; f.workspace.result.value = null
  await f.navigation.returnToParent()
  assert.equal(f.activeId.value, 'parent')
  assert.equal(f.workspace.open.value, true)
  assert.equal(f.workspace.view.value, 'task')
  assert.deepEqual(f.workspace.result.value, { sessionId: 'parent', runId: 'run' })
  assert.equal(f.overviewReturn.value, 'parent')
  assert.deepEqual(f.calls, ['view:task', 'reading', 'focus'])
  assert.equal(f.navigation.collaborationReturn.value, null)
})

test('a late child open cannot change a newer navigation even when the session ID matches again', async t => {
  const f = fixture(t), wait = deferred()
  f.pending.set('child', wait.promise)
  const job = f.navigation.openCollaboration({ task: f.tasks[1]!, view: 'results' })
  await f.select('other')
  const back = f.select('child')
  wait.resolve(); await Promise.all([job, back])
  assert.deepEqual(f.calls, [])
  assert.equal(f.navigation.collaborationReturn.value, null)
})

test('late parent restoration cannot steal focus after another navigation', async t => {
  const f = fixture(t), wait = deferred()
  await f.navigation.openCollaboration({ task: f.tasks[1]!, view: 'conversation' })
  f.delayReading(wait.promise)
  const returning = f.navigation.returnToParent()
  await Promise.resolve()
  await f.select('other'); await f.select('parent')
  wait.resolve(); await returning
  assert.deepEqual(f.calls, [])
})

test('child handoff keeps the parent return and direct child navigation can use its parent', async t => {
  const f = fixture(t)
  f.tasks[1]!.sessionIds.push('handoff')
  await f.navigation.openCollaboration({ task: f.tasks[1]!, view: 'conversation' })
  await f.select('handoff')
  assert(f.navigation.collaborationReturn.value)
  await f.navigation.openRelatedSession('parent')
  assert.equal(f.activeId.value, 'parent')
  f.navigation.clear()
  await f.select('child')
  await f.navigation.returnToParent(f.tasks[0])
  assert.equal(f.activeId.value, 'parent')
})

test('new task revision determines the current child session and matching result run', async t => {
  const f = fixture(t), original = { ...f.tasks[1]! }
  Object.assign(f.tasks[1]!, { revision: 2, currentSessionId: 'handoff', sessionIds: ['child', 'handoff'], latestRun: { id: 'latest', sessionId: 'handoff', status: 'completed', startedAt: 1, endedAt: 2 } })
  await f.navigation.openCollaboration({ task: original, view: 'results' })
  assert.equal(f.activeId.value, 'handoff')
  assert.deepEqual(f.calls, ['results:latest'])
})
