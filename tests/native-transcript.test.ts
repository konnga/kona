import test from 'node:test'
import assert from 'node:assert/strict'
import { NativeTranscript, emptyNativeTranscript, nativeHistoryCoversRuntime } from '../src/renderer/src/native-transcript.ts'
import type { ChatItem, SessionDetail } from '../src/shared/protocol.ts'
import type { NativeHistoryPage } from '../src/shared/native-history.ts'

const item = (id: string, text = id): ChatItem => ({ id, sessionId: 'native', runId: '', kind: 'assistant', title: '', text, state: 'done', createdAt: 1 })
const detail = (id = 'local', state: SessionDetail['session']['state'] = 'idle', linked = true): SessionDetail => ({ session: { id, agentId: 'codex', nativeId: `native-${id}`, nativeLinked: linked, historyMode: 'local', projectId: 'p', cwd: '/project', createdAt: 1, updatedAt: 1, state, archived: false, title: 'Native', model: '', worktree: false, baseCommit: null, handoffFrom: null }, items: [] })
const page = (id: string, items: ChatItem[], cursor: string | null = null): NativeHistoryPage => ({ thread: { id: `native-${id}`, agentId: 'codex', title: 'Native', cwd: '/project', createdAt: 1, updatedAt: 1, active: false, linkedSessionId: id }, items, nextCursor: cursor })

test('returning from a child restores loaded parent pages and rejects another or active native identity', async () => {
  const state = emptyNativeTranscript(), pending: Array<(page: NativeHistoryPage) => void> = []
  const native = new NativeTranscript(state, { nativeHistory: () => new Promise(resolve => pending.push(resolve)) })
  const initial = native.select(detail('parent')); await Promise.resolve(); pending[0]!(page('parent', [item('latest')], 'older')); await initial
  const older = native.earlier(); await Promise.resolve(); pending[1]!(page('parent', [item('old')], 'oldest')); await older
  const saved = native.captureView(); assert(saved)
  await native.select(detail('child', 'running')); assert.equal(native.restoreView(saved), false)
  const returning = native.select(detail('parent')); await Promise.resolve()
  assert.equal(native.restoreView(saved), true)
  pending[2]!(page('parent', [item('late new page')])); await returning
  assert.deepEqual(state.items.map(item => item.id), ['old', 'latest']); assert.equal(state.cursor, 'oldest')
  native.update(detail('parent', 'running')); assert.equal(native.restoreView(saved), false); assert.equal(native.captureView(), null)
  const changed = detail('parent'); changed.session.updatedAt = 2; native.update(changed)
  assert.equal(native.restoreView(saved), false)
  native.dispose()
})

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

test('execution invalidates history in flight; only matching native identities and complete content replace a fast finished run', async () => {
  const state = emptyNativeTranscript(), pending: Array<(page: NativeHistoryPage) => void> = []
  const native = new NativeTranscript(state, { nativeHistory: () => new Promise(resolve => pending.push(resolve)) })
  const loading = native.select(detail()); await Promise.resolve()
  native.runAccepted('local'); assert.equal(state.source, 'runtime')
  pending[0]!(page('local', [item('stale')])); await loading; assert.deepEqual(state.items, [])
  const finishedDetail = detail('local', 'idle'); finishedDetail.items = [{ ...item('runtime'), turnId: 'turn', nativeItemId: 'message', text: 'fresh' }]
  native.update(finishedDetail); await Promise.resolve()
  assert.equal(state.source, 'runtime'); assert(state.loading)
  const finished = native.showNative(); pending[1]!(page('local', [{ ...item('fresh'), turnId: 'turn', nativeItemId: 'message' }])); await finished
  assert.equal(state.source, 'native')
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
  native.runAccepted('local'); native.update(detail('local', 'idle', false)); await native.showNative(); assert.equal(reads, 2); assert.equal(state.source, 'runtime')
  await native.select(detail('local', 'running')); assert.equal(reads, 2); assert.equal(state.source, 'runtime')
  native.update(detail('local', 'idle')); await native.showNative(); assert.equal(reads, 3)
})

test('new native-only sessions load vendor history after restart even without an imported-session marker', async () => {
  const state = emptyNativeTranscript(), source = detail('local', 'idle', false)
  source.session.historyMode = 'native'; source.items = [{ ...item('summary'), kind: 'notice', title: '临时运行记录已释放' }]
  const native = new NativeTranscript(state, { nativeHistory: async () => page('local', [item('durable native history')]) })
  await native.select(source); assert.equal(state.source, 'native'); assert.equal(state.items[0]?.text, 'durable native history')
})

test('late native persistence, partial output and read failures never erase live results; explicit history switches commit atomically', async () => {
  let response: NativeHistoryPage | Error = page('local', [item('old')])
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => { if (response instanceof Error) throw response; return response } })
  await native.select(detail()); native.runAccepted('local')
  const finished = detail(); finished.items = [{ ...item('new', 'COMPLETE_REPLY'), turnId: 'turn', nativeItemId: 'answer' }]
  native.update(finished); await native.showNative()
  assert.equal(state.source, 'runtime'); assert.equal(state.items[0]?.text, 'old')
  response = new Error('not flushed'); await native.showNative()
  assert.equal(state.source, 'runtime'); assert.equal(state.error, 'not flushed')
  response = page('local', []); await native.showNative()
  assert.equal(state.source, 'runtime'); assert.match(state.error, /暂未返回/)
  response = page('local', [{ ...item('history', 'COMPLETE_REPLY'), turnId: 'turn', nativeItemId: 'answer' }]); await native.showNative()
  assert.equal(state.source, 'native'); assert.equal(state.items[0]?.text, 'COMPLETE_REPLY')
  const tool = { ...item('t'), kind: 'tool' as const, turnId: 'turn', nativeItemId: 't', tool: { phase: 'complete' as const, input: 'command', output: 'FULL' } }
  assert.equal(nativeHistoryCoversRuntime([tool], [{ ...tool, tool: { ...tool.tool, output: 'PARTIAL' } }]), false)
  assert.equal(nativeHistoryCoversRuntime([item('same-text')], [item('same-text')]), false)
})

test('loaded native context remains visible while a new native-only run streams; later runs retain prior window output', async () => {
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => page('local', [item('old')]) })
  const source = detail(); source.session.historyMode = 'native'; await native.select(source)
  const live = detail('local', 'running'); live.session.historyMode = 'native'; live.items = [{ ...item('user1'), kind: 'user', runId: 'one' }]
  native.update(live); native.runAccepted('local')
  assert.deepEqual(state.runtimePrefix.map(item => item.id), ['old'])
  const next = { ...live, items: [{ ...item('user2'), kind: 'user' as const, runId: 'two' }] }
  native.update(next)
  assert.deepEqual(state.runtimePrefix.map(item => item.id), ['old', 'user1'])
  await native.select(detail('other', 'running'))
  assert.deepEqual(state.runtimePrefix, [])
})

test('accepting a prompt from native history does not append a duplicate copy of the preceding runtime turn', async () => {
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => page('local', [item('native-old', 'answer')]) })
  const old = detail(); old.session.historyMode = 'native'; old.items = [{ ...item('runtime-old', 'same turn'), kind: 'user', runId: 'old-run' }]
  await native.select(old); native.runAccepted('local')
  const live = detail('local', 'running'); live.session.historyMode = 'native'; live.items = [{ ...item('next-user'), kind: 'user', runId: 'next-run' }]
  native.update(live)
  assert.deepEqual(state.runtimePrefix.map(item => item.id), ['native-old'])
})
