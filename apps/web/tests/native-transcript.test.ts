import test from 'node:test'
import assert from 'node:assert/strict'
import { NativeTranscript, emptyNativeTranscript, nativeHistoryCoversRuntime } from '@kona/web/native-transcript'
import type { ChatItem, SessionDetail } from '@kona/shared/protocol'
import type { NativeHistoryPage } from '@kona/shared/native-history'

const item = (id: string, text = id): ChatItem => ({ id, sessionId: 'native', runId: '', kind: 'assistant', title: '', text, state: 'done', createdAt: 1 })
const detail = (id = 'local', state: SessionDetail['session']['state'] = 'idle', linked = true): SessionDetail => ({ session: { id, agentId: 'codex', nativeId: `native-${id}`, nativeLinked: linked, historyMode: 'local', projectId: 'p', cwd: '/project', createdAt: 1, updatedAt: 1, state, archived: false, title: 'Native', model: '', worktree: false, baseCommit: null, handoffFrom: null }, items: [] })
const page = (id: string, items: ChatItem[], cursor: string | null = null): NativeHistoryPage => ({ thread: { id: `native-${id}`, agentId: 'codex', title: 'Native', cwd: '/project', createdAt: 1, updatedAt: 1, active: false, linkedSessionId: id }, items, nextCursor: cursor })

test('opening external active history keeps reading available while preserving its execution guard across older pages', async () => {
  const state = emptyNativeTranscript(); let active = true
  const native = new NativeTranscript(state, { nativeHistory: async input => {
    const result = page('local', [item(input.cursor ? 'old' : 'current')], input.cursor ? null : 'older')
    result.thread.active = input.cursor ? false : active
    return result
  } })
  await native.select(detail()); assert.equal(state.source, 'native'); assert.equal(state.nativeActive, true); assert.equal(state.items[0]?.text, 'current')
  await native.earlier(); assert.equal(state.nativeActive, true)
  active = false; await native.poll(); assert.equal(state.nativeActive, false)
  native.showRuntime(); assert.equal(state.nativeActive, false); native.dispose()
})

test('current work is independent of earlier pages and stale snapshots cannot revive another chat questions', async () => {
  const state = emptyNativeTranscript(), work = { turnId: 'turn', observedAt: 1, coverage: 'complete' as const, questions: [item('question')] }
  const native = new NativeTranscript(state, { nativeHistory: async input => ({ ...page('local', [item(input.cursor ? 'older' : 'new')], input.cursor ? null : 'before'), currentWork: input.cursor ? null : work }) })
  await native.select(detail()); assert.equal(state.currentWork, work)
  await native.earlier(); assert.equal(state.currentWork, work)
  native.showRuntime(); assert.equal(state.currentWork, null)
  native.dispose()
})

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

test('polling preserves older pages, updates partial replies and bridges new pages without duplicates', async () => {
  const state = emptyNativeTranscript()
  let phase = 'initial'
  const requests: unknown[] = []
  const native = new NativeTranscript(state, { nativeHistory: async input => {
    requests.push(input)
    if (phase === 'initial') return page('local', [item('b'), item('c', 'partial')], 'old')
    if (phase === 'older') return page('local', [item('a')], 'oldest')
    if (phase === 'increment') return page('local', [item('c', 'partial reply complete'), item('d')], 'new-old')
    if (!input.cursor) return page('local', [item('g'), item('h')], 'bridge')
    assert.equal(input.cursor, 'bridge')
    return page('local', [item('d'), item('e'), item('f')], 'more-older')
  } })
  await native.select(detail())
  phase = 'older'; await native.earlier()
  phase = 'increment'; await native.poll()
  assert.deepEqual(state.items.map(item => item.id), ['a', 'b', 'c', 'd'])
  assert.equal(state.items[2]!.text, 'partial reply complete'); assert.equal(state.cursor, 'oldest')
  phase = 'bridge'; await native.poll()
  assert.deepEqual(state.items.map(item => item.id), ['a','b','c','d','e','f','g','h'])
  assert.equal(state.cursor, 'oldest')
  assert(requests.every(input => (input as {sessionId: string}).sessionId === 'local'))
  native.dispose()
})

test('watch timer pauses with hidden view, runtime source and disposal; unchanged polls preserve item identity', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let reads = 0
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => { reads++; return page('local', [item('one')]) } })
  await native.select(detail()); const saved = state.items
  native.setWatching(true); t.mock.timers.tick(2000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 2); assert.equal(state.items, saved)
  native.setWatching(false); t.mock.timers.tick(10000)
  assert.equal(reads, 2)
  native.setWatching(true); native.showRuntime(); t.mock.timers.tick(10000)
  assert.equal(reads, 2)
  await native.showNative(); native.dispose(); t.mock.timers.tick(10000)
  assert.equal(reads, 3)
})

test('late poll from another chat and failed refresh cannot replace the last readable snapshot', async () => {
  const state = emptyNativeTranscript()
  let delayed = false, resolve!: (value: NativeHistoryPage) => void
  const native = new NativeTranscript(state, { nativeHistory: async input => {
    if (delayed && input.nativeId === 'native-local') return new Promise(done => { resolve = done })
    return page('other', [item('other')])
  } })
  await native.select(detail('other'))
  delayed = true
  const initial = native.select(detail('local')); await Promise.resolve(); resolve(page('local', [item('old')])); await initial
  const poll = native.poll(); await Promise.resolve()
  await native.select(detail('other')); resolve(page('local', [item('wrong')]))
  await poll; assert.deepEqual(state.items.map(item => item.id), ['other'])
  native.dispose()
})

test('an empty external snapshot preserves previously displayed content and retries later', async () => {
  let empty = false
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => page('local', empty ? [] : [item('answer')]) })
  await native.select(detail()); empty = true; await native.poll()
  assert.deepEqual(state.items.map(item => item.id), ['answer'])
  assert.match(state.error, /保留/)
  native.dispose()
})

test('resuming observation catches up immediately and repeated visibility notifications do not postpone polling', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let reads = 0
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => { reads++; return page('local', [item(String(reads))]) } })
  await native.select(detail())
  native.setWatching(true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 2)
  for(let i = 0; i < 3; i++) { t.mock.timers.tick(600); native.setWatching(true) }
  t.mock.timers.tick(200)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 3)
  native.setWatching(false); t.mock.timers.tick(10000)
  assert.equal(reads, 3)
  native.setWatching(true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads, 4)
  native.dispose()
})

test('native activity updates even without new text, survives older pagination, and clears on source/session change', async () => {
  const state=emptyNativeTranscript(), now=Date.now()
  let activity = {turnId:'turn',state:'running' as const,startedAt:now,updatedAt:now,observedAt:now}
  const native=new NativeTranscript(state,{nativeHistory:async input=>({...page('local',[item('user')],input.cursor?null:'older'),...(input.cursor?{}:{activity})})})
  await native.select(detail());assert.equal(state.activity?.state,'running')
  await native.earlier();assert.equal(state.activity?.state,'running')
  activity={...activity,observedAt:now+5000}
  const items=state.items;await native.poll();assert.equal(state.items,items);assert.equal(state.activity?.observedAt,now+5000)
  native.showRuntime();assert.equal(state.activity,null)
  await native.select(null);assert.equal(state.activity,null)
  native.dispose()
})

test('a cold open restores current progress before a tool-filled page without replacing the latest goal', async () => {
  const state = emptyNativeTranscript(), now = Date.now()
  const context = { ...item('p1', 'First update'), turnId: 'turn' }
  const middle = { ...item('p2', 'Second update'), turnId: 'turn' }
  const tool = { ...item('tool'), kind: 'tool' as const, turnId: 'turn' }
  const goal = { threadId: 'native-local', objective: 'Keep going', status: 'active' as const, timeUsedSeconds: 73, tokenBudget: null, tokensUsed: 42, createdAt: 1, updatedAt: 2 }
  const native = new NativeTranscript(state, { nativeHistory: async input => {
    if (input.cursor) return page('local', [context, middle], 'older')
    const result = page('local', [tool], 'earlier')
    result.activity = { turnId: 'turn', state: 'running', startedAt: now, updatedAt: now, observedAt: now }
    result.currentWork = { turnId: 'turn', coverage: 'complete', questions: [], observedAt: now, outputContextStartId: context.id }
    result.thread.goal = goal
    return result
  } })
  await native.select(detail())
  assert.deepEqual(state.items.map(i => i.id), ['p1', 'p2', 'tool'])
  assert.equal(state.cursor, 'older')
  assert.equal(state.thread?.goal, goal)
  await native.poll()
  assert.deepEqual(state.items.map(i => i.id), ['p1', 'p2', 'tool'])
  assert.equal(state.cursor, 'older')
  native.dispose()
})

test('rollout changes coalesce, follow an in-flight read and only wake the selected visible chat', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = emptyNativeTranscript()
  let reads = 0, release: (() => void) | undefined
  const native = new NativeTranscript(state, { nativeHistory: async () => {
    if (++reads === 3) await new Promise<void>(resolve => { release = resolve })
    return page('local', [item('reply', String(reads))])
  } })
  await native.select(detail()); native.setWatching(true)
  const settle = () => new Promise<void>(resolve => setImmediate(resolve))
  await settle()
  assert.equal(reads, 2)
  native.rolloutChanged('other'); t.mock.timers.tick(150); await settle()
  assert.equal(reads, 2)
  native.rolloutChanged('local'); native.rolloutChanged('local'); t.mock.timers.tick(150); await settle()
  assert.equal(reads, 3)
  native.rolloutChanged('local'); release!(); await settle()
  t.mock.timers.tick(150); await settle()
  assert.equal(state.items[0]?.text, '4')
  native.setWatching(false); native.rolloutChanged('local'); t.mock.timers.tick(10000); await settle()
  assert.equal(reads, 4)
  native.dispose()
})

test('ZCode history follows a vendor at work: slower idle poll, and change-triggered reads keep their spacing', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const zcode = detail(); zcode.session = { ...zcode.session, agentId: 'zcode' }
  let reads = 0
  const history = (): NativeHistoryPage => ({ ...page('local', [item('reply', String(reads))]), thread: { ...page('local', []).thread, agentId: 'zcode' } })
  const state = emptyNativeTranscript(), native = new NativeTranscript(state, { nativeHistory: async () => { reads++; return history() } })
  await native.select(zcode); native.setWatching(true)
  const settle = () => new Promise<void>(resolve => setImmediate(resolve))
  await settle(); assert.equal(reads, 2)
  t.mock.timers.tick(9000); await settle()
  assert.equal(reads, 2, 'an idle ZCode chat waits ten seconds: every read starts an app-server')
  t.mock.timers.tick(1000); await settle()
  assert.equal(reads, 3)
  native.rolloutChanged('local'); t.mock.timers.tick(1999); await settle()
  assert.equal(reads, 3, 'a change right after a read waits for the spacing window instead of starting another process')
  t.mock.timers.tick(1); await settle()
  assert.equal(reads, 4)
  native.dispose()
})
