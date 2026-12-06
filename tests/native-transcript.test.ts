import test from 'node:test'
import assert from 'node:assert/strict'
import { NativeTranscript, emptyNativeTranscript } from '../src/renderer/src/native-transcript.ts'
import type { ChatItem, SessionDetail } from '../src/shared/protocol.ts'
import type { NativeHistoryPage } from '../src/shared/native-history.ts'

const item = (id: string, text = id): ChatItem => ({ id, sessionId: 'native', runId: '', kind: 'assistant', title: '', text, state: 'done', createdAt: 1 })
const detail = (id = 'local', state: SessionDetail['session']['state'] = 'idle', linked = true): SessionDetail => ({ session: { id, agentId: 'codex', nativeId: `native-${id}`, nativeLinked: linked, historyMode: 'local', projectId: 'p', cwd: '/project', createdAt: 1, updatedAt: 1, state, archived: false, title: 'Native', model: '', worktree: false, baseCommit: null, handoffFrom: null }, items: [] })
const page = (id: string, items: ChatItem[], cursor: string | null = null): NativeHistoryPage => ({ thread: { id: `native-${id}`, agentId: 'codex', title: 'Native', cwd: '/project', createdAt: 1, updatedAt: 1, active: false, linkedSessionId: id }, items, nextCursor: cursor })

test('native main view loads linked history, deduplicates earlier pages and ignores stale responses from another chat', async () => {
  const state = emptyNativeTranscript()
  const pending: Array<(page: NativeHistoryPage) => void> = []
  const native = new NativeTranscript(state, { nativeHistory: () => new Promise(resolve => pending.push(resolve)) })
  const first = native.select(detail('a')); await Promise.resolve()
  const second = native.select(detail('b')); await Promise.resolve()
  pending[1]!(page('b', [item('latest')], 'older')); await second
  pending[0]!(page('a', [item('wrong chat')])); await first
  assert.equal(state.sessionId, 'b'); assert.deepEqual(state.items.map(i => i.id), ['latest'])
  const older = native.earlier(); await Promise.resolve(); pending[2]!(page('b', [item('old'), item('latest')], null)); await older
  assert.deepEqual(state.items.map(i => i.id), ['old', 'latest'])
  native.dispose()
})

test('execution invalidates history in flight; a fast completed run refreshes native history even without observing running', async () => {
  const state = emptyNativeTranscript(), pending: Array<(page: NativeHistoryPage) => void> = []
  const native = new NativeTranscript(state, { nativeHistory: () => new Promise(resolve => pending.push(resolve)) })
  const loading = native.select(detail()); await Promise.resolve()
  native.runAccepted('local'); assert.equal(state.source, 'runtime')
  pending[0]!(page('local', [item('stale')])); await loading; assert.deepEqual(state.items, [])
  native.update(detail('local', 'idle')); await Promise.resolve()
  assert.equal(state.source, 'native')
  const finished = native.refresh(); pending[1]!(page('local', [item('fresh')])); await finished
  assert.equal(state.items[0]?.text, 'fresh')
})

test('failed/cancelled runs stay on runtime records; explicit runtime view is not overwritten on completion', async () => {
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => page('local', [item('history')]) })
  await native.select(detail()); native.runAccepted('local'); native.update(detail('local', 'error'))
  assert.equal(state.source, 'runtime')
  await native.showNative(); assert.equal(state.source, 'native')
  native.runAccepted('local'); const stopped = detail(); stopped.items.push({ ...item('stop'), kind: 'notice', title: '已停止' }); native.update(stopped)
  assert.equal(state.source, 'runtime')
  await native.select(stopped); assert.equal(state.source, 'runtime')
  await native.showNative(); native.showRuntime(); native.runAccepted('local'); native.update(detail())
  assert.equal(state.source, 'runtime')
})

test('failed refresh keeps the previous native snapshot with a visible error; foreign native identity is never shown', async () => {
  let result: NativeHistoryPage | Error = page('local', [item('original')])
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => { if (result instanceof Error) throw result; return result } })
  await native.select(detail()); result = new Error('Native file removed')
  await native.refresh(); assert.equal(state.error, 'Native file removed'); assert.equal(state.items[0]?.text, 'original'); assert.equal(state.hasSnapshot, true)
  result = page('other', [item('foreign')]); await native.refresh(); assert.match(state.error, /不同会话/); assert.equal(state.items[0]?.text, 'original')
  native.showRuntime(); assert.equal(state.source, 'runtime')
})

test('unlinked conversations keep current runtime behavior; opening while running does not read native history', async () => {
  let reads = 0
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => { reads++; return page('local', []) } })
  await native.select(detail('local', 'idle', false)); assert.equal(reads, 0)
  await native.showNative(); assert.equal(reads, 1)
  native.runAccepted('local'); native.update(detail('local', 'idle', false)); await native.refresh(); assert.equal(reads, 2); assert.equal(state.source, 'native')
  await native.select(detail('local', 'running')); assert.equal(reads, 2); assert.equal(state.source, 'runtime')
  native.update(detail('local', 'idle')); await native.refresh(); assert.equal(reads, 3)
})

test('new native-only sessions load vendor history after restart even without an imported-session marker', async () => {
  const state = emptyNativeTranscript(), source = detail('local', 'idle', false)
  source.session.historyMode = 'native'; source.items = [{ ...item('summary'), kind: 'notice', title: '临时运行记录已释放' }]
  const native = new NativeTranscript(state, { nativeHistory: async () => page('local', [item('durable native history')]) })
  await native.select(source); assert.equal(state.source, 'native'); assert.equal(state.items[0]?.text, 'durable native history')
})
