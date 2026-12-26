import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, reactive, ref, shallowRef } from 'vue'
import { useConversationReading } from '@kona/web/use-conversation-reading'
import { emptyNativeTranscript } from '@kona/web/native-transcript'
import type { ChatItem, SessionDetail } from '@kona/shared/protocol'

const item = (id: string): ChatItem => ({ id, sessionId: 'parent', runId: '', kind: 'assistant', state: 'done', title: '', text: `match ${id}`, createdAt: 1 })
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done }); return { promise, resolve } }
async function flush() { await nextTick(); await nextTick() }
function fixture(t: test.TestContext) {
  const scope = effectScope(), activeId = ref('parent'), transcript = reactive(emptyNativeTranscript())
  const detail = shallowRef({ items: [item('one'), item('two'), item('three')] } as SessionDetail)
  const viewport = { scrollTop: 300, scrollHeight: 2000, clientHeight: 200, getBoundingClientRect: () => ({ top: 0 }), querySelectorAll: () => [] } as unknown as HTMLElement
  let missing = 0
  const native = {
    captureNativeView: () => null, restoreNativeView: () => false,
    showNative: async () => { transcript.source = 'native' },
    showRuntime: () => { transcript.source = 'runtime' }, earlierNative: async () => {},
  }
  const reading = scope.run(() => useConversationReading({ activeId, detail, transcript, native,
    visible: () => true, revealConversation: () => {}, missingRequest: () => { missing++ },
  }))!
  reading.scroll.value = { viewport, scrollTo: options => { viewport.scrollTop = options.top! } }
  reading.followOutput.value = false
  t.after(() => scope.stop())
  return { scope, activeId, detail, transcript, viewport, native, reading, missing: () => missing }
}

test('closing search restores the original reading position and follow mode', async t => {
  const { reading, viewport } = fixture(t)
  reading.messageSearchOpen.value = true
  reading.messageQuery.value = 'match'
  reading.moveSearch(-1)
  assert.equal(reading.searchCurrent.value, 'three')
  viewport.scrollTop = 1200
  reading.onScroll()
  reading.messageSearchOpen.value = false
  await flush()
  assert.equal(viewport.scrollTop, 300)
  assert.equal(reading.followOutput.value, false)
})

test('search close and reveal cannot affect a newly selected session', async t => {
  const { reading, activeId, viewport } = fixture(t)
  const reveals: string[] = []
  reading.timeline.value = { reveal: async id => { reveals.push(id) }, showEarlier: async () => {}, promptAt: () => undefined }
  reading.messageSearchOpen.value = true
  reading.messageQuery.value = 'match'
  await nextTick()
  reading.messageSearchOpen.value = false
  reading.selectSession('child', true)
  activeId.value = 'child'
  viewport.scrollTop = 700
  await flush()
  assert.equal(viewport.scrollTop, 700)
  assert.equal(reading.followOutput.value, true)
  assert.equal(reading.messageQuery.value, '')
  assert.deepEqual(reveals, [])
})

test('source switching keeps separate anchors and discards search from the previous source', async t => {
  const { reading, transcript, viewport } = fixture(t)
  transcript.items = [item('native')]
  transcript.source = 'native'
  await flush()
  viewport.scrollTop = 600
  reading.messageSearchOpen.value = true
  reading.messageQuery.value = 'native'
  viewport.scrollTop = 900
  transcript.source = 'runtime'
  await flush()
  assert.equal(reading.messageSearchOpen.value, false)
  assert.equal(viewport.scrollTop, 300)
  transcript.source = 'native'
  await flush()
  assert.equal(viewport.scrollTop, 600)
})

test('parent reading snapshot restores the selected match and the position from before search', async t => {
  const { reading, activeId, viewport, transcript } = fixture(t)
  reading.messageSearchOpen.value = true
  reading.messageQuery.value = 'match'
  reading.moveSearch(1)
  await flush()
  viewport.scrollTop = 800
  const saved = reading.capture()
  reading.selectSession('child', true); activeId.value = 'child'
  transcript.source = 'native'
  await flush()
  reading.selectSession('parent', false); activeId.value = 'parent'
  await flush()
  assert.equal(await reading.restore(saved, () => true), true)
  assert.equal(reading.searchCurrent.value, 'two')
  assert.equal(viewport.scrollTop, 800)
  reading.messageSearchOpen.value = false
  await flush()
  assert.equal(viewport.scrollTop, 300)
  assert.equal(reading.followOutput.value, false)
})

test('late native pagination cannot expand or scroll a different session, including an ABA return', async t => {
  const { reading, native, activeId, viewport } = fixture(t), pending = deferred()
  let expanded = 0
  native.earlierNative = () => pending.promise
  reading.timeline.value = { reveal: async () => {}, showEarlier: async () => { expanded++ }, promptAt: () => undefined }
  const job = reading.earlierNative()
  activeId.value = 'child'; activeId.value = 'parent'; viewport.scrollTop = 900
  pending.resolve(); await job
  assert.equal(expanded, 0)
  assert.equal(viewport.scrollTop, 900)
})

test('request navigation cancels search restoration and matches both item and request identity', async t => {
  const { reading, viewport, missing } = fixture(t)
  const focused: string[] = []
  const card = (requestId: string) => ({ dataset: { pendingItem: 'approval', requestId }, scrollIntoView: () => { viewport.scrollTop = 1100 }, focus: () => { focused.push(requestId) } })
  viewport.querySelectorAll = ((selector: string) => selector === '[data-pending-item]' ? [card('old'), card('current')] : []) as typeof viewport.querySelectorAll
  reading.messageSearchOpen.value = true
  viewport.scrollTop = 800
  await reading.focusRequest({ itemId: 'approval', requestId: 'current', kind: 'approval', title: '' })
  await flush()
  assert.deepEqual(focused, ['current'])
  assert.equal(viewport.scrollTop, 1100)
  assert.equal(reading.followOutput.value, false)
  await reading.focusRequest({ itemId: 'approval', requestId: 'expired', kind: 'approval', title: '' })
  assert.equal(missing(), 1)
})

test('an older prompt jump cannot scroll the next session when its native page arrives late', async t => {
  const { reading, native, activeId, transcript } = fixture(t)
  const pending = deferred(), jumps: string[] = []
  transcript.source = 'native'
  transcript.cursor = 'previous-page'
  native.earlierNative = () => pending.promise
  reading.timeline.value = { reveal: async id => { jumps.push(id) }, showEarlier: async () => {}, promptAt: () => undefined }
  await flush()
  const jump = reading.jumpToPrompt('old-prompt')
  assert.equal(reading.locatingPrompt.value, 'old-prompt')
  activeId.value = 'child'
  transcript.items = [{ ...item('old-prompt'), kind: 'user' }]
  pending.resolve()
  await jump
  assert.deepEqual(jumps, [])
  assert.equal(reading.locatingPrompt.value, '')
})

test('scope disposal cancels pending search restoration', async t => {
  const { reading, viewport, scope } = fixture(t)
  reading.messageSearchOpen.value = true
  viewport.scrollTop = 800
  reading.messageSearchOpen.value = false
  scope.stop()
  await flush()
  assert.equal(viewport.scrollTop, 800)
})

test('late image growth keeps a bottom-following conversation at the newest response', t => {
  const { reading, viewport } = fixture(t)
  reading.followOutput.value = true
  viewport.scrollTop = 1800
  reading.onScroll()
  viewport.scrollHeight = 2400
  reading.onScroll()
  assert.equal(reading.followOutput.value, true)
  reading.contentResized()
  assert.equal(viewport.scrollTop, 2400)
  viewport.scrollTop = 1000
  reading.onScroll()
  assert.equal(reading.followOutput.value, false)
  viewport.scrollHeight = 2800
  reading.contentResized()
  assert.equal(viewport.scrollTop, 1000, 'reading older content must not jump to the tail')
})

test('scrolling near the top automatically reveals local hidden entries first, then loads earlier native pages', async t => {
  const { reading, native, transcript, viewport } = fixture(t)
  let hidden = true
  let localLoads = 0
  let nativeLoads = 0
  transcript.source = 'native'
  transcript.cursor = 'page-2'
  native.earlierNative = async () => { nativeLoads++; transcript.cursor = null }
  reading.timeline.value = {
    reveal: async () => {},
    hasHidden: () => hidden,
    showEarlier: async () => { localLoads++; hidden = false },
    promptAt: () => undefined,
  }
  // Scroll down first, then scroll up near top
  viewport.scrollTop = 1200
  reading.onScroll()
  viewport.scrollTop = 100
  reading.onScroll()
  await flush()
  assert.equal(localLoads, 1)
  assert.equal(nativeLoads, 0)

  // Next upward scroll near top loads earlier native page
  viewport.scrollTop = 60
  reading.onScroll()
  await flush()
  assert.equal(nativeLoads, 1)
})

test('followToBottom scrolls immediately, clears open search, and stays at bottom across new items and source switch', async t => {
  const { reading, detail, transcript, viewport } = fixture(t)
  // Leave a stale scrolled-up runtime anchor before switching to native.
  viewport.scrollTop = 300
  reading.followOutput.value = false
  transcript.items = [item('native-1')]
  transcript.source = 'native'
  await flush()

  // Open search and scroll away from the bottom.
  reading.messageSearchOpen.value = true
  reading.messageQuery.value = 'native'
  viewport.scrollTop = 120
  reading.onScroll()

  // Submitting clears search and jumps to the bottom immediately.
  reading.followToBottom()
  assert.equal(reading.messageSearchOpen.value, false)
  assert.equal(reading.followOutput.value, true)
  assert.equal(viewport.scrollTop, 2000)

  // Switching native -> runtime on runAccepted must not restore the stale runtime anchor.
  viewport.scrollHeight = 2600
  transcript.source = 'runtime'
  detail.value = { items: [...detail.value!.items, { ...item('user-new'), kind: 'user' }] } as SessionDetail
  await flush()
  assert.equal(reading.followOutput.value, true)
  assert.equal(viewport.scrollTop, 2600)
})
