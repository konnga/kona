import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceBrowsers } from '../src/renderer/src/workspace-browsers.ts'
import type { WorkspaceTab } from '../src/renderer/src/workspace-tabs.ts'
import type { BrowserState, BrowserTab } from '../src/shared/browser.ts'
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
type Tab = Extract<WorkspaceTab, { kind: 'browser' }>
const page = (id: string, title = id): BrowserTab => ({ id, title, url: 'http://localhost/', loading: false, canGoBack: false, canGoForward: false, error: null })
const snapshot = (revision: number, tabs: BrowserTab[], activeId = tabs.at(-1)?.id ?? null): BrowserState => ({ revision, tabs, activeId })
const tab = (id: string): Tab => ({ id, scope: 'parent', kind: 'browser', title: '浏览器', session: null, browserId: null })
function fixture(t: test.TestContext) {
  const tabs: Tab[] = [], errors: string[] = [], failed: string[] = [], closed: string[] = []
  let listener: (state: BrowserState) => void = () => {}, stopped = false
  const bridge = {
    browserState: async () => snapshot(0, []), browserOpen: async (_url?: string) => snapshot(1, [page('one')]),
    browserClose: async (id: string) => { closed.push(id); return snapshot(2, []) },
    onBrowserChange: (callback: typeof listener) => { listener = callback; return () => { stopped = true } },
  }
  const state = { creating: false, errors: new Map<string, string>() }
  const controller = new WorkspaceBrowsers(state, { bridge: () => bridge, tabs: () => tabs,
    restore: value => { const item = tab(value.id); tabs.push(item); return item },
    failed: (item, message) => { failed.push(item.id); errors.push(message) }, error: message => { errors.push(message) },
  })
  t.after(() => controller.dispose())
  return { controller, bridge, state, tabs, errors, failed, closed, emit: (state: BrowserState) => listener(state), stopped: () => stopped }
}

test('open response binds only its own page while concurrent popup notifications are buffered', async t => {
  const f = fixture(t), opening = deferred<BrowserState>(), original = tab('original')
  f.tabs.push(original); f.bridge.browserOpen = () => opening.promise
  await f.controller.start()
  const job = f.controller.open(original)
  f.emit(snapshot(3, [page('popup'), page('one', 'new title')], 'popup'))
  assert.equal(f.tabs.length, 1); assert.equal(original.browserId, null)
  opening.resolve(snapshot(2, [page('one')], 'one')); await job
  assert.equal(original.browserId, 'one'); assert.equal(original.title, 'new title')
  assert.equal(f.tabs.find(item => item.id === 'popup')?.browserId, 'popup')
  f.emit(snapshot(1, [page('one', 'stale')]))
  assert.equal(original.title, 'new title')
})

test('close is deduplicated, failure stays on its original tab, retry preserves the page ID', async t => {
  const f = fixture(t), original = tab('original'); original.browserId = 'one'; f.tabs.push(original)
  f.bridge.browserState = async () => snapshot(1, [page('one')])
  let fail = true, calls = 0
  f.bridge.browserClose = async id => { calls++; assert.equal(id, 'one'); if (fail) throw new Error('retry close'); return snapshot(2, []) }
  const first = f.controller.close(original), second = f.controller.close(original)
  assert.equal(first, second); assert.equal(await first, false); assert.equal(calls, 1)
  assert.equal(f.state.errors.get(original.id), 'retry close')
  assert.equal(original.browserId, 'one')
  fail = false; assert.equal(await f.controller.close(original), true)
  assert.equal(f.state.errors.size, 0); assert.equal(calls, 2)
})

test('lost close response only removes the binding after native absence is confirmed', async t => {
  const f = fixture(t), original = tab('original'); original.browserId = 'one'
  f.bridge.browserClose = async () => { throw new Error('lost response') }
  assert.equal(await f.controller.close(original), true)
  f.bridge.browserState = async () => { throw new Error('unavailable') }
  assert.equal(await f.controller.close(original), false)
  assert.equal(f.state.errors.get(original.id), 'lost response')
})

test('disposal detaches updates and ignores late opens without closing native resources', async t => {
  const f = fixture(t), opening = deferred<BrowserState>(), original = tab('original')
  f.tabs.push(original); f.bridge.browserOpen = () => opening.promise
  await f.controller.start(); const job = f.controller.open(original)
  f.controller.dispose(); opening.resolve(snapshot(1, [page('one')]))
  await job; f.emit(snapshot(2, [page('popup')]))
  assert(f.stopped()); assert.equal(f.tabs.length, 1); assert.equal(original.browserId, null)
  assert.deepEqual(f.closed, []); assert.deepEqual(f.errors, [])
})

test('late initial snapshot cannot overwrite newer native page titles', async t => {
  const f = fixture(t), initial = deferred<BrowserState>()
  f.bridge.browserState = () => initial.promise
  const starting = f.controller.start()
  f.emit(snapshot(2, [page('one', 'current')]))
  initial.resolve(snapshot(1, [page('one', 'old')])); await starting
  assert.equal(f.tabs.length, 1); assert.equal(f.tabs[0]!.title, 'current')
})
